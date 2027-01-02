import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';

import { GeminiLiveService } from '../../ai-tutor/gemini-live.service';
import { FilePurpose } from '../../files/entities/file.entity';
import { FilesService } from '../../files/services/files.service';
import { UserRole } from '../../users/entities/user.entity';
import {
  CILS_END_TOOL,
  CILS_EXAMINER_PROMPTS,
} from '../constants/cils-speaking-prompts.constant';
import { CilsExamPart } from '../entities/cils-exam-part.entity';
import { CilsExam } from '../entities/cils-exam.entity';
import {
  CilsExamStatus,
  type CilsPart,
  CilsSkill,
} from '../types/cils-exam.type';
import {
  getTalkSeconds,
  isWaitingForRecording,
  readChosenOption,
  readTurns,
} from '../utils/cils-speaking.util';
import { CilsExamsService } from './cils-exams.service';

/** In the monologue the examiner helps only after a real stop. */
const MONOLOGUE_SILENCE_MS = 4000;
/** A phone without internet can still send its recording. */
const LATE_RECORDING_MS = 24 * 60 * 60 * 1000;

const readFormat = (audio: Buffer) => {
  if (audio.toString('latin1', 4, 8) === 'ftyp') {
    return { mimeType: 'audio/mp4', extension: 'm4a' };
  }
  const isWav =
    audio.toString('latin1', 0, 4) === 'RIFF' &&
    audio.toString('latin1', 8, 12) === 'WAVE';
  return isWav ? { mimeType: 'audio/wav', extension: 'wav' } : null;
};

/** The talk with the AI examiner and its recording. */
@Injectable()
export class CilsSpeakingService {
  constructor(
    @InjectRepository(CilsExam)
    private readonly examRepository: Repository<CilsExam>,
    @InjectRepository(CilsExamPart)
    private readonly partRepository: Repository<CilsExamPart>,
    private readonly examsService: CilsExamsService,
    private readonly filesService: FilesService,
    private readonly geminiService: GeminiLiveService,
  ) {}

  /**
   * Opens a talk. The phone connects to the AI itself with this data. After a
   * lost line it asks again and the examiner goes on where the talk stopped.
   */
  async startSession(
    userId: string,
    examId: string,
    partNumber: CilsPart,
    choice: number,
  ) {
    const { part, endsAt } = await this.examsService.openTalk(
      userId,
      examId,
      partNumber,
      choice,
    );
    const maxSeconds = Math.min(
      getTalkSeconds(part),
      Math.ceil((endsAt.getTime() - Date.now()) / 1000),
    );
    try {
      const credential = await this.geminiService.createEphemeralCredential({
        ttlSeconds: maxSeconds,
        systemInstruction: CILS_EXAMINER_PROMPTS[partNumber](
          readChosenOption(part) ?? {},
          readTurns(part),
        ),
        tools: [CILS_END_TOOL],
        silenceMs: partNumber === 2 ? MONOLOGUE_SILENCE_MS : undefined,
      });
      return {
        provider: 'gemini_live',
        socketUrl: credential.socketUrl,
        token: credential.token,
        model: credential.model,
        setup: credential.setup,
        credentialExpiresAt: credential.expiresAt,
        maxSeconds,
      };
    } catch (error) {
      // The student could not use this talk, so it does not count.
      await this.partRepository.decrement({ id: part.id }, 'voiceSessions', 1);
      throw error;
    }
  }

  /** Keeps the recording for the marks and for the admin. */
  async saveRecording(
    userId: string,
    examId: string,
    partNumber: CilsPart,
    audio?: Buffer,
  ) {
    const format = audio && readFormat(audio);
    if (!format) throw new BadRequestException('Send an M4A or WAV recording.');

    const exam = await this.examRepository.findOneBy({ id: examId, userId });
    if (!exam) throw new NotFoundException('CILS exam not found.');
    const part = await this.partRepository.findOneByOrFail({
      examId,
      skill: CilsSkill.SPEAKING,
      part: partNumber,
    });
    // The same recording can be sent again when the phone got no answer.
    if (part.recordingFileId) return { saved: true };
    const isTooLate =
      exam.finishedAt !== null &&
      exam.finishedAt.getTime() + LATE_RECORDING_MS < Date.now();
    if (!part.voiceSessions || isTooLate) {
      throw new ConflictException('This recording cannot be added.');
    }

    const currentUser = { id: userId, role: UserRole.USER };
    const { file } = await this.filesService.createFileFromBuffer(
      audio,
      `cils-speaking-${partNumber}.${format.extension}`,
      format.mimeType,
      currentUser,
      FilePurpose.CILS_SPEAKING_AUDIO,
    );
    const isAttached = await this.attachRecording(examId, part.id, file.id);
    if (!isAttached) await this.filesService.archiveFile(file.id, currentUser);
    return { saved: true };
  }

  /**
   * The exam waits for its recordings. With the last one it can be marked. The
   * lock keeps a submit at the same moment from writing over the recording.
   */
  private async attachRecording(
    examId: string,
    partId: string,
    recordingFileId: string,
  ): Promise<boolean> {
    return this.examRepository.manager.transaction(async (manager) => {
      const exams = manager.getRepository(CilsExam);
      const parts = manager.getRepository(CilsExamPart);
      const exam = await exams.findOneOrFail({
        where: { id: examId },
        lock: { mode: 'pessimistic_write' },
      });
      const attached = await parts.update(
        { id: partId, recordingFileId: IsNull() },
        { recordingFileId },
      );
      if (!attached.affected) return false;

      const isFirstTry =
        exam.status === CilsExamStatus.GRADING && !exam.gradingAttempts;
      const speaking = await parts.findBy({
        examId,
        skill: CilsSkill.SPEAKING,
      });
      if (isFirstTry && !speaking.some(isWaitingForRecording)) {
        await exams.update(examId, { gradeAt: new Date() });
      }
      return true;
    });
  }
}
