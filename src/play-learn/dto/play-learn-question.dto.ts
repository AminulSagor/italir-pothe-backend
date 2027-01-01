import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { PLAY_LEARN_QUESTION_TYPE_IDS } from '../constants/play-learn-question-types.constant';
import {
  PlayLearnMediaStatus,
  PlayLearnQuestionStatus,
  PlayLearnSkill,
} from '../types/play-learn.type';

const MAX_BULK_QUESTIONS = 500;

const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export class UpdatePlayLearnQuestionDto {
  /** Checked field by field against the question type. */
  @IsObject()
  content: Record<string, unknown>;

  /** Both messages may be empty only in a draft. */
  @Trim()
  @IsString()
  @MaxLength(500)
  correctFeedback: string;

  @Trim()
  @IsString()
  @MaxLength(500)
  incorrectFeedback: string;

  @IsEnum(PlayLearnQuestionStatus)
  status: PlayLearnQuestionStatus;
}

/** The type of a question never changes after it is created. */
export class CreatePlayLearnQuestionDto extends UpdatePlayLearnQuestionDto {
  @IsIn(PLAY_LEARN_QUESTION_TYPE_IDS)
  type: string;
}

/** A row of a CSV file. Its mistakes are reported, not refused. */
export class PlayLearnBulkRowDto {
  @IsIn(PLAY_LEARN_QUESTION_TYPE_IDS)
  type: string;

  @IsObject()
  content: Record<string, unknown>;

  @Trim()
  @IsString()
  correctFeedback: string;

  @Trim()
  @IsString()
  incorrectFeedback: string;
}

export class CheckPlayLearnQuestionsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BULK_QUESTIONS)
  @ValidateNested({ each: true })
  @Type(() => PlayLearnBulkRowDto)
  questions: PlayLearnBulkRowDto[];
}

export class CreatePlayLearnQuestionsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BULK_QUESTIONS)
  @ValidateNested({ each: true })
  @Type(() => CreatePlayLearnQuestionDto)
  questions: CreatePlayLearnQuestionDto[];
}

export class UpdatePlayLearnQuestionStatusDto {
  @IsEnum(PlayLearnQuestionStatus)
  status: PlayLearnQuestionStatus;
}

export class PlayLearnQuestionListQueryDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsIn(PLAY_LEARN_QUESTION_TYPE_IDS)
  type?: string;

  @IsOptional()
  @IsEnum(PlayLearnQuestionStatus)
  status?: PlayLearnQuestionStatus;

  @IsOptional()
  @IsEnum(PlayLearnMediaStatus)
  media?: PlayLearnMediaStatus;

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

export class PlayLearnMilestoneQuestionListQueryDto extends PlayLearnQuestionListQueryDto {
  @IsOptional()
  @IsEnum(PlayLearnSkill)
  skill?: PlayLearnSkill;
}

export class SetPlayLearnPassMarkDto {
  @IsInt()
  @Min(1)
  passMark: number;
}
