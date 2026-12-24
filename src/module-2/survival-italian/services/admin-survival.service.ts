import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, IsNull, Not, Repository } from 'typeorm';

import { FilesService } from 'src/files/services/files.service';
import {
  AdminSurvivalSituationQueryDto,
  CreateSurvivalSituationDto,
  SortOrder,
  SurvivalGuideContentDto,
  SurvivalSituationSortBy,
  UpdateSurvivalMainGuideDto,
  UpdateSurvivalSituationDto,
} from '../dto/admin-survival.dto';
import {
  SurvivalCardVariant,
  SurvivalSituation,
  SurvivalSituationStatus,
} from '../entities/survival-situation.entity';
import { UserSurvivalProgress } from '../entities/user-survival-progress.entity';
import { SurvivalSentencesService } from './survival-sentences.service';

@Injectable()
export class AdminSurvivalService {
  constructor(
    @InjectRepository(SurvivalSituation)
    private readonly situationRepository: Repository<SurvivalSituation>,

    @InjectRepository(UserSurvivalProgress)
    private readonly progressRepository: Repository<UserSurvivalProgress>,

    private readonly filesService: FilesService,
    private readonly sentencesService: SurvivalSentencesService,
  ) {}

  async getMainGuide() {
    const guide = await this.situationRepository.findOne({
      where: { isMainGuide: true },
    });

    return { guide: guide ? await this.buildMainGuideResponse(guide) : null };
  }

  /** Creates the guide on the first save, then keeps updating the same row. */
  async saveMainGuide(dto: UpdateSurvivalMainGuideDto, adminId: string) {
    if (dto.resourceFileId) {
      await this.assertPdfFile(dto.resourceFileId);
    }

    const guide =
      (await this.situationRepository.findOne({
        where: { isMainGuide: true },
      })) ??
      this.situationRepository.create({
        title: 'Main Introduction Video',
        iconKey: 'shield',
        cardColor: '#1C482B',
        isMainGuide: true,
        createdByAdminId: adminId,
      });

    await this.applyGuideContent(guide, dto);

    if (dto.resourceFileId !== undefined) {
      guide.resourceFileId = dto.resourceFileId;
    }

    guide.status = SurvivalSituationStatus.PUBLISHED;
    guide.publishedAt = new Date();

    const saved = await this.situationRepository.save(guide);

    return { guide: await this.buildMainGuideResponse(saved) };
  }

  async create(dto: CreateSurvivalSituationDto, adminId: string) {
    await this.assertPdfFile(dto.resourceFileId);

    const situation = this.situationRepository.create({
      title: dto.title.trim(),
      subtitleBn: dto.subtitleBn ? dto.subtitleBn.trim() : null,
      iconKey: dto.iconKey.trim(),
      cardColor: dto.cardColor.trim(),
      cardVariant: dto.cardVariant ?? SurvivalCardVariant.NORMAL,
      resourceFileId: dto.resourceFileId,
      status: SurvivalSituationStatus.PUBLISHED,
      sortOrder: dto.sortOrder ?? 0,
      createdByAdminId: adminId,
      publishedAt: new Date(),
    });

    await this.applyGuideContent(situation, dto);

    return this.situationRepository.save(situation);
  }

