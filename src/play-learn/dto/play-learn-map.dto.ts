import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

import { PlayLearnVisibility } from '../types/play-learn.type';

const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** Create and update send the whole form. */
export class SavePlayLearnRegionDto {
  @Trim()
  @IsString()
  @Length(3, 120)
  title: string;

  @Trim()
  @IsString()
  @Length(2, 60)
  category: string;

  @Trim()
  @IsString()
  @Length(1, 80)
  iconName: string;

  @IsInt()
  @Min(2)
  @Max(3)
  capacity: number;

  @IsEnum(PlayLearnVisibility)
  status: PlayLearnVisibility;
}

export class SavePlayLearnMilestoneDto {
  @Trim()
  @IsString()
  @Length(3, 120)
  title: string;

  @Trim()
  @IsString()
  @Length(20, 500)
  description: string;

  @Trim()
  @IsString()
  @Length(1, 80)
  iconName: string;

  /** Left out: a new milestone is live, an existing one keeps its status. */
  @IsOptional()
  @IsEnum(PlayLearnVisibility)
  status?: PlayLearnVisibility;
}
