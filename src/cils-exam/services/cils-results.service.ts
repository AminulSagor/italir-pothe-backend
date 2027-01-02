import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThan, LessThanOrEqual, Not, Repository } from 'typeorm';

import {
  NotificationPriority,
  NotificationType,
} from '../../notifications/entities/notification-event.entity';
import { NotificationsService } from '../../notifications/services/notifications.service';
import { CILS_PART_TYPES } from '../constants/cils-part-types.constant';
import { CilsExamPart } from '../entities/cils-exam-part.entity';
import { CilsExam } from '../entities/cils-exam.entity';
import {
  CILS_OPEN_STATUSES,
  CILS_SKILL_ORDER,
  CilsExamStatus,
  CilsSkill,
} from '../types/cils-exam.type';
import {
  getExamResult,
  getMark,
  getModuleScore,
  MAX_MODULE_SCORE,
  MAX_PART_SCORE,
  MAX_TOTAL_SCORE,
  MODULE_PASS_MARK,
  TOTAL_PASS_MARK,
} from '../utils/cils-score.util';

const PUBLISH_BATCH_SIZE = 100;
const MAX_HISTORY = 100;

const roundToTenth = (score: number): number => Math.round(score * 10) / 10;

/** Shows the results to students once their waiting time is over. */
@Injectable()
export class CilsResultsService {
  private readonly logger = new Logger(CilsResultsService.name);

  constructor(
    @InjectRepository(CilsExam)
    private readonly examRepository: Repository<CilsExam>,
    @InjectRepository(CilsExamPart)
    private readonly partRepository: Repository<CilsExamPart>,
    private readonly notificationsService: NotificationsService,
  ) {}

  /** The finished exams of a student, newest first. */
  async getHistory(userId: string) {
    const exams = await this.examRepository.find({
      where: { userId, status: Not(In(CILS_OPEN_STATUSES)) },
      order: { createdAt: 'DESC' },
      take: MAX_HISTORY,
    });
    return { items: exams.map((exam) => this.toSummary(exam)) };
  }

  /**
   * Before the result is out only listening and reading have marks, because
   * they need no AI.
   */
  async getResult(userId: string, examId: string) {
    const exam = await this.examRepository.findOneBy({
      id: examId,
      userId,
      status: Not(In(CILS_OPEN_STATUSES)),
    });
    if (!exam) throw new NotFoundException('CILS result not found.');

    const [parts, earlierExams] = await Promise.all([
      this.partRepository.find({ where: { examId }, order: { part: 'ASC' } }),
      this.examRepository.countBy({
        id: Not(exam.id),
        userId,
        status: Not(In(CILS_OPEN_STATUSES)),
        createdAt: LessThan(exam.createdAt),
      }),
    ]);
    const isPublished = exam.status === CilsExamStatus.PUBLISHED;
    return {
      ...this.toSummary(exam),
      attempt: earlierExams + 1,
      passMarks: { module: MODULE_PASS_MARK, total: TOTAL_PASS_MARK },
      failedSkills:
        isPublished && exam.moduleScores
          ? getExamResult(exam.moduleScores).failedSkills
          : [],
      modules: CILS_SKILL_ORDER.map((skill) =>
        this.toModule(
          skill,
          parts.filter((part) => part.skill === skill),
          isPublished ? (exam.moduleScores?.[skill] ?? null) : null,
          isPublished,
        ),
      ),
    };
  }

  @Cron('50 * * * * *', { name: 'cils-results' })
  async publishDueResults(): Promise<void> {
    const due = await this.examRepository.find({
      select: { id: true, userId: true },
      where: {
        status: CilsExamStatus.GRADED,
        resultAt: LessThanOrEqual(new Date()),
      },
      order: { resultAt: 'ASC' },
      take: PUBLISH_BATCH_SIZE,
    });
    for (const { id, userId } of due) {
      // The condition keeps two servers from sending two notifications.
      const published = await this.examRepository.update(
        { id, status: CilsExamStatus.GRADED },
        { status: CilsExamStatus.PUBLISHED, publishedAt: new Date() },
      );
      if (published.affected) await this.notify(id, userId, false);
    }
  }

  /** An update is a result the student has already seen, with new marks. */
  async notify(
    examId: string,
    userId: string,
    isUpdate: boolean,
  ): Promise<void> {
    try {
      await this.notificationsService.createSystemNotificationForUser({
        userId,
        type: NotificationType.SYSTEM,
        title: isUpdate
          ? 'Your CILS result has changed'
          : 'Your CILS result is ready',
        body: isUpdate
          ? 'We checked your exam again. Open it to see your new marks.'
          : 'Open your exam to see your marks and feedback.',
        deepLink: `italirpothe://cils-exams/${examId}/result`,
        priority: NotificationPriority.HIGH,
      });
    } catch (error) {
      this.logger.error(
        `The result of CILS exam ${examId} is out, but the notification failed.`,
        error instanceof Error ? error.stack : undefined,
      );
    }
  }

  private toSummary(exam: CilsExam) {
    const isPublished = exam.status === CilsExamStatus.PUBLISHED;
    return {
      id: exam.id,
      status: isPublished ? 'published' : 'waiting',
      startedAt: exam.startedAt,
      finishedAt: exam.finishedAt,
      /** When the student can expect the result. */
      resultAt: exam.resultAt,
      publishedAt: exam.publishedAt,
      moduleScores: isPublished ? exam.moduleScores : null,
      totalScore: isPublished ? exam.totalScore : null,
      maxTotalScore: MAX_TOTAL_SCORE,
      passed: isPublished ? exam.passed : null,
      /** The credit came back because of a problem on our side. */
      isCreditReturned: exam.creditReturnedAt !== null,
    };
  }

  private toModule(
    skill: CilsSkill,
    parts: CilsExamPart[],
    publishedScore: number | null,
    isPublished: boolean,
  ) {
    const hasMarks =
      isPublished ||
      skill === CilsSkill.LISTENING ||
      skill === CilsSkill.READING;
    // A mark the admin has not published is not in here.
    const marks = parts.map(getMark);
    const [first, second] = marks;
    const score =
      publishedScore ??
      (hasMarks && first !== null && second !== null
        ? getModuleScore([first, second])
        : null);
    return {
      skill,
      score,
      maxScore: MAX_MODULE_SCORE,
      passed: score === null ? null : score >= MODULE_PASS_MARK,
      parts: parts.map((part, position) => ({
        part: part.part,
        label: CILS_PART_TYPES[skill][part.part].label,
        score:
          hasMarks && marks[position] !== null
            ? roundToTenth(marks[position])
            : null,
        maxScore: MAX_PART_SCORE,
        feedback: isPublished ? part.feedback : null,
      })),
    };
  }
}
