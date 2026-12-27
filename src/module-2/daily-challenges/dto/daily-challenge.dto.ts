import {
  IsDateString,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Min,
} from 'class-validator';

import {
  DailyChallengeTaskKey,
  LearningActivityType,
} from '../types/daily-challenge.type';

export class DailyChallengeQueryDto {
  @IsOptional()
  @IsDateString()
  date?: string;
}

export class StreakHistoryQueryDto {
  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from: string;

  @IsDateString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to: string;
}

export class RecordLearningActivityDto {
  @IsEnum(LearningActivityType)
  activityType: LearningActivityType;

  @IsOptional()
  @IsInt()
  @Min(1)
  value?: number;

  @IsOptional()
  @IsString()
  sourceId?: string;

  @IsOptional()
  @IsDateString()
  clientActivityDate?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class ClaimDailyChallengeTaskDto {
  @IsEnum(DailyChallengeTaskKey)
  taskKey: DailyChallengeTaskKey;

  @IsOptional()
  @IsDateString()
  challengeDate?: string;
}

export class RestoreStreakDto {
  /** Freezes the learner agreed to spend. */
  @IsInt()
  @Min(0)
  freezeCount: number;

  @IsOptional()
  @IsDateString()
  challengeDate?: string;
}

export class OpenDailyChestDto {
  @IsOptional()
  @IsDateString()
  challengeDate?: string;
}
