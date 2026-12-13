import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

import { AudioLessonStatus } from '../entities/audio-lesson.entity';

const optionalTrimmedString = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') return value;
  const normalized = value.trim();
  return normalized.length ? normalized : null;
};

const formDataBoolean = ({ value }: { value: unknown }) => {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
};

export class CreateAudioGroupDto {
  @Transform(optionalTrimmedString)
  @IsString()
  @Length(1, 100)
  name: string;
}

export class CreateAudioLessonDto {
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @Length(1, 180)
  title: string;

  @Transform(optionalTrimmedString)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  groupName?: string | null;

  @Transform(optionalTrimmedString)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  lessonLabel?: string | null;

  @Transform(optionalTrimmedString)
  @IsOptional()
  @IsString()
  @MaxLength(180)
  bengaliTitle?: string | null;

  @Transform(optionalTrimmedString)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @Transform(optionalTrimmedString)
  @IsOptional()
  @IsString()
  @MaxLength(50_000)
  transcript?: string | null;

  @Transform(optionalTrimmedString)
  @IsOptional()
  @IsString()
  @MaxLength(50_000)
  translation?: string | null;

  @IsOptional()
  @IsEnum(AudioLessonStatus)
  status?: AudioLessonStatus;

  @Transform(formDataBoolean)
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;
}

export class UpdateAudioLessonDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @Length(1, 180)
  title?: string;

  @Transform(optionalTrimmedString)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  groupName?: string | null;

  @Transform(optionalTrimmedString)
  @IsOptional()
  @IsString()
  @MaxLength(100)
  lessonLabel?: string | null;

  @Transform(optionalTrimmedString)
  @IsOptional()
  @IsString()
  @MaxLength(180)
  bengaliTitle?: string | null;

  @Transform(optionalTrimmedString)
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @Transform(optionalTrimmedString)
  @IsOptional()
  @IsString()
  @MaxLength(50_000)
  transcript?: string | null;

  @Transform(optionalTrimmedString)
  @IsOptional()
  @IsString()
  @MaxLength(50_000)
  translation?: string | null;

  @IsOptional()
  @IsEnum(AudioLessonStatus)
  status?: AudioLessonStatus;

  @Transform(formDataBoolean)
  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;
}

export class AudioLessonListQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  groupName?: string;

  @IsOptional()
  @IsIn(['all', ...Object.values(AudioLessonStatus)])
  status?: 'all' | AudioLessonStatus;

  @IsOptional()
  @IsIn(['all', 'public', 'private'])
  visibility?: 'all' | 'public' | 'private';

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  page = 1;

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 10;
}

export class UpdateAudioLessonStatusDto {
  @IsEnum(AudioLessonStatus)
  status: AudioLessonStatus;

  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;
}

export class BulkUpdateAudioLessonStatusDto extends UpdateAudioLessonStatusDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  slugs: string[];
}

export class BulkDeleteAudioLessonsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  slugs: string[];
}
