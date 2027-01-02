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

import type { CilsPart } from '../types/cils-exam.type';
import { CILS_PARTS, CilsSetStatus, CilsSkill } from '../types/cils-exam.type';

const MAX_BULK_SETS = 200;

const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** A row of a CSV file. Its mistakes are reported, not refused. */
export class CilsBulkSetDto {
  @IsIn(CILS_PARTS)
  part: CilsPart;

  @Trim()
  @IsString()
  title: string;

  /** Checked field by field against the part. */
  @IsObject()
  content: Record<string, unknown>;
}

export class CilsBulkSetsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BULK_SETS)
  @ValidateNested({ each: true })
  @Type(() => CilsBulkSetDto)
  sets: CilsBulkSetDto[];
}

export class UpdateCilsSetDto {
  /** May be empty only in a draft. */
  @Trim()
  @IsString()
  title: string;

  @IsObject()
  content: Record<string, unknown>;

  @IsEnum(CilsSetStatus)
  status: CilsSetStatus;
}

/** The module and the part of a set never change after it is created. */
export class CreateCilsSetDto extends UpdateCilsSetDto {
  @IsEnum(CilsSkill)
  skill: CilsSkill;

  @IsIn(CILS_PARTS)
  part: CilsPart;
}

export class CilsSetListQueryDto {
  @IsOptional()
  @IsEnum(CilsSkill)
  skill?: CilsSkill;

  @Type(() => Number)
  @IsOptional()
  @IsIn(CILS_PARTS)
  part?: CilsPart;

  @IsOptional()
  @IsEnum(CilsSetStatus)
  status?: CilsSetStatus;

  @IsOptional()
  @Trim()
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
  limit = 10;
}
