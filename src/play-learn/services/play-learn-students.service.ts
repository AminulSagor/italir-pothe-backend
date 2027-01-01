import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  PlayLearnStudentListQueryDto,
  PlayLearnStudentSort,
} from '../dto/play-learn-student-list.dto';
import { PLAY_LEARN_SKILL_ORDER } from '../types/play-learn.type';
import { PlayLearnMapService } from './play-learn-map.service';

/** A longer pause inside a play counts as this many seconds. */
const MAX_PAUSE_SECONDS = 300;

const ORDER: Record<PlayLearnStudentSort, string> = {
  [PlayLearnStudentSort.HIGHEST_PROGRESS]: '"completed" DESC, "seconds" DESC',
  [PlayLearnStudentSort.LOWEST_PROGRESS]: '"completed" ASC, "seconds" ASC',
  [PlayLearnStudentSort.MOST_ACTIVE]: '"seconds" DESC',
};

/**
 * Everyone who has started a skill. The time is measured between the start,
 * the answers and the end of each play. $1 holds the visible milestones.
 */
const STUDENTS = `
  WITH moments AS (
    SELECT "userId", "id" AS "sessionId", "createdAt" AS "at"
    FROM "play_learn_sessions"
    UNION ALL
    SELECT "userId", "id", "completedAt"
    FROM "play_learn_sessions" WHERE "completedAt" IS NOT NULL
    UNION ALL
    SELECT play."userId", play."id", answer."createdAt"
    FROM "play_learn_answers" answer
    JOIN "play_learn_sessions" play ON play."id" = answer."sessionId"
  ), steps AS (
    SELECT "userId", "at", LEAST(
      COALESCE(EXTRACT(EPOCH FROM "at" - LAG("at") OVER (
        PARTITION BY "sessionId" ORDER BY "at"
      )), 0), ${MAX_PAUSE_SECONDS}
    ) AS "seconds"
    FROM moments
  ), activity AS (
    SELECT "userId",
      SUM("seconds")::float AS "seconds",
      COALESCE(SUM("seconds") FILTER (
        WHERE "at" > now() - interval '7 days'
      ), 0)::float AS "weekSeconds",
      MAX("at") AS "lastActiveAt"
    FROM steps GROUP BY "userId"
  ), finished AS (
    SELECT "userId", "milestoneId"
    FROM "play_learn_sessions"
    WHERE "passed" AND "milestoneId" = ANY($1::uuid[])
    GROUP BY "userId", "milestoneId"
    HAVING COUNT(DISTINCT "skill") = ${PLAY_LEARN_SKILL_ORDER.length}
  ), totals AS (
    SELECT "userId", COUNT(*)::int AS "completed"
    FROM finished GROUP BY "userId"
  ), students AS (
    SELECT person."id", person."fullName" AS "name", activity."seconds",
      activity."weekSeconds", activity."lastActiveAt",
      COALESCE(totals."completed", 0) AS "completed"
    FROM activity
    JOIN "users" person ON person."id" = activity."userId"
    LEFT JOIN totals ON totals."userId" = activity."userId"
  )`;

/** Bought courses, newest first. Refunded and withdrawn ones are left out. */
const COURSES = `
  SELECT "userId", "title" FROM (
    SELECT enrollment."userId", course."title",
      COALESCE(purchase."paidAt", enrollment."enrolledAt") AS "boughtAt"
    FROM "course_enrollments" enrollment
    JOIN "courses" course ON course."id" = enrollment."courseId"
    LEFT JOIN "course_purchase_orders" purchase
      ON purchase."id" = enrollment."orderId"
    WHERE enrollment."userId" = ANY($1::uuid[]) AND NOT course."isFree"
      AND enrollment."status" IN ('active', 'expired')
    UNION ALL
    SELECT old."userId", course."title", old."enrolledAt"
    FROM "user_course_enrollments" old
    JOIN "courses" course ON course."id" = old."courseId"
    WHERE old."userId" = ANY($1::uuid[]) AND NOT course."isFree"
      AND NOT EXISTS (
        SELECT 1 FROM "course_enrollments" enrollment
        WHERE enrollment."userId" = old."userId"
          AND enrollment."courseId" = old."courseId"
      )
  ) bought ORDER BY "boughtAt" DESC, "title"`;

