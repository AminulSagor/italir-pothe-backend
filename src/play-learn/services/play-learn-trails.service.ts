import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import { PlayLearnQuestion } from '../entities/play-learn-question.entity';
import { PlayLearnSkillTrail } from '../entities/play-learn-skill-trail.entity';
import {
  PlayLearnQuestionStatus,
  PlayLearnSkill,
} from '../types/play-learn.type';
import { PlayLearnMediaService } from './play-learn-media.service';

const SUGGESTED_PASS_RATE = 0.7;

/** Pass mark and publishing of one skill. */
@Injectable()
export class PlayLearnTrailsService {
  constructor(
    private readonly mediaService: PlayLearnMediaService,
    private readonly dataSource: DataSource,
  ) {}

  /** Lock this row before changing any question of the skill. */
  async lockTrail(
    manager: EntityManager,
    milestoneId: string,
    skill: PlayLearnSkill,
  ): Promise<PlayLearnSkillTrail> {
    const trail = await manager.findOne(PlayLearnSkillTrail, {
      where: { milestoneId, skill },
      lock: { mode: 'pessimistic_write' },
    });
    if (!trail) throw new NotFoundException('Milestone not found.');
    return trail;
  }

  async getTrail(milestoneId: string, skill: PlayLearnSkill) {
    const manager = this.dataSource.manager;
    const trail = await manager.findOneBy(PlayLearnSkillTrail, {
      milestoneId,
      skill,
    });
    if (!trail) throw new NotFoundException('Milestone not found.');
    return this.describe(manager, trail);
  }

  async setPassMark(
    milestoneId: string,
    skill: PlayLearnSkill,
    passMark: number,
  ) {
    return this.dataSource.transaction(async (manager) => {
      const trail = await this.lockTrail(manager, milestoneId, skill);
      const activeCount = await this.countActive(manager, milestoneId, skill);
      if (!activeCount) {
        throw new BadRequestException(
          'Add active questions before setting a pass mark.',
        );
      }
      if (passMark > activeCount) {
        throw new BadRequestException(
          `The pass mark cannot exceed the ${activeCount} active questions.`,
        );
      }
      trail.passMark = passMark;
      trail.passMarkQuestionCount = activeCount;
      return this.describe(manager, await manager.save(trail));
    });
  }

  /** Gives students every active question and the current pass mark. */
  async publish(milestoneId: string, skill: PlayLearnSkill) {
    return this.dataSource.transaction(async (manager) => {
      const trail = await this.lockTrail(manager, milestoneId, skill);
      const questions = await manager.findBy(PlayLearnQuestion, {
        milestoneId,
        skill,
        status: PlayLearnQuestionStatus.ACTIVE,
      });
      if (!questions.length) {
        throw new BadRequestException('Add active questions before publishing.');
      }
      if (
        trail.passMark === null ||
        trail.passMarkQuestionCount !== questions.length
      ) {
        throw new BadRequestException(
          'Confirm the pass mark before publishing.',
        );
      }
      // A file can be archived after its question was saved.
      await this.mediaService.assertUsable(questions);

      await manager.query(
        `UPDATE "play_learn_questions"
         SET "isPublished" = ("status" = $3 AND "deletedAt" IS NULL)
         WHERE "milestoneId" = $1 AND "skill" = $2`,
        [milestoneId, skill, PlayLearnQuestionStatus.ACTIVE],
      );
      trail.publishedPassMark = trail.passMark;
      trail.publishedAt = new Date();
      return this.describe(manager, await manager.save(trail));
    });
  }

  private async describe(manager: EntityManager, trail: PlayLearnSkillTrail) {
    const { milestoneId, skill } = trail;
    // One after another: this also runs inside a transaction.
    const activeCount = await this.countActive(manager, milestoneId, skill);
    const publishedCount = await manager.count(PlayLearnQuestion, {
      where: { milestoneId, skill, isPublished: true },
      withDeleted: true,
    });
    const changedCount = await manager
      .createQueryBuilder(PlayLearnQuestion, 'question')
      .withDeleted()
      .where('question.milestoneId = :milestoneId', { milestoneId })
      .andWhere('question.skill = :skill', { skill })
      .andWhere(
        'question.isPublished <> (question.status = :active AND question.deletedAt IS NULL)',
        { active: PlayLearnQuestionStatus.ACTIVE },
      )
      .getCount();
    const passMarkConfirmed =
      activeCount > 0 && trail.passMarkQuestionCount === activeCount;
    const hasUnpublishedChanges =
      changedCount > 0 || trail.passMark !== trail.publishedPassMark;
    return {
      milestoneId,
      skill,
      activeCount,
      passMark: trail.passMark,
      passMarkConfirmed,
      suggestedPassMark: Math.ceil(activeCount * SUGGESTED_PASS_RATE),
      canPublish: passMarkConfirmed && hasUnpublishedChanges,
      hasUnpublishedChanges,
      publishedCount,
      publishedPassMark: trail.publishedPassMark,
      publishedAt: trail.publishedAt,
    };
  }

  private countActive(
    manager: EntityManager,
    milestoneId: string,
    skill: PlayLearnSkill,
  ): Promise<number> {
    return manager.countBy(PlayLearnQuestion, {
      milestoneId,
      skill,
      status: PlayLearnQuestionStatus.ACTIVE,
    });
  }
}