  async findAll(query: AdminSurvivalSituationQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;

    const sortBy = query.sortBy ?? SurvivalSituationSortBy.SORT_ORDER;
    const sortOrder = query.sortOrder ?? SortOrder.ASC;

    const queryBuilder = this.situationRepository
      .createQueryBuilder('situation')
      .where('situation.status != :archived', {
        archived: SurvivalSituationStatus.ARCHIVED,
      })
      .andWhere('situation.isMainGuide = false')
      .skip((page - 1) * limit)
      .take(limit);

    if (query.status) {
      queryBuilder.andWhere('situation.status = :status', {
        status: query.status,
      });
    }

    if (query.search?.trim()) {
      const search = `%${query.search.trim()}%`;

      queryBuilder.andWhere(
        new Brackets((qb) => {
          qb.where('situation.title ILIKE :search', { search }).orWhere(
            'situation.subtitleBn ILIKE :search',
            { search },
          );
        }),
      );
    }

    queryBuilder.orderBy(`situation.${sortBy}`, sortOrder);

    if (sortBy !== SurvivalSituationSortBy.SORT_ORDER) {
      queryBuilder.addOrderBy('situation.sortOrder', 'ASC');
    }

    if (sortBy !== SurvivalSituationSortBy.CREATED_AT) {
      queryBuilder.addOrderBy('situation.createdAt', 'DESC');
    }

    const [items, total] = await queryBuilder.getManyAndCount();

    return {
      items,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        sortBy,
        sortOrder,
      },
    };
  }

  async getSummaryMetrics() {
    const totalSituations = await this.situationRepository.count({
      where: {
        status: Not(SurvivalSituationStatus.ARCHIVED),
        isMainGuide: false,
      },
    });

    const pdfsAttached = await this.situationRepository.count({
      where: {
        status: Not(SurvivalSituationStatus.ARCHIVED),
        isMainGuide: false,
        resourceFileId: Not(IsNull()),
      },
    });

    const missingBengali = await this.situationRepository
      .createQueryBuilder('situation')
      .where('situation.status != :archived', {
        archived: SurvivalSituationStatus.ARCHIVED,
      })
      .andWhere('situation.isMainGuide = false')
      .andWhere(
        new Brackets((qb) => {
          qb.where('situation.subtitleBn IS NULL').orWhere(
            "TRIM(situation.subtitleBn) = ''",
          );
        }),
      )
      .getCount();

    const completionPercent =
      totalSituations === 0
        ? 0
        : Math.round((pdfsAttached / totalSituations) * 100);

    return {
      totalSituations,
      pdfsAttached,
      missingBengali,
      completionPercent,
    };
  }

  async findOne(id: string) {
    const situation = await this.findSituationOrFail(id);

    return {
      ...situation,
      resource: await this.buildResourceResponse(situation.resourceFileId),
    };
  }

  async update(id: string, dto: UpdateSurvivalSituationDto) {
    const situation = await this.findSituationOrFail(id);

    if (dto.resourceFileId) {
      await this.assertPdfFile(dto.resourceFileId);
    }

    if (dto.title !== undefined) {
      situation.title = dto.title.trim();
    }

    if (dto.subtitleBn !== undefined) {
      situation.subtitleBn = dto.subtitleBn.trim() || null;
    }

    if (dto.iconKey !== undefined) {
      situation.iconKey = dto.iconKey.trim();
    }

    if (dto.cardColor !== undefined) {
      situation.cardColor = dto.cardColor.trim();
    }

    if (dto.cardVariant !== undefined) {
      situation.cardVariant = dto.cardVariant;
    }

    if (dto.resourceFileId !== undefined) {
      situation.resourceFileId = dto.resourceFileId || null;
    }

    if (dto.sortOrder !== undefined) {
      situation.sortOrder = dto.sortOrder;
    }

    await this.applyGuideContent(situation, dto);

    situation.status = SurvivalSituationStatus.PUBLISHED;
    situation.publishedAt = new Date();

    return this.situationRepository.save(situation);
  }

  async delete(id: string) {
    const situation = await this.findSituationOrFail(id);

    await this.progressRepository.delete({
      situationId: situation.id,
    });

    await this.sentencesService.deleteForSituation(situation.id);

    await this.situationRepository.remove(situation);

    return {
      message: 'Survival situation deleted successfully',
      situationId: id,
    };
  }

  private async findSituationOrFail(id: string) {
    const situation = await this.situationRepository.findOne({
      where: { id, isMainGuide: false },
    });

    if (!situation || situation.status === SurvivalSituationStatus.ARCHIVED) {
      throw new NotFoundException('Survival situation not found');
    }

    return situation;
  }

  async deleteMainGuide() {
    const guide = await this.situationRepository.findOne({
      where: { isMainGuide: true },
    });

    if (!guide) {
      throw new NotFoundException('Main introduction video not found');
    }

    await this.sentencesService.deleteForSituation(guide.id);
    await this.situationRepository.remove(guide);

    return { message: 'Main introduction video deleted successfully' };
  }

  private async applyGuideContent(
    situation: SurvivalSituation,
    dto: SurvivalGuideContentDto,
  ) {
    if (dto.videoFileId) {
      await this.assertVideoFile(dto.videoFileId);
    }

    if (dto.videoTitle !== undefined) {
      situation.videoTitle = dto.videoTitle?.trim() || null;
    }

    if (dto.videoTitleBn !== undefined) {
      situation.videoTitleBn = dto.videoTitleBn?.trim() || null;
    }

    if (dto.description !== undefined) {
      situation.description = dto.description?.trim() || null;
    }

    if (dto.videoFileId !== undefined) {
      situation.videoFileId = dto.videoFileId;
    }
  }

  private async buildMainGuideResponse(guide: SurvivalSituation) {
    return {
      id: guide.id,
      videoTitle: guide.videoTitle,
      videoTitleBn: guide.videoTitleBn,
      description: guide.description,
      videoFileId: guide.videoFileId,
      resourceFileId: guide.resourceFileId,
      sentenceCount: await this.sentencesService.count(guide.id),
    };
  }

  private async assertVideoFile(fileId: string) {
    const file = await this.filesService.findActiveFileById(fileId);

    if (!file.mimeType.startsWith('video/')) {
      throw new BadRequestException('Survival video must be a video file');
    }

    return file;
  }

  private async assertPdfFile(fileId: string) {
    const file = await this.filesService.findActiveFileById(fileId);

    if (file.mimeType !== 'application/pdf') {
      throw new BadRequestException('Survival resource must be a PDF file');
    }

    return file;
  }

  private async buildResourceResponse(fileId: string | null) {
    if (!fileId) {
      return null;
    }

    return this.filesService.createSignedReadUrl(fileId);
  }
}
