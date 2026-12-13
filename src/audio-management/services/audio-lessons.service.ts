import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { In, Repository } from 'typeorm';

import {
  AudioLessonListQueryDto,
  BulkUpdateAudioLessonStatusDto,
  CreateAudioLessonDto,
  UpdateAudioLessonDto,
  UpdateAudioLessonStatusDto,
} from '../dto/audio-lesson.dto';
import {
  AudioLesson,
  AudioLessonStatus,
} from '../entities/audio-lesson.entity';
import { AudioGroup } from '../entities/audio-group.entity';
import {
  AudioProcessingService,
  ProcessedAudio,
  UploadedAudioFile,
} from './audio-processing.service';
import { FilePurpose } from '../../files/entities/file.entity';
import { S3Service } from '../../files/services/s3.service';

@Injectable()
export class AudioLessonsService {
  private readonly logger = new Logger(AudioLessonsService.name);
  private readonly publicWebBaseUrl: string;

  constructor(
    @InjectRepository(AudioLesson)
    private readonly audioLessonRepository: Repository<AudioLesson>,
    private readonly audioProcessingService: AudioProcessingService,
    private readonly s3Service: S3Service,
    configService: ConfigService,
  ) {
    this.publicWebBaseUrl = (
      configService.get<string>('PUBLIC_WEB_BASE_URL') ||
      'http://localhost:3000'
    ).replace(/\/$/, '');
  }

  async create(
    dto: CreateAudioLessonDto,
    file: UploadedAudioFile | undefined,
    adminId: string,
  ) {
    if (!file) {
      throw new BadRequestException('An audio file is required.');
    }

    const processed = await this.audioProcessingService.process(file);
    let storageKey: string | null = null;

    try {
      storageKey = await this.uploadProcessedAudio(processed);
      const status = dto.status ?? AudioLessonStatus.DRAFT;
      const slug = await this.createUniqueSlug(dto.title);
      const lessonCount = await this.audioLessonRepository.count();

      const lesson = this.audioLessonRepository.create({
        slug,
        lessonLabel: dto.lessonLabel ?? `Lesson ${lessonCount + 1}`,
        title: dto.title,
        groupName: dto.groupName ?? null,
        bengaliTitle: dto.bengaliTitle ?? null,
        description: dto.description ?? null,
        transcript: dto.transcript ?? null,
        translation: dto.translation ?? null,
        status,
        isPublic:
          status === AudioLessonStatus.PUBLISHED
            ? (dto.isPublic ?? true)
            : false,
        audioStorageKey: storageKey,
        fileName: processed.originalName,
        mimeType: processed.mimeType,
        fileSizeBytes: processed.sizeBytes,
        durationSeconds: processed.durationSeconds,
        createdByAdminId: adminId,
        updatedByAdminId: null,
        publishedAt: status === AudioLessonStatus.PUBLISHED ? new Date() : null,
      });

      return this.toAdminResponse(
        await this.audioLessonRepository.save(lesson),
      );
    } catch (error) {
      if (storageKey) await this.deleteStorageObjectSafely(storageKey);
      throw error;
    } finally {
      await processed.cleanup();
    }
  }

  async update(
    slug: string,
    dto: UpdateAudioLessonDto,
    file: UploadedAudioFile | undefined,
    adminId: string,
  ) {
    const lesson = await this.findBySlug(slug);
    let processed: ProcessedAudio | null = null;
    let newStorageKey: string | null = null;
    const oldStorageKey = lesson.audioStorageKey;

    try {
      if (file) {
        processed = await this.audioProcessingService.process(file);
        newStorageKey = await this.uploadProcessedAudio(processed);
        lesson.audioStorageKey = newStorageKey;
        lesson.fileName = processed.originalName;
        lesson.mimeType = processed.mimeType;
        lesson.fileSizeBytes = processed.sizeBytes;
        lesson.durationSeconds = processed.durationSeconds;
      }

      if (dto.title !== undefined) lesson.title = dto.title;
      if (dto.groupName !== undefined) lesson.groupName = dto.groupName;
      if (dto.lessonLabel !== undefined) {
        lesson.lessonLabel = dto.lessonLabel ?? 'Audio lesson';
      }
      if (dto.bengaliTitle !== undefined) {
        lesson.bengaliTitle = dto.bengaliTitle;
      }
      if (dto.description !== undefined) lesson.description = dto.description;
      if (dto.transcript !== undefined) lesson.transcript = dto.transcript;
      if (dto.translation !== undefined) lesson.translation = dto.translation;

      this.applyPublicationChanges(lesson, dto);
      lesson.updatedByAdminId = adminId;

      const saved = await this.audioLessonRepository.save(lesson);
      if (newStorageKey && oldStorageKey !== newStorageKey) {
        await this.deleteStorageObjectSafely(oldStorageKey);
      }
      return this.toAdminResponse(saved);
    } catch (error) {
      if (newStorageKey) await this.deleteStorageObjectSafely(newStorageKey);
      throw error;
    } finally {
      if (processed) await processed.cleanup();
    }
  }

