import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';

import {
  CreateSurvivalSentenceDto,
  UpdateSurvivalSentenceDto,
} from '../dto/admin-survival.dto';
import { SurvivalSentenceQueryDto } from '../dto/survival.dto';
import { SurvivalSentence } from '../entities/survival-sentence.entity';
import { SurvivalSituation } from '../entities/survival-situation.entity';

/** Sentences of a situation or of the main guide, shared by admin and app. */
@Injectable()
export class SurvivalSentencesService {
  constructor(
    @InjectRepository(SurvivalSentence)
    private readonly sentenceRepository: Repository<SurvivalSentence>,

    @InjectRepository(SurvivalSituation)
    private readonly situationRepository: Repository<SurvivalSituation>,
  ) {}

  async create(
    situationId: string,
    dto: CreateSurvivalSentenceDto,
    adminId: string,
  ) {
    if (!(await this.situationRepository.existsBy({ id: situationId }))) {
      throw new NotFoundException('Survival situation not found');
    }

    // A new sentence always goes last.
    const lastSortOrder =
      (await this.sentenceRepository.maximum('sortOrder', { situationId })) ??
      0;

    return this.sentenceRepository.save(
      this.sentenceRepository.create({
        situationId,
        italianSentence: this.requireText(dto.italianSentence),
        bengaliTranslation: this.requireText(dto.bengaliTranslation),
        sortOrder: lastSortOrder + 1,
        createdByAdminId: adminId,
      }),
    );
  }

  async findAll(situationId: string, query: SurvivalSentenceQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const queryBuilder = this.sentenceRepository
      .createQueryBuilder('sentence')
      .where('sentence.situationId = :situationId', { situationId })
      .orderBy('sentence.sortOrder', 'ASC')
      .addOrderBy('sentence.createdAt', 'ASC')
      .skip((page - 1) * limit)
      .take(limit);

    if (query.search?.trim()) {
      const search = `%${query.search.trim()}%`;

      queryBuilder.andWhere(
        new Brackets((qb) => {
          qb.where('sentence.italianSentence ILIKE :search', {
            search,
          }).orWhere('sentence.bengaliTranslation ILIKE :search', { search });
        }),
      );
    }

    const [sentences, total] = await queryBuilder.getManyAndCount();

    return {
      items: sentences.map((sentence) => ({
        id: sentence.id,
        italianSentence: sentence.italianSentence,
        bengaliTranslation: sentence.bengaliTranslation,
        sortOrder: sentence.sortOrder,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async update(sentenceId: string, dto: UpdateSurvivalSentenceDto) {
    const sentence = await this.sentenceRepository.findOneBy({
      id: sentenceId,
    });

    if (!sentence) {
      throw new NotFoundException('Survival sentence not found');
    }

    if (dto.italianSentence != null) {
      sentence.italianSentence = this.requireText(dto.italianSentence);
    }

    if (dto.bengaliTranslation != null) {
      sentence.bengaliTranslation = this.requireText(dto.bengaliTranslation);
    }

    return this.sentenceRepository.save(sentence);
  }

  async delete(sentenceId: string) {
    const result = await this.sentenceRepository.delete({ id: sentenceId });

    if (!result.affected) {
      throw new NotFoundException('Survival sentence not found');
    }

    return { message: 'Survival sentence deleted successfully', sentenceId };
  }

  async deleteForSituation(situationId: string) {
    await this.sentenceRepository.delete({ situationId });
  }

  async count(situationId: string) {
    return this.sentenceRepository.countBy({ situationId });
  }

  private requireText(value: string) {
    const text = value.trim();

    if (!text) {
      throw new BadRequestException(
        'Italian sentence and Bangla translation are required',
      );
    }

    return text;
  }
}
