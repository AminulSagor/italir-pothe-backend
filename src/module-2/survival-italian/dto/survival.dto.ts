import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

export class SurvivalSentenceQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class CompleteSurvivalSituationDto {
  @IsOptional()
  @IsDateString()
  clientActivityDate?: string;
}

export class CompleteSurvivalItemDto {
  @IsOptional()
  @IsUUID()
  situationId?: string;

  @IsOptional()
  @IsDateString()
  clientActivityDate?: string;
}
