import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository, SelectQueryBuilder } from 'typeorm';

import { CILS_PART_TYPES } from '../constants/cils-part-types.constant';
import {
  CilsBulkSetsDto,
  CilsSetListQueryDto,
  CreateCilsSetDto,
  UpdateCilsSetDto,
} from '../dto/cils-question-set.dto';
import { CilsQuestionSet } from '../entities/cils-question-set.entity';
import type { CilsPart } from '../types/cils-exam.type';
import {
  CILS_PARTS,
  CILS_SKILL_ORDER,
  CilsSetStatus,
  CilsSkill,
} from '../types/cils-exam.type';
import { parseCilsSet } from '../utils/cils-set-content.util';
import { CilsMediaService } from './cils-media.service';

const MAX_TITLE_LENGTH = 200;

/** The question bank of the CILS exam. */
@Injectable()
export class CilsQuestionSetsService {
  constructor(
    @InjectRepository(CilsQuestionSet)
    private readonly setRepository: Repository<CilsQuestionSet>,
    private readonly mediaService: CilsMediaService,
  ) {}

  /** How many sets and questions every part has. */
  async getStats() {
    const rows = await this.setRepository
      .createQueryBuilder('questionSet')
      .select('questionSet.skill', 'skill')
      .addSelect('questionSet.part', 'part')
      .addSelect('COUNT(*)::int', 'sets')
      .addSelect(
        'COUNT(*) FILTER (WHERE questionSet.status = :published)::int',
        'publishedSets',
      )
      .addSelect('SUM(questionSet.itemCount)::int', 'questions')
      .setParameter('published', CilsSetStatus.PUBLISHED)
      .groupBy('questionSet.skill')
      .addGroupBy('questionSet.part')
      .getRawMany<{
        skill: CilsSkill;
        part: CilsPart;
        sets: number;
        publishedSets: number;
        questions: number;
      }>();

    return {
      skills: CILS_SKILL_ORDER.map((skill) => ({
        skill,
        parts: CILS_PARTS.map((part) => {
          const row = rows.find(
            (item) => item.skill === skill && item.part === part,
          );
          return {
            part,
            label: CILS_PART_TYPES[skill][part].label,
            sets: row?.sets ?? 0,
            publishedSets: row?.publishedSets ?? 0,
            questions: row?.questions ?? 0,
          };
        }),
      })),
    };
  }

