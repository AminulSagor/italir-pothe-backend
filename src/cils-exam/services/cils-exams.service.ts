import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, LessThan, Repository } from 'typeorm';

import { CILS_PART_TYPES } from '../constants/cils-part-types.constant';
import { SaveCilsAnswerDto, SubmitCilsModuleDto } from '../dto/cils-exam.dto';
import { CilsExamPart } from '../entities/cils-exam-part.entity';
import { CilsExam } from '../entities/cils-exam.entity';
import {
  CILS_OPEN_STATUSES,
  CILS_SKILL_ORDER,
  CilsExamStatus,
  type CilsPart,
  type CilsResponse,
  CilsSkill,
} from '../types/cils-exam.type';
import {
  CILS_CHOICE_KEYS,
  CILS_RESPONSE_TYPES,
} from '../utils/cils-response.util';
import { scoreWithoutAi } from '../utils/cils-score.util';
import {
  isMissedByExaminer,
  isWaitingForRecording,
} from '../utils/cils-speaking.util';
import { CILS_STUDENT_CONTENT } from '../utils/cils-student-content.util';
import {
  type CilsTimeline,
  getNextModule,
  moveTimeline,
  SKIPPABLE_BREAKS,
  startModule,
} from '../utils/cils-timeline.util';
import { CilsAccessService } from './cils-access.service';
import { CilsExamPaperService } from './cils-exam-paper.service';
import { CilsMediaService } from './cils-media.service';
import { CilsSettingsService } from './cils-settings.service';

const OVERDUE_BATCH_SIZE = 100;
/** New talks after a lost line are part of this. */
const MAX_VOICE_SESSIONS = 5;
/** The AI marks an exam without its recordings after this time. */
const RECORDING_WAIT_MS = 5 * 60 * 1000;

const isOver = (exam: CilsExam): boolean =>
  !CILS_OPEN_STATUSES.includes(exam.status);

const readTimeline = (exam: CilsExam): CilsTimeline | null =>
  exam.startsAt && exam.endsAt
    ? {
        currentSkill: exam.currentSkill,
        startsAt: exam.startsAt,
        endsAt: exam.endsAt,
        speakingSeconds: exam.speakingSeconds,
      }
    : null;

/** Runs an exam. The server keeps the time, not the phone. */
@Injectable()
export class CilsExamsService {
  private readonly logger = new Logger(CilsExamsService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(CilsExam)
    private readonly examRepository: Repository<CilsExam>,
    private readonly accessService: CilsAccessService,
    private readonly paperService: CilsExamPaperService,
    private readonly mediaService: CilsMediaService,
    private readonly settingsService: CilsSettingsService,
  ) {}

