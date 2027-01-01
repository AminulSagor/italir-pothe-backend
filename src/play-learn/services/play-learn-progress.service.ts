import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { LeaderboardProfileService } from '../../module-2/leaderboard/services/leaderboard-profile.service';
import { StreakService } from '../../module-2/scoring/services/streak.service';
import { PlayLearnQuestion } from '../entities/play-learn-question.entity';
import { PlayLearnSession } from '../entities/play-learn-session.entity';
import { PlayLearnSkillTrail } from '../entities/play-learn-skill-trail.entity';
import { PlayLearnSkip } from '../entities/play-learn-skip.entity';
import {
  PLAY_LEARN_SKILL_ORDER,
  PLAY_LEARN_XP_PER_CORRECT,
  PlayLearnMilestoneState,
  PlayLearnSkill,
  PlayLearnSkillState,
} from '../types/play-learn.type';
import { PlayLearnMapService } from './play-learn-map.service';

const skillKey = (milestoneId: string, skill: PlayLearnSkill): string =>
  `${milestoneId}:${skill}`;

/** What a student has done and may open next. */
@Injectable()
export class PlayLearnProgressService {
  constructor(
    @InjectRepository(PlayLearnSession)
    private readonly sessionRepository: Repository<PlayLearnSession>,
    @InjectRepository(PlayLearnSkip)
    private readonly skipRepository: Repository<PlayLearnSkip>,
    @InjectRepository(PlayLearnSkillTrail)
    private readonly trailRepository: Repository<PlayLearnSkillTrail>,
    @InjectRepository(PlayLearnQuestion)
    private readonly questionRepository: Repository<PlayLearnQuestion>,
    private readonly mapService: PlayLearnMapService,
    private readonly leaderboardProfileService: LeaderboardProfileService,
    private readonly streakService: StreakService,
  ) {}

  /** The map, Review and Search pages all read this one answer. */
  async getMap(userId: string, activityDate?: string) {
    const [regions, totals] = await Promise.all([
      this.readRegions(userId),
      this.getTotals(userId, activityDate),
    ]);
    const milestones = regions.flatMap((region) => region.milestones);
    return {
      ...totals,
      xpPerCorrect: PLAY_LEARN_XP_PER_CORRECT,
      totalMilestones: milestones.length,
      completedMilestones: milestones.filter(
        (milestone) => milestone.state === PlayLearnMilestoneState.COMPLETED,
      ).length,
      currentMilestoneId:
        milestones.find(
          (milestone) => milestone.state === PlayLearnMilestoneState.OPEN,
        )?.id ?? null,
      regions,
    };
  }

  async getTotals(userId: string, activityDate?: string) {
    const [totalXp, streak] = await Promise.all([
      this.leaderboardProfileService.findTotalXp(userId),
      this.streakService.getUserStreakSummary(userId, activityDate),
    ]);
    return { totalXp, streakDays: streak.currentDays };
  }

  async skipMilestone(userId: string, milestoneId: string): Promise<void> {
    const milestone = await this.findOpenMilestone(userId, milestoneId);
    if (milestone.state === PlayLearnMilestoneState.COMPLETED) {
      throw new BadRequestException('This milestone is already completed.');
    }
    await this.skipRepository
      .createQueryBuilder()
      .insert()
      .values({ userId, milestoneId })
      .orIgnore()
      .execute();
  }

  /** A passed skill may be played again. */
  async assertCanPlay(
    userId: string,
    milestoneId: string,
    skill: PlayLearnSkill,
  ): Promise<void> {
    const milestone = await this.findOpenMilestone(userId, milestoneId);
    const state = milestone.skills.find((item) => item.skill === skill)?.state;
    if (state === PlayLearnSkillState.LOCKED) {
      throw new ForbiddenException('Pass the previous skill first.');
    }
  }

  async isMilestoneCompleted(
    userId: string,
    milestoneId: string,
  ): Promise<boolean> {
    const passed = await this.readPassedSkills(userId);
    return PLAY_LEARN_SKILL_ORDER.every((skill) =>
      passed.has(skillKey(milestoneId, skill)),
    );
  }

  private async findOpenMilestone(userId: string, milestoneId: string) {
    const milestones = (await this.readRegions(userId)).flatMap(
      (region) => region.milestones,
    );
    const milestone = milestones.find((item) => item.id === milestoneId);
    if (!milestone) throw new NotFoundException('Milestone not found.');
    if (milestone.state === PlayLearnMilestoneState.LOCKED) {
      throw new ForbiddenException('Complete the previous milestone first.');
    }
    return milestone;
  }

