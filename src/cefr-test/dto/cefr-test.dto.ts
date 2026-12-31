import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class CefrSpeakingTurnDto {
  @IsIn(['examiner', 'student'])
  speaker: 'examiner' | 'student';

  @IsString()
  @MaxLength(4000)
  text: string;
}

export class SubmitCefrSpeakingDto {
  @IsArray()
  @ArrayMaxSize(120)
  @ValidateNested({ each: true })
  @Type(() => CefrSpeakingTurnDto)
  turns: CefrSpeakingTurnDto[];
}

export class SubmitCefrAnswerDto {
  @IsInt()
  @Min(1)
  @Max(30)
  position: number;

  /** Chosen texts, in blank, row, tile or left-column order. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(160, { each: true })
  values?: string[];

  /** Written answers only (Q25 and Q30). */
  @IsOptional()
  @IsString()
  @MaxLength(400)
  text?: string;
}
