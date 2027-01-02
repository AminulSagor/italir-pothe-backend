import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import type { CilsPart } from '../types/cils-exam.type';
import {
  CILS_PARTS,
  CILS_SKILL_ORDER,
  CilsSkill,
} from '../types/cils-exam.type';
import { MAX_PART_SCORE } from '../utils/cils-score.util';

/** 0, 0.5, 1 ... 6, the same steps the AI uses. */
const MARKS = Array.from({ length: MAX_PART_SCORE * 2 + 1 }, (_, i) => i / 2);

const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export enum CilsSubmissionStatus {
  PASSED = 'passed',
  FAILED = 'failed',
  /** The AI has not finished marking. */
  PENDING = 'pending',
}

export class CilsSubmissionsQueryDto {
  @IsOptional()
  @IsEnum(CilsSubmissionStatus)
  status?: CilsSubmissionStatus;

  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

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
  limit = 20;
}

export class CilsAdminMarkDto {
  @IsEnum(CilsSkill)
  skill: CilsSkill;

  @IsIn(CILS_PARTS)
  part: CilsPart;

  @IsIn(MARKS, { message: 'A mark goes from 0 to 6 in steps of 0.5.' })
  score: number;
}

export class SaveCilsMarksDto {
  /** Parts that are not in the list keep the mark of the AI. */
  @IsArray()
  @ArrayMaxSize(CILS_SKILL_ORDER.length * CILS_PARTS.length)
  @ValidateNested({ each: true })
  @Type(() => CilsAdminMarkDto)
  marks: CilsAdminMarkDto[];

  @Trim()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
