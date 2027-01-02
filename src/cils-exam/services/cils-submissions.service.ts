import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DataSource,
  EntityManager,
  In,
  Not,
  SelectQueryBuilder,
} from 'typeorm';

import { User } from '../../users/entities/user.entity';
import { CILS_PART_TYPES } from '../constants/cils-part-types.constant';
import {
  CilsSubmissionsQueryDto,
  CilsSubmissionStatus,
  SaveCilsMarksDto,
} from '../dto/cils-submission.dto';
import { CilsExamPart } from '../entities/cils-exam-part.entity';
import { CilsExam } from '../entities/cils-exam.entity';
import {
  CILS_OPEN_STATUSES,
  CILS_SKILL_ORDER,
  type CilsAdminMarks,
  CilsExamStatus,
  CilsSkill,
} from '../types/cils-exam.type';
import {
  getExamResult,
  getMark,
  getModuleScore,
  getModuleScores,
  MAX_TOTAL_SCORE,
  MODULE_PASS_MARK,
  reviewAnswers,
  TOTAL_PASS_MARK,
} from '../utils/cils-score.util';
import { CilsMediaService } from './cils-media.service';
import { CilsResultsService } from './cils-results.service';

const STATS_WINDOW_DAYS = 30;
const CODE_PREFIX = 'CILS-A2-';
const CODE_LENGTH = 8;

const STATUS_CONDITIONS: Record<CilsSubmissionStatus, string> = {
  [CilsSubmissionStatus.PASSED]: 'exam.passed = true',
  [CilsSubmissionStatus.FAILED]: 'exam.passed = false',
  [CilsSubmissionStatus.PENDING]: 'exam.passed IS NULL',
};

type ScoredPart = Pick<
  CilsExamPart,
  'id' | 'examId' | 'skill' | 'part' | 'score' | 'adminScore'
>;

const keyOf = ({ skill, part }: Pick<CilsExamPart, 'skill' | 'part'>) =>
  `${skill}${part}` as const;

const readStatus = ({ passed }: CilsExam): CilsSubmissionStatus => {
  if (passed === null) return CilsSubmissionStatus.PENDING;
  return passed ? CilsSubmissionStatus.PASSED : CilsSubmissionStatus.FAILED;
};

/** The modules that already have both marks. */
const addReadyModules = (parts: ScoredPart[]): number =>
  CILS_SKILL_ORDER.reduce((total, skill) => {
    const [first, second] = parts
      .filter((part) => part.skill === skill)
      .map(getMark);
    const isReady = typeof first === 'number' && typeof second === 'number';
    return isReady ? total + getModuleScore([first, second]) : total;
  }, 0);

