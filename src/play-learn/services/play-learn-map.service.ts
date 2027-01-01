import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import {
  SavePlayLearnMilestoneDto,
  SavePlayLearnRegionDto,
} from '../dto/play-learn-map.dto';
import { PlayLearnMilestone } from '../entities/play-learn-milestone.entity';
import { PlayLearnQuestion } from '../entities/play-learn-question.entity';
import { PlayLearnRegion } from '../entities/play-learn-region.entity';
import { PlayLearnSkillTrail } from '../entities/play-learn-skill-trail.entity';
import {
  PLAY_LEARN_SKILL_ORDER,
  PlayLearnVisibility,
} from '../types/play-learn.type';

/** Regions and milestones. Neither can be deleted, only hidden as a draft. */
@Injectable()
export class PlayLearnMapService {
  constructor(
    @InjectRepository(PlayLearnRegion)
    private readonly regionRepository: Repository<PlayLearnRegion>,
    @InjectRepository(PlayLearnMilestone)
    private readonly milestoneRepository: Repository<PlayLearnMilestone>,
    @InjectRepository(PlayLearnSkillTrail)
    private readonly trailRepository: Repository<PlayLearnSkillTrail>,
    @InjectRepository(PlayLearnQuestion)
    private readonly questionRepository: Repository<PlayLearnQuestion>,
    private readonly dataSource: DataSource,
  ) {}

  async getMap() {
    const [regions, milestones, trails, questionCounts] = await Promise.all([
      this.regionRepository.find({ order: { position: 'ASC' } }),
      this.milestoneRepository.find({ order: { position: 'ASC' } }),
      this.trailRepository.find(),
      this.countQuestions(),
    ]);

    const publishedSkills = new Map<string, number>();
    for (const trail of trails) {
      if (!trail.publishedAt) continue;
      publishedSkills.set(
        trail.milestoneId,
        (publishedSkills.get(trail.milestoneId) ?? 0) + 1,
      );
    }

    // Reserved places count too, so a number never moves when one is filled.
    let reservedBefore = 0;
    return {
      regions: regions.map((region) => {
        const firstNumber = reservedBefore + 1;
        reservedBefore += region.capacity;
        return {
          id: region.id,
          position: region.position,
          title: region.title,
          category: region.category,
          iconName: region.iconName,
          capacity: region.capacity,
          status: region.status,
          firstNumber,
          milestones: milestones
            .filter((milestone) => milestone.regionId === region.id)
            .map((milestone) => {
              const skills = publishedSkills.get(milestone.id) ?? 0;
              return {
                id: milestone.id,
                number: firstNumber + milestone.position - 1,
                title: milestone.title,
                description: milestone.description,
                iconName: milestone.iconName,
                status: milestone.status,
                questionCount: questionCounts.get(milestone.id) ?? 0,
                publishedSkills: skills,
                visibleToStudents:
                  region.status === PlayLearnVisibility.LIVE &&
                  milestone.status === PlayLearnVisibility.LIVE &&
                  skills === PLAY_LEARN_SKILL_ORDER.length,
              };
            }),
        };
      }),
    };
  }

  async createRegion(dto: SavePlayLearnRegionDto): Promise<PlayLearnRegion> {
    const last = await this.regionRepository.maximum('position');
    return this.regionRepository.save(
      this.regionRepository.create({ ...dto, position: (last ?? 0) + 1 }),
    );
  }

  async updateRegion(
    id: string,
    dto: SavePlayLearnRegionDto,
  ): Promise<PlayLearnRegion> {
    return this.dataSource.transaction(async (manager) => {
      const region = await manager.findOne(PlayLearnRegion, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!region) throw new NotFoundException('Region not found.');

      const used = await manager.countBy(PlayLearnMilestone, { regionId: id });
      if (dto.capacity < used) {
        throw new BadRequestException(
          `This region already has ${used} milestones.`,
        );
      }
      return manager.save(Object.assign(region, dto));
    });
  }

  async createMilestone(
    regionId: string,
    dto: SavePlayLearnMilestoneDto,
  ): Promise<PlayLearnMilestone> {
    return this.dataSource.transaction(async (manager) => {
      const region = await manager.findOne(PlayLearnRegion, {
        where: { id: regionId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!region) throw new NotFoundException('Region not found.');

      const used = await manager.countBy(PlayLearnMilestone, { regionId });
      if (used >= region.capacity) {
        throw new BadRequestException('This region is full.');
      }

      const milestone = await manager.save(
        manager.create(PlayLearnMilestone, {
          ...dto,
          regionId,
          position: used + 1,
        }),
      );
      await manager.save(
        PLAY_LEARN_SKILL_ORDER.map((skill) =>
          manager.create(PlayLearnSkillTrail, {
            milestoneId: milestone.id,
            skill,
          }),
        ),
      );
      return milestone;
    });
  }

  async updateMilestone(
    id: string,
    dto: SavePlayLearnMilestoneDto,
  ): Promise<PlayLearnMilestone> {
    const milestone = await this.milestoneRepository.findOneBy({ id });
    if (!milestone) throw new NotFoundException('Milestone not found.');
    return this.milestoneRepository.save(
      Object.assign(milestone, {
        title: dto.title,
        description: dto.description,
        iconName: dto.iconName,
        status: dto.status ?? milestone.status,
      }),
    );
  }

  private async countQuestions(): Promise<Map<string, number>> {
    const rows = await this.questionRepository
      .createQueryBuilder('question')
      .select('question.milestoneId', 'milestoneId')
      .addSelect('COUNT(*)', 'total')
      .groupBy('question.milestoneId')
      .getRawMany<{ milestoneId: string; total: string }>();
    return new Map(rows.map((row) => [row.milestoneId, Number(row.total)]));
  }
}
