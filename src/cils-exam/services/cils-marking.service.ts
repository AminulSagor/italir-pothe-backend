import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { GeminiLiveService } from '../../ai-tutor/gemini-live.service';
import { File, FileUploadStatus } from '../../files/entities/file.entity';
import { S3Service } from '../../files/services/s3.service';
import {
  buildMarkingPrompt,
  buildReviewPrompt,
} from '../constants/cils-marking-prompts.constant';
import { CILS_PART_TYPES } from '../constants/cils-part-types.constant';
import { CilsExamPart } from '../entities/cils-exam-part.entity';
import { CilsSkill } from '../types/cils-exam.type';
import { getMarkingTask } from '../utils/cils-marking-task.util';
import {
  type CilsReviewedAnswer,
  MAX_PART_SCORE,
  reviewAnswers,
} from '../utils/cils-score.util';
import { isSilent } from '../utils/cils-speaking.util';

const AI_TIMEOUT_MS = 90_000;
const MAX_FEEDBACK_LENGTH = 600;
const EMPTY_FEEDBACK = 'Non hai risposto a questa parte.';

type Recording = { data: Buffer; mimeType: string };

interface CilsMark {
  score: number;
  feedback: string;
}

const readFeedback = (value: unknown): string =>
  typeof value === 'string' ? value.trim().slice(0, MAX_FEEDBACK_LENGTH) : '';

const getPlainFeedback = (answers: CilsReviewedAnswer[]): string => {
  const correct = answers.filter((answer) => answer.isCorrect).length;
  if (correct === answers.length)
    return 'Hai risposto bene a tutte le domande.';
  return answers.some((answer) => answer.given)
    ? `Risposte giuste: ${correct} su ${answers.length}. Ripassa le domande sbagliate.`
    : EMPTY_FEEDBACK;
};

/** Asks the AI for marks and feedback. Code decides who passes. */
@Injectable()
export class CilsMarkingService {
  private readonly logger = new Logger(CilsMarkingService.name);

  constructor(
    @InjectRepository(File)
    private readonly fileRepository: Repository<File>,
    private readonly s3Service: S3Service,
    private readonly geminiService: GeminiLiveService,
  ) {}

  /**
   * Marks twice. When the two marks differ a third one decides and the middle
   * one is used.
   */
  async mark(part: CilsExamPart): Promise<CilsMark> {
    const isEmpty =
      part.score === 0 || (part.skill === CilsSkill.SPEAKING && isSilent(part));
    if (isEmpty) return { score: 0, feedback: EMPTY_FEEDBACK };

    const recording = await this.findRecording(part);
    const prompt = buildMarkingPrompt(getMarkingTask(part));
    const ask = () => this.askForMark(prompt, part.skill, recording);
    const marks = await Promise.all([ask(), ask()]);
    if (marks[0].score !== marks[1].score) marks.push(await ask());
    marks.sort((first, second) => first.score - second.score);
    return marks[Math.floor(marks.length / 2)];
  }

  /** The marks are final here, so an AI problem must not hold them back. */
  async explain(parts: CilsExamPart[]): Promise<Map<string, string>> {
    const reviewed = parts.map((part) => ({
      id: part.id,
      key: `${part.skill}${part.part}`,
      label: CILS_PART_TYPES[part.skill][part.part].label,
      answers: reviewAnswers(part),
    }));
    const answered = reviewed.filter(({ answers }) =>
      answers.some((answer) => answer.given),
    );
    const response = answered.length ? await this.askForReview(answered) : {};
    return new Map(
      reviewed.map((part) => [
        part.id,
        (answered.includes(part) && readFeedback(response[part.key])) ||
          getPlainFeedback(part.answers),
      ]),
    );
  }

  private async askForReview(
    parts: { key: string; label: string; answers: CilsReviewedAnswer[] }[],
  ): Promise<Record<string, unknown>> {
    try {
      return await this.geminiService.generateJson(
        buildReviewPrompt(
          parts.map(({ key, label, answers }) => ({ key, label, answers })),
        ),
        {
          operation: 'cils_answer_review',
          temperature: 0.3,
          timeoutMs: AI_TIMEOUT_MS,
        },
      );
    } catch (error) {
      this.logger.warn(
        `CILS feedback fell back to standard text: ${error instanceof Error ? error.message : String(error)}`,
      );
      return {};
    }
  }

  private async askForMark(
    prompt: string,
    skill: CilsSkill,
    audio?: Recording,
  ): Promise<CilsMark> {
    const response = await this.geminiService.generateJson(prompt, {
      operation: `cils_${skill}_marker`,
      temperature: 0.1,
      timeoutMs: AI_TIMEOUT_MS,
      audio,
    });
    const { score } = response;
    const feedback = readFeedback(response.feedback);
    if (
      typeof score !== 'number' ||
      !(score >= 0 && score <= MAX_PART_SCORE) ||
      !feedback
    ) {
      throw new ServiceUnavailableException('The AI gave no usable mark.');
    }
    return { score: Math.round(score * 2) / 2, feedback };
  }

  private async findRecording({
    recordingFileId,
  }: CilsExamPart): Promise<Recording | undefined> {
    if (!recordingFileId) return undefined;
    const file = await this.fileRepository.findOneBy({
      id: recordingFileId,
      uploadStatus: FileUploadStatus.UPLOADED,
    });
    return file
      ? {
          data: await this.s3Service.downloadObject(file.storageKey),
          mimeType: file.mimeType,
        }
      : undefined;
  }
}