/** Finished exams for the admin, who can change the marks. */
@Injectable()
export class CilsSubmissionsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly mediaService: CilsMediaService,
    private readonly resultsService: CilsResultsService,
  ) {}

  async list({ status, search, page, limit }: CilsSubmissionsQueryDto) {
    const query = this.finishedExams(search)
      .orderBy('exam.finishedAt', 'DESC')
      .addOrderBy('exam.id', 'ASC')
      .offset((page - 1) * limit)
      .limit(limit);
    if (status) query.andWhere(STATUS_CONDITIONS[status]);

    const since = new Date(Date.now() - STATS_WINDOW_DAYS * 86_400_000);
    const [[exams, total], counts, stats] = await Promise.all([
      query.getManyAndCount(),
      this.count(this.finishedExams(search)),
      this.count(
        this.finishedExams().andWhere('exam.finishedAt >= :since', { since }),
      ),
    ]);
    return {
      items: await this.toRows(exams),
      counts,
      /** Of the last 30 days. */
      stats,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async getDetails(examId: string) {
    const exam = await this.dataSource.getRepository(CilsExam).findOneBy({
      id: examId,
      status: Not(In(CILS_OPEN_STATUSES)),
    });
    if (!exam) throw new NotFoundException('CILS submission not found.');

    const [[row], parts] = await Promise.all([
      this.toRows([exam]),
      this.dataSource
        .getRepository(CilsExamPart)
        .find({ where: { examId }, order: { part: 'ASC' } }),
    ]);
    return {
      ...row,
      passMarks: { module: MODULE_PASS_MARK, total: TOTAL_PASS_MARK },
      note: exam.adminNote,
      reviewedAt: exam.reviewedAt,
      modules: await Promise.all(
        CILS_SKILL_ORDER.map(async (skill) => ({
          skill,
          parts: await Promise.all(
            parts
              .filter((part) => part.skill === skill)
              .map((part) => this.toPart(part, exam.draftMarks)),
          ),
        })),
      ),
    };
  }

  async saveMarks(
    adminId: string | null,
    examId: string,
    dto: SaveCilsMarksDto,
  ) {
    await this.review(adminId, examId, dto, (exam, parts, marks) => {
      const isPublished = parts.every(
        (part) => (marks[keyOf(part)] ?? null) === part.adminScore,
      );
      exam.draftMarks = isPublished ? null : marks;
      return Promise.resolve();
    });
    return this.getDetails(examId);
  }

  /** Shows the marks to the student, also before the waiting time is over. */
  async publish(adminId: string | null, examId: string, dto: SaveCilsMarksDto) {
    const { exam, isUpdate } = await this.review(
      adminId,
      examId,
      dto,
      async (exam, parts, marks, manager) => {
        const changed = parts.filter(
          (part) => (marks[keyOf(part)] ?? null) !== part.adminScore,
        );
        const isUpdate = exam.status === CilsExamStatus.PUBLISHED;
        if (isUpdate && !changed.length) {
          throw new ConflictException('The student already has these marks.');
        }
        for (const part of changed) {
          part.adminScore = marks[keyOf(part)] ?? null;
          await manager
            .getRepository(CilsExamPart)
            .update(part.id, { adminScore: part.adminScore });
        }

        const moduleScores = getModuleScores(parts);
        const { total, passed } = getExamResult(moduleScores);
        Object.assign(exam, {
          moduleScores,
          totalScore: total,
          passed,
          status: CilsExamStatus.PUBLISHED,
          publishedAt: exam.publishedAt ?? new Date(),
          hasAdminMarks: Object.keys(marks).length > 0,
          draftMarks: null,
        });
        return { exam, isUpdate };
      },
    );
    await this.resultsService.notify(exam.id, exam.userId, isUpdate);
    return this.getDetails(examId);
  }

  /** Locks the exam, so the clock and a second admin cannot publish it too. */
  private async review<T>(
    adminId: string | null,
    examId: string,
    { marks, note }: SaveCilsMarksDto,
    change: (
      exam: CilsExam,
      parts: ScoredPart[],
      marks: CilsAdminMarks,
      manager: EntityManager,
    ) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction(async (manager) => {
      const exams = manager.getRepository(CilsExam);
      const exam = await exams.findOne({
        where: { id: examId, status: Not(In(CILS_OPEN_STATUSES)) },
        lock: { mode: 'pessimistic_write' },
      });
      if (!exam) throw new NotFoundException('CILS submission not found.');
      if (exam.status === CilsExamStatus.GRADING) {
        throw new ConflictException('The AI is still marking this exam.');
      }

      const parts = await this.findScores([examId], manager);
      const given = new Map(marks.map((mark) => [keyOf(mark), mark.score]));
      const result = await change(
        exam,
        parts,
        // A mark that is the same as the one of the AI changes nothing.
        Object.fromEntries(
          parts.flatMap((part) => {
            const score = given.get(keyOf(part));
            return score === undefined || score === part.score
              ? []
              : [[keyOf(part), score]];
          }),
        ),
        manager,
      );
      exam.adminNote = note || null;
      exam.reviewedAt = new Date();
      exam.reviewedByAdminId = adminId;
      await exams.save(exam);
      return result;
    });
  }

  private async findScores(
    examIds: string[],
    manager: EntityManager = this.dataSource.manager,
  ): Promise<ScoredPart[]> {
    return manager.getRepository(CilsExamPart).find({
      select: {
        id: true,
        examId: true,
        skill: true,
        part: true,
        score: true,
        adminScore: true,
      },
      where: { examId: In(examIds) },
      order: { part: 'ASC' },
    });
  }

  private finishedExams(search?: string): SelectQueryBuilder<CilsExam> {
    const query = this.dataSource
      .getRepository(CilsExam)
      .createQueryBuilder('exam')
      .where('exam.status NOT IN (:...open)', { open: CILS_OPEN_STATUSES });
    if (search) {
      const code = search.replace(/^#?CILS-A2-/i, '');
      query
        .leftJoin(User, 'student', 'student.id = exam.userId')
        .andWhere(
          '(student.fullName ILIKE :search OR student.email ILIKE :search OR CAST(exam.id AS text) ILIKE :code)',
          { search: `%${search}%`, code: `${code}%` },
        );
    }
    return query;
  }

  private async count(query: SelectQueryBuilder<CilsExam>) {
    const countIf = (condition: string) =>
      `COUNT(*) FILTER (WHERE ${condition})`;
    const row = await query
      .select('COUNT(*)', 'total')
      .addSelect(countIf(STATUS_CONDITIONS.passed), 'passed')
      .addSelect(countIf(STATUS_CONDITIONS.failed), 'failed')
      .addSelect(countIf(STATUS_CONDITIONS.pending), 'pending')
      .addSelect(countIf('exam.hasAdminMarks = true'), 'overridden')
      .getRawOne<Record<string, string>>();
    const read = (name: string) => Number(row?.[name] ?? 0);
    return {
      total: read('total'),
      passed: read('passed'),
      failed: read('failed'),
      pending: read('pending'),
      overridden: read('overridden'),
    };
  }

  private async toRows(exams: CilsExam[]) {
    if (!exams.length) return [];
    const [students, attempts, openParts] = await Promise.all([
      this.dataSource.getRepository(User).find({
        select: { id: true, fullName: true, email: true },
        where: { id: In(exams.map((exam) => exam.userId)) },
      }),
      this.getAttempts(exams),
      this.findScores(
        exams.filter((exam) => exam.passed === null).map((exam) => exam.id),
      ),
    ]);
    return exams.map((exam) => {
      const student = students.find((user) => user.id === exam.userId);
      return {
        id: exam.id,
        code: `${CODE_PREFIX}${exam.id.slice(0, CODE_LENGTH).toUpperCase()}`,
        student: {
          name: student?.fullName ?? null,
          email: student?.email ?? null,
        },
        attempt: attempts.get(exam.id) ?? 1,
        finishedAt: exam.finishedAt,
        status: readStatus(exam),
        /** Without the marks that are still missing. */
        totalScore:
          exam.totalScore ??
          addReadyModules(openParts.filter((part) => part.examId === exam.id)),
        maxTotalScore: MAX_TOTAL_SCORE,
        hasAdminMarks: exam.hasAdminMarks,
        isPublished: exam.status === CilsExamStatus.PUBLISHED,
        /** When the student gets the result without an admin. */
        resultAt: exam.resultAt,
      };
    });
  }

  /** The first finished exam of a student is attempt 1. */
  private async getAttempts(exams: CilsExam[]): Promise<Map<string, number>> {
    const rows = await this.dataSource.query<{ id: string; attempt: string }[]>(
      `SELECT "id", "attempt" FROM (
         SELECT "id", ROW_NUMBER() OVER (
           PARTITION BY "userId" ORDER BY "createdAt"
         ) AS "attempt"
         FROM "cils_exams"
         WHERE "userId" = ANY($1) AND "status" <> ALL($2)
       ) AS "numbered"
       WHERE "id" = ANY($3)`,
      [
        exams.map((exam) => exam.userId),
        CILS_OPEN_STATUSES,
        exams.map((exam) => exam.id),
      ],
    );
    return new Map(rows.map(({ id, attempt }) => [id, Number(attempt)]));
  }

  private async toPart(part: CilsExamPart, draft: CilsAdminMarks | null) {
    const isAnswerList =
      part.skill === CilsSkill.LISTENING || part.skill === CilsSkill.READING;
    const [files, recordings] = await Promise.all([
      this.mediaService.getLinks(part),
      this.mediaService.openFiles(
        part.recordingFileId ? [part.recordingFileId] : [],
      ),
    ]);
    return {
      part: part.part,
      label: CILS_PART_TYPES[part.skill][part.part].label,
      /** Not rounded. Null while the AI has not marked it. */
      aiScore: part.score,
      /** Mark of the admin that the student sees. */
      publishedMark: part.adminScore,
      /** Mark of the admin that was saved last. */
      savedMark: draft ? (draft[keyOf(part)] ?? null) : part.adminScore,
      feedback: part.feedback,
      content: part.content,
      response: part.response,
      /** Right or wrong, only for listening and reading. */
      answers: isAnswerList ? reviewAnswers(part) : null,
      files,
      recording: recordings[0] ?? null,
    };
  }
}