  async listGroups(): Promise<string[]> {
    const [savedGroups, assignedGroups] = await Promise.all([
      this.audioLessonRepository.manager.getRepository(AudioGroup).find(),
      this.audioLessonRepository
        .createQueryBuilder('audio')
        .select('audio.groupName', 'name')
        .distinct(true)
        .where('audio.groupName IS NOT NULL')
        .getRawMany<{ name: string }>(),
    ]);

    const removedNames = new Set(
      savedGroups.filter((group) => group.isRemoved).map(({ name }) => name),
    );
    return [...new Set([...savedGroups, ...assignedGroups].map(({ name }) => name))]
      .filter((name) => name && !removedNames.has(name))
      .sort((first, second) => first.localeCompare(second));
  }

  async deleteGroup(name: string) {
    await this.audioLessonRepository.manager
      .getRepository(AudioGroup)
      .upsert({ name, isRemoved: true }, ['name']);

    return { deleted: true };
  }

  async createGroup(name: string) {
    const result = await this.audioLessonRepository.manager
      .getRepository(AudioGroup)
      .createQueryBuilder()
      .insert()
      .values({ name })
      .orIgnore()
      .returning('name')
      .execute();

    if (!result.raw.length) {
      throw new ConflictException('A group with this name already exists.');
    }
    return { name };
  }