  async list(query: CilsSetListQueryDto) {
    const builder = this.setRepository.createQueryBuilder('questionSet');
    if (query.skill) {
      builder.andWhere('questionSet.skill = :skill', { skill: query.skill });
    }
    if (query.part) {
      builder.andWhere('questionSet.part = :part', { part: query.part });
    }
    if (query.status) {
      builder.andWhere('questionSet.status = :status', {
        status: query.status,
      });
    }
    if (query.search) {
      this.addSearch(builder, query.search);
    }

    const [sets, total] = await builder
      .orderBy('questionSet.createdAt', 'DESC')
      .addOrderBy('questionSet.id', 'ASC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit)
      .getManyAndCount();
    return {
      items: sets.map((set) => this.toRow(set)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getOne(id: string) {
    return this.toDetails(await this.findSet(id));
  }

  async create(dto: CreateCilsSetDto) {
    const set = this.setRepository.create({ skill: dto.skill, part: dto.part });
    return this.saveForm(set, dto);
  }

  /** Exams that already started keep the questions they were given. */
  async update(id: string, dto: UpdateCilsSetDto) {
    return this.saveForm(await this.findSet(id), dto);
  }

  async remove(id: string) {
    await this.setRepository.softRemove(await this.findSet(id));
    return { id };
  }

  /** Says what is wrong in each row of a CSV file. Saves nothing. */
  checkMany(skill: CilsSkill, { sets }: CilsBulkSetsDto) {
    return {
      rows: sets.map((row) => {
        const { itemCount, mediaStatus, invalid, missing } = this.readForm(
          skill,
          row.part,
          row,
        );
        return {
          label: CILS_PART_TYPES[skill][row.part].label,
          itemCount,
          mediaStatus,
          problems: [...invalid, ...missing],
        };
      }),
    };
  }

  /**
   * Saves every row, or none when one of them is refused. A row that still
   * waits for its audio or pictures is saved as a draft.
   */
  async createMany(skill: CilsSkill, dto: CilsBulkSetsDto) {
    const problems: string[] = [];
    const now = Date.now();
    const sets = dto.sets.map((row, position) => {
      const form = this.readForm(skill, row.part, row);
      problems.push(
        ...[...form.invalid, ...form.missing].map(
          (problem) => `Row ${position + 1}: ${problem}`,
        ),
      );
      return this.setRepository.create({
        skill,
        part: row.part,
        title: row.title,
        content: form.content,
        itemCount: form.itemCount,
        mediaStatus: form.mediaStatus,
        status: form.missingFiles.length
          ? CilsSetStatus.DRAFT
          : CilsSetStatus.PUBLISHED,
        // The newest set is first in the list, so the file keeps its order.
        createdAt: new Date(now - position),
      });
    });
    if (problems.length) throw new BadRequestException(problems);
    await this.mediaService.assertUsable(sets);

    await this.setRepository.save(sets);
    const drafts = sets.filter((set) => set.status === CilsSetStatus.DRAFT);
    return {
      created: sets.length,
      published: sets.length - drafts.length,
      drafts: drafts.length,
    };
  }

  private async saveForm(set: CilsQuestionSet, dto: UpdateCilsSetDto) {
    const form = this.readForm(set.skill, set.part, dto);
    const problems =
      dto.status === CilsSetStatus.PUBLISHED
        ? [...form.invalid, ...form.missing, ...form.missingFiles]
        : form.invalid;
    if (problems.length) throw new BadRequestException(problems);

    Object.assign(set, {
      title: dto.title,
      content: form.content,
      itemCount: form.itemCount,
      mediaStatus: form.mediaStatus,
      status: dto.status,
    });
    await this.mediaService.assertUsable([set]);
    return this.toDetails(await this.setRepository.save(set));
  }

  private readForm(
    skill: CilsSkill,
    part: CilsPart,
    dto: Pick<UpdateCilsSetDto, 'title' | 'content'>,
  ) {
    const form = parseCilsSet(CILS_PART_TYPES[skill][part], dto.content);
    if (!dto.title) form.missing.unshift('The question title is required.');
    if (dto.title.length > MAX_TITLE_LENGTH) {
      form.invalid.unshift(
        `The question title can have at most ${MAX_TITLE_LENGTH} characters.`,
      );
    }
    return form;
  }

  /** A search for "cloze" also finds the sets of that type. */
  private addSearch(
    builder: SelectQueryBuilder<CilsQuestionSet>,
    value: string,
  ): void {
    const search = value.toLowerCase();
    builder.andWhere(
      new Brackets((where) => {
        where.where('questionSet.title ILIKE :search', {
          search: `%${search.replace(/[\\%_]/g, '\\$&')}%`,
        });
        for (const skill of CILS_SKILL_ORDER) {
          for (const part of CILS_PARTS) {
            const label = CILS_PART_TYPES[skill][part].label.toLowerCase();
            if (!label.includes(search)) continue;
            const key = `${skill}${part}`;
            where.orWhere(
              `(questionSet.skill = :skill_${key} AND questionSet.part = :part_${key})`,
              { [`skill_${key}`]: skill, [`part_${key}`]: part },
            );
          }
        }
      }),
    );
  }

  private async findSet(id: string): Promise<CilsQuestionSet> {
    const set = await this.setRepository.findOneBy({ id });
    if (!set) throw new NotFoundException('Question set not found.');
    return set;
  }

  private toRow(set: CilsQuestionSet) {
    return {
      id: set.id,
      skill: set.skill,
      part: set.part,
      label: CILS_PART_TYPES[set.skill][set.part].label,
      title: set.title,
      itemCount: set.itemCount,
      mediaStatus: set.mediaStatus,
      status: set.status,
      createdAt: set.createdAt,
      updatedAt: set.updatedAt,
    };
  }

  private async toDetails(set: CilsQuestionSet) {
    return {
      ...this.toRow(set),
      content: set.content,
      files: await this.mediaService.getLinks(set),
    };
  }
}