  /**
   * Opens the running exam, or prepares a new one. The time starts later with
   * begin, so the phone can download the questions and the audio first.
   */
  async prepare(userId: string) {
    const exam = await this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `cils-exam:${userId}`,
      ]);
      const open = await manager.getRepository(CilsExam).findOne({
        where: {
          userId,
          status: In(CILS_OPEN_STATUSES),
        },
        lock: { mode: 'pessimistic_write' },
      });
      if (open?.status === CilsExamStatus.IN_PROGRESS) {
        await this.catchUp(open, new Date(), manager);
        if (open.status === CilsExamStatus.IN_PROGRESS) return open;
      }
      await this.accessService.assertCanStart(userId, manager);
      if (open?.status === CilsExamStatus.PREPARED) {
        if (await this.paperService.isUpToDate(open, manager)) return open;
        await manager.getRepository(CilsExam).delete(open.id);
      }
      return this.paperService.createExam(userId, manager);
    });
    return this.toState(exam);
  }

  /** Uses one free exam or credit and starts the listening module. */
  async begin(userId: string, examId: string) {
    return this.change(userId, examId, async (exam, now, manager) => {
      if (exam.status !== CilsExamStatus.PREPARED) return;
      await this.accessService.charge(exam, manager);
      Object.assign(
        exam,
        startModule(CILS_SKILL_ORDER[0], now, exam.speakingSeconds),
        { status: CilsExamStatus.IN_PROGRESS, startedAt: now },
      );
      await manager.getRepository(CilsExam).save(exam);
    });
  }

  async getState(userId: string, examId: string) {
    return this.change(userId, examId, () => Promise.resolve());
  }

  /** Skips only the break. The module itself can never be skipped. */
  async skipBreak(userId: string, examId: string, skill: CilsSkill) {
    return this.change(userId, examId, async (exam, now, manager) => {
      // A second tap arrives when the module is already open.
      if (!this.isBreakBefore(exam, skill, now)) return;
      if (!SKIPPABLE_BREAKS.includes(skill)) {
        throw new ConflictException('This break cannot be skipped.');
      }
      Object.assign(exam, startModule(skill, now, exam.speakingSeconds));
      await manager.getRepository(CilsExam).save(exam);
    });
  }

  /** Called while the student works. The newest answer counts. */
  async saveAnswer(
    userId: string,
    examId: string,
    skill: CilsSkill,
    dto: SaveCilsAnswerDto,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const now = new Date();
      const exam = await this.lockExam(userId, examId, manager);
      await this.catchUp(exam, now, manager);
      this.assertModuleStarted(exam, skill, now);

      const [part] = await this.findParts(exam.id, skill, manager, dto.part);
      if (part.lockedAt) {
        throw new ConflictException('This part is already handed in.');
      }
      this.writeAnswer(part, dto, now);
      // Answers kept on an offline phone may come late, but only once.
      if (!this.isOpen(exam, skill, now)) part.lockedAt = now;
      await manager.getRepository(CilsExamPart).save(part);
      return { savedAt: now, isLocked: part.lockedAt !== null };
    });
  }

  /** Fixes the picked situation or topic and counts one talk with the AI. */
  async openTalk(
    userId: string,
    examId: string,
    partNumber: CilsPart,
    choice: number,
  ): Promise<{ part: CilsExamPart; endsAt: Date }> {
    return this.dataSource.transaction(async (manager) => {
      const now = new Date();
      const exam = await this.lockExam(userId, examId, manager);
      await this.catchUp(exam, now, manager);
      this.assertModuleStarted(exam, CilsSkill.SPEAKING, now);

      const [part] = await this.findParts(
        exam.id,
        CilsSkill.SPEAKING,
        manager,
        partNumber,
      );
      if (
        !exam.endsAt ||
        part.lockedAt ||
        !this.isOpen(exam, CilsSkill.SPEAKING, now)
      ) {
        throw new ConflictException('The speaking module is over.');
      }
      if (part.voiceSessions >= MAX_VOICE_SESSIONS) {
        throw new ConflictException('This part was started too many times.');
      }
      const key = CILS_CHOICE_KEYS[partNumber];
      this.writeAnswer(
        part,
        { part: partNumber, response: { ...part.response, [key]: choice } },
        now,
      );
      part.voiceSessions += 1;
      await manager.getRepository(CilsExamPart).save(part);
      return { part, endsAt: exam.endsAt };
    });
  }

  /** The AI examiner could not be opened, so this talk does not count. */
  async cancelTalk(
    userId: string,
    examId: string,
    partId: string,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const now = new Date();
      const exam = await this.lockExam(userId, examId, manager);
      const parts = manager.getRepository(CilsExamPart);
      await parts.decrement({ id: partId }, 'voiceSessions', 1);
      await parts.update(partId, { examinerFailed: true });
      await this.catchUp(exam, now, manager);
      // The exam may have ended while the examiner was being opened.
      if (isOver(exam)) {
        await this.giveBackMissedTalk(
          exam,
          await parts.findBy({ examId }),
          now,
          manager,
        );
        await manager.getRepository(CilsExam).save(exam);
      }
    });
  }

  /** Hands in a module before its time is over. */
  async submitModule(
    userId: string,
    examId: string,
    skill: CilsSkill,
    dto: SubmitCilsModuleDto,
  ) {
    return this.change(userId, examId, async (exam, now, manager) => {
      // The same request can arrive again after the exam has ended.
      if (isOver(exam)) return;
      this.assertModuleStarted(exam, skill, now);

      const parts = await this.findParts(exam.id, skill, manager);
      for (const part of parts) {
        if (part.lockedAt) continue;
        const answer = dto.answers?.find((item) => item.part === part.part);
        if (answer) this.writeAnswer(part, answer, now);
        part.lockedAt = now;
      }
      await manager.getRepository(CilsExamPart).save(parts);

      const timeline = readTimeline(exam);
      if (!timeline || exam.currentSkill !== skill) return;
      const endedAt = timeline.endsAt < now ? timeline.endsAt : now;
      await this.moveTo(exam, getNextModule(timeline, endedAt), now, manager);
    });
  }

  /** Ends the exams of students who left and did not come back. */
  @Cron('20 * * * * *', { name: 'cils-overdue-exams' })
  async closeOverdueExams(): Promise<void> {
    const overdue = await this.examRepository.find({
      select: { id: true, userId: true },
      where: {
        status: CilsExamStatus.IN_PROGRESS,
        endsAt: LessThan(new Date()),
      },
      order: { endsAt: 'ASC' },
      take: OVERDUE_BATCH_SIZE,
    });
    for (const { id, userId } of overdue) {
      try {
        await this.dataSource.transaction(async (manager) => {
          const exam = await this.lockExam(userId, id, manager);
          await this.catchUp(exam, new Date(), manager);
        });
      } catch (error) {
        this.logger.error(
          `CILS exam ${id} could not be moved on.`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }
  }

  /** Brings the exam up to now, changes it and returns what the app shows. */
  private async change(
    userId: string,
    examId: string,
    action: (
      exam: CilsExam,
      now: Date,
      manager: EntityManager,
    ) => Promise<void>,
  ) {
    const exam = await this.dataSource.transaction(async (manager) => {
      const now = new Date();
      const locked = await this.lockExam(userId, examId, manager);
      await this.catchUp(locked, now, manager);
      await action(locked, now, manager);
      return locked;
    });
    return this.toState(exam);
  }

  private async lockExam(
    userId: string,
    examId: string,
    manager: EntityManager,
  ): Promise<CilsExam> {
    const exam = await manager.getRepository(CilsExam).findOne({
      where: { id: examId, userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!exam) throw new NotFoundException('CILS exam not found.');
    return exam;
  }

  private async catchUp(
    exam: CilsExam,
    now: Date,
    manager: EntityManager,
  ): Promise<void> {
    const timeline = readTimeline(exam);
    if (exam.status !== CilsExamStatus.IN_PROGRESS || !timeline) return;
    const moved = moveTimeline(timeline, now);
    if (moved !== timeline) await this.moveTo(exam, moved, now, manager);
  }

  /** Opens that module, or ends the exam when there is none left. */
  private async moveTo(
    exam: CilsExam,
    timeline: CilsTimeline | null,
    now: Date,
    manager: EntityManager,
  ): Promise<void> {
    if (timeline) Object.assign(exam, timeline);
    else {
      exam.status = CilsExamStatus.GRADING;
      exam.finishedAt = now;
      const parts = await this.markWithoutAi(exam.id, now, manager);
      await this.giveBackMissedTalk(exam, parts, now, manager);
      exam.gradeAt = parts.some(isWaitingForRecording)
        ? new Date(now.getTime() + RECORDING_WAIT_MS)
        : now;
      const { resultDelayMinutes } =
        await this.settingsService.getSettings(manager);
      exam.resultAt = new Date(now.getTime() + resultDelayMinutes * 60_000);
    }
    await manager.getRepository(CilsExam).save(exam);
  }

  /** A student who could not speak because of us does not pay for the exam. */
  private async giveBackMissedTalk(
    exam: CilsExam,
    parts: CilsExamPart[],
    now: Date,
    manager: EntityManager,
  ): Promise<void> {
    if (parts.some(isMissedByExaminer)) {
      await this.accessService.giveBack(exam, now, manager);
    }
  }

  /** Listening, reading and empty writing parts. The rest is for the AI. */
  private async markWithoutAi(
    examId: string,
    now: Date,
    manager: EntityManager,
  ): Promise<CilsExamPart[]> {
    const repository = manager.getRepository(CilsExamPart);
    const parts = await repository.findBy({ examId });
    for (const part of parts) {
      part.lockedAt ??= now;
      part.score = scoreWithoutAi(part);
    }
    return repository.save(parts);
  }

  private async findParts(
    examId: string,
    skill: CilsSkill,
    manager: EntityManager = this.dataSource.manager,
    part?: CilsExamPart['part'],
  ): Promise<CilsExamPart[]> {
    return manager.getRepository(CilsExamPart).find({
      where: { examId, skill, part },
      order: { part: 'ASC' },
    });
  }

  private writeAnswer(
    part: CilsExamPart,
    { response }: SaveCilsAnswerDto,
    now: Date,
  ): void {
    part.response = CILS_RESPONSE_TYPES[part.skill][part.part].read(
      this.keepTalk(part, response),
      part.content,
    );
    part.answeredAt = now;
  }

  /** After a talk has started, its situation and its words stay. */
  private keepTalk(part: CilsExamPart, response: CilsResponse): CilsResponse {
    if (!part.voiceSessions || !part.response) return response;
    const key = CILS_CHOICE_KEYS[part.part];
    return { ...part.response, ...response, [key]: part.response[key] };
  }

  /** Answers are refused before the module starts and after the exam. */
  private assertModuleStarted(
    exam: CilsExam,
    skill: CilsSkill,
    now: Date,
  ): void {
    if (exam.status !== CilsExamStatus.IN_PROGRESS) {
      throw new ConflictException('This exam is not running.');
    }
    const isLater =
      CILS_SKILL_ORDER.indexOf(skill) >
      CILS_SKILL_ORDER.indexOf(exam.currentSkill);
    if (isLater || this.isBreakBefore(exam, skill, now)) {
      throw new ConflictException('This module has not started yet.');
    }
  }

  private isBreakBefore(exam: CilsExam, skill: CilsSkill, now: Date): boolean {
    return (
      exam.status === CilsExamStatus.IN_PROGRESS &&
      exam.currentSkill === skill &&
      exam.startsAt !== null &&
      exam.startsAt > now
    );
  }

  private isOpen(exam: CilsExam, skill: CilsSkill, now: Date): boolean {
    return (
      exam.currentSkill === skill && exam.endsAt !== null && exam.endsAt > now
    );
  }

  /** The current module with its questions. In a break it is the next one. */
  private async toState(exam: CilsExam) {
    const isFinished = isOver(exam);
    const parts = isFinished
      ? []
      : await this.findParts(exam.id, exam.currentSkill);
    return {
      id: exam.id,
      // That the marks are ready stays hidden until the result is out.
      status:
        exam.status === CilsExamStatus.GRADED
          ? CilsExamStatus.GRADING
          : exam.status,
      /** The phone counts down from this, not from its own clock. */
      serverTime: new Date(),
      startedAt: exam.startedAt,
      finishedAt: exam.finishedAt,
      resultAt: exam.resultAt,
      /** The credit came back because of a problem on our side. */
      isCreditReturned: exam.creditReturnedAt !== null,
      module: isFinished
        ? null
        : {
            skill: exam.currentSkill,
            number: CILS_SKILL_ORDER.indexOf(exam.currentSkill) + 1,
            startsAt: exam.startsAt,
            endsAt: exam.endsAt,
            canSkipBreak: SKIPPABLE_BREAKS.includes(exam.currentSkill),
            parts: await Promise.all(parts.map((part) => this.toPart(part))),
          },
    };
  }

  private async toPart(part: CilsExamPart) {
    const links = await this.mediaService.getLinks(part);
    return {
      part: part.part,
      label: CILS_PART_TYPES[part.skill][part.part].label,
      content: CILS_STUDENT_CONTENT[part.skill][part.part](
        part.content,
        (fileId) => {
          const link = links.find((item) => item.fileId === fileId);
          return link
            ? { url: link.url, durationSeconds: link.durationSeconds }
            : null;
        },
      ),
      response: part.response,
      isLocked: part.lockedAt !== null,
    };
  }
}