  private async readRegions(userId: string) {
    const [map, passed, skips, trails, questionCounts] = await Promise.all([
      this.mapService.getMap(),
      this.readPassedSkills(userId),
      this.skipRepository.findBy({ userId }),
      this.trailRepository.find(),
      this.countPublishedQuestions(),
    ]);
    const skipped = new Set(skips.map((skip) => skip.milestoneId));
    const passMarks = new Map(
      trails.map((trail) => [
        skillKey(trail.milestoneId, trail.skill),
        trail.publishedPassMark,
      ]),
    );

    // Milestones come in map order. The first unfinished one is open.
    let previousDone = true;
    return map.regions
      .map((region) => ({
        ...region,
        milestones: region.milestones.filter(
          (milestone) => milestone.visibleToStudents,
        ),
      }))
      .filter((region) => region.milestones.length)
      .map((region) => {
        const milestones = region.milestones.map((milestone) => {
          const passedSkills = PLAY_LEARN_SKILL_ORDER.filter((skill) =>
            passed.has(skillKey(milestone.id, skill)),
          );
          const state = this.readState(
            passedSkills.length,
            skipped.has(milestone.id),
            previousDone,
          );
          previousDone =
            state === PlayLearnMilestoneState.COMPLETED ||
            state === PlayLearnMilestoneState.SKIPPED;

          const nextSkill =
            state === PlayLearnMilestoneState.LOCKED
              ? undefined
              : PLAY_LEARN_SKILL_ORDER.find(
                  (skill) => !passedSkills.includes(skill),
                );
          return {
            id: milestone.id,
            number: milestone.number,
            title: milestone.title,
            description: milestone.description,
            iconName: milestone.iconName,
            state,
            passedSkills: passedSkills.length,
            skills: PLAY_LEARN_SKILL_ORDER.map((skill) => ({
              skill,
              state: passedSkills.includes(skill)
                ? PlayLearnSkillState.PASSED
                : skill === nextSkill
                  ? PlayLearnSkillState.OPEN
                  : PlayLearnSkillState.LOCKED,
              questionCount:
                questionCounts.get(skillKey(milestone.id, skill)) ?? 0,
              passMark: passMarks.get(skillKey(milestone.id, skill)) ?? 0,
            })),
          };
        });
        return {
          id: region.id,
          position: region.position,
          title: region.title,
          category: region.category,
          iconName: region.iconName,
          milestones,
        };
      });
  }

  private readState(
    passedSkills: number,
    isSkipped: boolean,
    previousDone: boolean,
  ): PlayLearnMilestoneState {
    if (passedSkills === PLAY_LEARN_SKILL_ORDER.length) {
      return PlayLearnMilestoneState.COMPLETED;
    }
    if (isSkipped) return PlayLearnMilestoneState.SKIPPED;
    // A started milestone stays open when a new one appears before it.
    return previousDone || passedSkills > 0
      ? PlayLearnMilestoneState.OPEN
      : PlayLearnMilestoneState.LOCKED;
  }

  /** A skill passed once stays passed, also after a new publish. */
  private async readPassedSkills(userId: string): Promise<Set<string>> {
    const rows = await this.sessionRepository
      .createQueryBuilder('session')
      .select('session.milestoneId', 'milestoneId')
      .addSelect('session.skill', 'skill')
      .where('session.userId = :userId', { userId })
      .andWhere('session.passed = true')
      .groupBy('session.milestoneId')
      .addGroupBy('session.skill')
      .getRawMany<{ milestoneId: string; skill: PlayLearnSkill }>();
    return new Set(rows.map((row) => skillKey(row.milestoneId, row.skill)));
  }

  private async countPublishedQuestions(): Promise<Map<string, number>> {
    const rows = await this.questionRepository
      .createQueryBuilder('question')
      .withDeleted()
      .select('question.milestoneId', 'milestoneId')
      .addSelect('question.skill', 'skill')
      .addSelect('COUNT(*)', 'total')
      .where('question.isPublished = true')
      .groupBy('question.milestoneId')
      .addGroupBy('question.skill')
      .getRawMany<{
        milestoneId: string;
        skill: PlayLearnSkill;
        total: string;
      }>();
    return new Map(
      rows.map((row) => [
        skillKey(row.milestoneId, row.skill),
        Number(row.total),
      ]),
    );
  }
}