interface StudentRow {
  id: string;
  name: string;
  seconds: number;
  weekSeconds: number;
  lastActiveAt: Date;
  completed: number;
}

/** What the admin sees about the students of Play & Learn. */
@Injectable()
export class PlayLearnStudentsService {
  constructor(
    private readonly mapService: PlayLearnMapService,
    private readonly dataSource: DataSource,
  ) {}

  async list(query: PlayLearnStudentListQueryDto) {
    const milestones = (await this.mapService.getMap()).regions.flatMap(
      (region) =>
        region.milestones
          .filter((milestone) => milestone.visibleToStudents)
          .map(({ id, number, title }) => ({
            id,
            number,
            title,
            region: region.position,
          })),
    );
    const milestoneIds = milestones.map((milestone) => milestone.id);
    const total = milestones.length;
    const toPercent = (completed: number) =>
      total ? Math.round((completed / total) * 1000) / 10 : 0;

    const search = `%${(query.search ?? '').replace(/[\\%_]/g, '\\$&')}%`;
    const [[stats], rows] = await Promise.all([
      this.dataSource.query<
        {
          students: number;
          completed: number;
          seconds: number;
          found: number;
        }[]
      >(
        `${STUDENTS}
         SELECT COUNT(*)::int AS "students",
           COALESCE(SUM("completed"), 0)::int AS "completed",
           COALESCE(AVG("seconds"), 0)::float AS "seconds",
           COUNT(*) FILTER (WHERE "name" ILIKE $2)::int AS "found"
         FROM students`,
        [milestoneIds, search],
      ),
      this.dataSource.query<StudentRow[]>(
        `${STUDENTS}
         SELECT * FROM students WHERE "name" ILIKE $2
         ORDER BY ${ORDER[query.sort]}, "name", "id" LIMIT $3 OFFSET $4`,
        [milestoneIds, search, query.limit, (query.page - 1) * query.limit],
      ),
    ]);

    const userIds = rows.map((row) => row.id);
    const [courses, done] = await Promise.all([
      this.readCourses(userIds),
      this.readDoneMilestones(userIds),
    ]);
    return {
      stats: {
        students: stats.students,
        averageProgress: stats.students
          ? toPercent(stats.completed / stats.students)
          : 0,
        completedMilestones: stats.completed,
        averageSeconds: Math.round(stats.seconds),
      },
      items: rows.map((row) => {
        // The first milestone not done yet. At the end of the map: the last.
        const current =
          milestones.find(({ id }) => !done.has(`${row.id}:${id}`)) ??
          milestones.at(-1);
        return {
          id: row.id,
          name: row.name,
          courses: courses.get(row.id) ?? [],
          milestone: current
            ? {
                region: current.region,
                number: current.number,
                title: current.title,
              }
            : null,
          progress: toPercent(row.completed),
          completedMilestones: row.completed,
          totalMilestones: total,
          activeSeconds: Math.round(row.seconds),
          weekSeconds: Math.round(row.weekSeconds),
          lastActiveAt: row.lastActiveAt,
        };
      }),
      pagination: {
        page: query.page,
        limit: query.limit,
        total: stats.found,
        totalPages: Math.ceil(stats.found / query.limit),
      },
    };
  }

  private async readCourses(userIds: string[]): Promise<Map<string, string[]>> {
    const rows = await this.dataSource.query<
      { userId: string; title: string }[]
    >(COURSES, [userIds]);
    const courses = new Map<string, string[]>();
    for (const { userId, title } of rows) {
      courses.set(userId, [...(courses.get(userId) ?? []), title]);
    }
    return courses;
  }

  /** Completed or skipped: the student moves on to the next one. */
  private async readDoneMilestones(userIds: string[]): Promise<Set<string>> {
    const rows = await this.dataSource.query<
      { userId: string; milestoneId: string }[]
    >(
      `SELECT "userId", "milestoneId" FROM "play_learn_sessions"
       WHERE "passed" AND "userId" = ANY($1::uuid[])
       GROUP BY "userId", "milestoneId"
       HAVING COUNT(DISTINCT "skill") = ${PLAY_LEARN_SKILL_ORDER.length}
       UNION
       SELECT "userId", "milestoneId" FROM "play_learn_skips"
       WHERE "userId" = ANY($1::uuid[])`,
      [userIds],
    );
    return new Set(rows.map((row) => `${row.userId}:${row.milestoneId}`));
  }
}
