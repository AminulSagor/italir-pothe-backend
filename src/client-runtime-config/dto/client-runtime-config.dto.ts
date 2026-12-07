import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsISO8601,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Min,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ClientRuntimeConfigQueryDto {
  @IsIn(['ios'])
  platform: 'ios';

  @IsString()
  @Matches(/^\d{1,10}$/)
  build: string;
}

export class IosBlackScreenDiagnosticEventDto {
  @IsInt()
  @Min(1)
  sequence: number;

  @IsISO8601()
  occurredAt: string;

  @IsString()
  @MaxLength(40)
  source: string;

  @IsString()
  @MaxLength(80)
  event: string;

  @IsString()
  @MaxLength(24)
  status: string;

  @IsOptional()
  @IsObject()
  attributes?: Record<string, unknown>;
}

export class IosBlackScreenDiagnosticBatchDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{16,80}$/)
  sessionId: string;

  @IsString()
  @Matches(/^\d{1,10}$/)
  build: string;

  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => IosBlackScreenDiagnosticEventDto)
  events: IosBlackScreenDiagnosticEventDto[];
}
