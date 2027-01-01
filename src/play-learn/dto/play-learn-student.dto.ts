import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';

import type { PlayLearnAnswerValue } from '../types/play-learn.type';

/** The day on the student's phone. It decides the streak day. */
export class PlayLearnActivityDateDto {
  @IsOptional()
  @IsDateString()
  clientActivityDate?: string;
}

/** A spoken answer comes as a recording beside it, without the text. */
export class SubmitPlayLearnOpenAnswerDto {
  @IsUUID()
  questionId: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  text?: string;
}

/** Which parts are needed depends on the question type. */
export class SubmitPlayLearnAnswerDto implements PlayLearnAnswerValue {
  @IsUUID()
  questionId: string;

  /** -1 when the time ran out before an answer. */
  @IsOptional()
  @IsInt()
  @Min(-1)
  index?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsInt({ each: true })
  @Min(-1, { each: true })
  indexes?: number[];

  @IsOptional()
  @IsString()
  @MaxLength(3000)
  text?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(300)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  texts?: string[];
}
