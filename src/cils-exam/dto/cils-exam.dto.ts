import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsObject,
  IsOptional,
  ValidateNested,
} from 'class-validator';

import type { CilsPart } from '../types/cils-exam.type';
import { CILS_PARTS } from '../types/cils-exam.type';

export class StartCilsTalkDto {
  /** Position of the picked situation or topic. */
  @IsIn([0, 1])
  choice: number;
}

export class SaveCilsAnswerDto {
  @IsIn(CILS_PARTS)
  part: CilsPart;

  /** Checked field by field against the questions of the part. */
  @IsObject()
  response: Record<string, unknown>;
}

export class SubmitCilsModuleDto {
  /** The newest answers, in case an earlier save did not arrive. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(CILS_PARTS.length)
  @ArrayUnique((answer: SaveCilsAnswerDto) => answer.part)
  @ValidateNested({ each: true })
  @Type(() => SaveCilsAnswerDto)
  answers?: SaveCilsAnswerDto[];
}
