import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';

import { S3Service } from '../../files/services/s3.service';
import {
  AudioLesson,
  AudioLessonStatus,
} from '../entities/audio-lesson.entity';
import { AudioLessonsService } from './audio-lessons.service';
import { AudioProcessingService } from './audio-processing.service';

describe('AudioLessonsService', () => {
  const createLesson = (overrides: Partial<AudioLesson> = {}): AudioLesson => ({
    id: 'audio-id',
    slug: 'saluti-e-presentazioni',
    lessonLabel: 'Lesson 1',
    title: 'Saluti e Presentazioni',
    bengaliTitle: 'অভিবাদন ও পরিচয়',
    description: null,
    groupName: null,
    transcript: null,
    translation: null,
    status: AudioLessonStatus.PUBLISHED,
    isPublic: true,
    audioStorageKey: 'italir-pothe/lesson_audio/2026/12/audio.mp3',
    fileName: 'audio.mp3',
    mimeType: 'audio/mpeg',
    fileSizeBytes: 1000,
    durationSeconds: 10,
    createdByAdminId: 'admin-id',
    updatedByAdminId: null,
    publishedAt: new Date('2026-12-07T00:00:00Z'),
    createdAt: new Date('2026-12-07T00:00:00Z'),
    updatedAt: new Date('2026-12-07T00:00:00Z'),
    ...overrides,
  });

  const createService = () => {
    const repository = {
      findOne: jest.fn(),
      save: jest.fn((lesson: AudioLesson) => Promise.resolve(lesson)),
    };
    const s3Service = {
      createCloudFrontUrl: jest.fn(
        (key: string) => `https://cdn.example.com/${key}`,
      ),
    };
    const configService = {
      get: jest.fn((key: string) =>
        key === 'PUBLIC_WEB_BASE_URL' ? 'https://example.com' : undefined,
      ),
    };

    const service = new AudioLessonsService(
      repository as unknown as Repository<AudioLesson>,
      {} as AudioProcessingService,
      s3Service as unknown as S3Service,
      configService as unknown as ConfigService,
    );

    return { repository, s3Service, service };
  };

  it('always makes a draft private', async () => {
    const { repository, service } = createService();
    const lesson = createLesson();
    repository.findOne.mockResolvedValue(lesson);

    const result = await service.updateStatus(
      lesson.slug,
      { status: AudioLessonStatus.DRAFT, isPublic: true },
      'admin-id',
    );

    expect(result.status).toBe(AudioLessonStatus.DRAFT);
    expect(result.isPublic).toBe(false);
    expect(lesson.publishedAt).toBeNull();
  });

  it('returns 404 when an audio lesson is not public and published', async () => {
    const { repository, service } = createService();
    repository.findOne.mockResolvedValue(null);

    await expect(service.getPublic('private-audio')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(repository.findOne).toHaveBeenCalledWith({
      where: {
        slug: 'private-audio',
        status: AudioLessonStatus.PUBLISHED,
        isPublic: true,
      },
    });
  });

  it('returns the CloudFront URL for public audio', async () => {
    const { repository, service } = createService();
    const lesson = createLesson();
    repository.findOne.mockResolvedValue(lesson);

    const result = await service.getPublic(lesson.slug);

    expect(result.audioUrl).toBe(
      `https://cdn.example.com/${lesson.audioStorageKey}`,
    );
  });
});