  async list(query: AudioLessonListQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const builder = this.audioLessonRepository
      .createQueryBuilder('audio')
      .orderBy('audio.updatedAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (query.search?.trim()) {
      builder.andWhere(
        `(audio.title ILIKE :search OR audio."bengaliTitle" ILIKE :search OR audio.description ILIKE :search)`,
        { search: `%${query.search.trim()}%` },
      );
    }
    if (query.status && query.status !== 'all') {
      builder.andWhere('audio.status = :status', { status: query.status });
    }
    if (query.visibility && query.visibility !== 'all') {
      builder.andWhere('audio.isPublic = :isPublic', {
        isPublic: query.visibility === 'public',
      });
    }
    if (query.groupName) {
      builder.andWhere('audio.groupName = :groupName', {
        groupName: query.groupName,
      });
    }

    const [[lessons, totalItems], groupNames] = await Promise.all([
      builder.getManyAndCount(),
      this.listGroups(),
    ]);
    const counts = await this.audioLessonRepository
      .createQueryBuilder('audio')
      .select('COUNT(*)', 'total')
      .addSelect(
        `COUNT(*) FILTER (WHERE audio.status = 'published')`,
        'published',
      )
      .addSelect(`COUNT(*) FILTER (WHERE audio.status = 'draft')`, 'draft')
      .addSelect(`COUNT(*) FILTER (WHERE audio."isPublic" = true)`, 'public')
      .getRawOne<{
        total: string;
        published: string;
        draft: string;
        public: string;
      }>();

    return {
      items: lessons.map((lesson) => this.toAdminResponse(lesson)),
      groupNames,
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.ceil(totalItems / limit),
      },
      summary: {
        total: Number(counts?.total ?? 0),
        published: Number(counts?.published ?? 0),
        draft: Number(counts?.draft ?? 0),
        public: Number(counts?.public ?? 0),
      },
    };
  }

  async getAdmin(slug: string) {
    return this.toAdminResponse(await this.findBySlug(slug));
  }

  async getAdminPreviewUrl(slug: string) {
    const lesson = await this.findBySlug(slug);
    return {
      url: await this.s3Service.createSignedReadUrl({
        storageKey: lesson.audioStorageKey,
        mimeType: lesson.mimeType,
        originalName: lesson.fileName,
      }),
      expiresInSeconds: this.s3Service.getReadUrlExpiresInSeconds(),
    };
  }

  async getPublic(slug: string) {
    const lesson = await this.audioLessonRepository.findOne({
      where: {
        slug,
        status: AudioLessonStatus.PUBLISHED,
        isPublic: true,
      },
    });
    if (!lesson) throw new NotFoundException('Audio lesson not found.');

    return {
      id: lesson.id,
      slug: lesson.slug,
      lessonLabel: lesson.lessonLabel,
      title: lesson.title,
      bengaliTitle: lesson.bengaliTitle,
      description: lesson.description,
      transcript: lesson.transcript,
      translation: lesson.translation,
      durationSeconds: lesson.durationSeconds,
      audioUrl:
        lesson.status === AudioLessonStatus.PUBLISHED && lesson.isPublic
          ? this.s3Service.createCloudFrontUrl(lesson.audioStorageKey)
          : null,
      publishedAt: lesson.publishedAt,
    };
  }

  async updateStatus(
    slug: string,
    dto: UpdateAudioLessonStatusDto,
    adminId: string,
  ) {
    const lesson = await this.findBySlug(slug);
    this.applyPublicationChanges(lesson, dto);
    lesson.updatedByAdminId = adminId;
    return this.toAdminResponse(await this.audioLessonRepository.save(lesson));
  }

  async bulkUpdateStatus(dto: BulkUpdateAudioLessonStatusDto, adminId: string) {
    const uniqueSlugs = [...new Set(dto.slugs.map((slug) => slug.trim()))];
    const lessons = await this.audioLessonRepository.find({
      where: { slug: In(uniqueSlugs) },
    });
    if (lessons.length !== uniqueSlugs.length) {
      throw new NotFoundException('One or more audio lessons were not found.');
    }

    for (const lesson of lessons) {
      this.applyPublicationChanges(lesson, dto);
      lesson.updatedByAdminId = adminId;
    }
    await this.audioLessonRepository.save(lessons);
    return { updated: lessons.length };
  }

  async delete(slug: string) {
    const lesson = await this.findBySlug(slug);
    await this.audioLessonRepository.remove(lesson);
    await this.deleteStorageObjectSafely(lesson.audioStorageKey);
    return { deleted: true };
  }

  async bulkDelete(slugs: string[]) {
    const uniqueSlugs = [...new Set(slugs.map((slug) => slug.trim()))];
    const lessons = await this.audioLessonRepository.find({
      where: { slug: In(uniqueSlugs) },
    });
    if (lessons.length !== uniqueSlugs.length) {
      throw new NotFoundException('One or more audio lessons were not found.');
    }
    await this.audioLessonRepository.remove(lessons);
    await Promise.all(
      lessons.map((lesson) =>
        this.deleteStorageObjectSafely(lesson.audioStorageKey),
      ),
    );
    return { deleted: lessons.length };
  }

  private async uploadProcessedAudio(
    processed: ProcessedAudio,
  ): Promise<string> {
    const storageKey = this.s3Service.createStorageKey(
      FilePurpose.LESSON_AUDIO,
      `${randomUUID()}.mp3`,
    );
    await this.s3Service.uploadLocalFile({
      storageKey,
      localPath: processed.localPath,
      mimeType: processed.mimeType,
      cacheControl: 'public, max-age=31536000, immutable',
    });
    return storageKey;
  }

  private applyPublicationChanges(
    lesson: AudioLesson,
    dto: Pick<UpdateAudioLessonDto, 'status' | 'isPublic'>,
  ): void {
    const previousStatus = lesson.status;
    if (dto.status !== undefined) lesson.status = dto.status;
    if (dto.isPublic !== undefined) lesson.isPublic = dto.isPublic;

    if (lesson.status === AudioLessonStatus.DRAFT) {
      lesson.isPublic = false;
      lesson.publishedAt = null;
    } else if (previousStatus !== AudioLessonStatus.PUBLISHED) {
      lesson.publishedAt = new Date();
    }
  }

  private async findBySlug(slug: string): Promise<AudioLesson> {
    const lesson = await this.audioLessonRepository.findOne({
      where: { slug },
    });
    if (!lesson) throw new NotFoundException('Audio lesson not found.');
    return lesson;
  }

  private async createUniqueSlug(title: string): Promise<string> {
    const baseSlug =
      title
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/[\s_-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'audio';

    let candidate = baseSlug;
    let suffix = 2;
    while (
      await this.audioLessonRepository.exists({ where: { slug: candidate } })
    ) {
      candidate = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    return candidate;
  }

  private toAdminResponse(lesson: AudioLesson) {
    return {
      id: lesson.id,
      slug: lesson.slug,
      lessonLabel: lesson.lessonLabel,
      title: lesson.title,
      groupName: lesson.groupName,
      bengaliTitle: lesson.bengaliTitle,
      description: lesson.description,
      transcript: lesson.transcript,
      translation: lesson.translation,
      status: lesson.status,
      isPublic: lesson.isPublic,
      durationSeconds: lesson.durationSeconds,
      fileName: lesson.fileName,
      fileSizeBytes: lesson.fileSizeBytes,
      audioUrl:
        lesson.status === AudioLessonStatus.PUBLISHED && lesson.isPublic
          ? this.s3Service.createCloudFrontUrl(lesson.audioStorageKey)
          : null,
      publicPageUrl: `${this.publicWebBaseUrl}/audio/${lesson.slug}`,
      createdAt: lesson.createdAt,
      updatedAt: lesson.updatedAt,
      publishedAt: lesson.publishedAt,
    };
  }

  private async deleteStorageObjectSafely(storageKey: string): Promise<void> {
    try {
      await this.s3Service.deleteObject(storageKey);
    } catch (error) {
      this.logger.error(
        `Failed to delete audio object ${storageKey}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }
}
