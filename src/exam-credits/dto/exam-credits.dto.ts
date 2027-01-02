import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { StorePaymentProvider } from '../../package-store/types/package-store.type';

const PRODUCT_ID = /^[A-Za-z0-9._-]*$/;
const PRODUCT_ID_MESSAGE =
  'Store product IDs may contain only letters, numbers, dots, underscores and hyphens.';

export class ExamFreeTrialDto {
  @IsBoolean()
  active: boolean;

  @IsInt()
  @Min(0)
  @Max(1000)
  creditLimit: number;
}

/** Empty IDs are allowed: the pack is then hidden in that store. */
class ExamStoreProductsDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  @Matches(PRODUCT_ID, { message: PRODUCT_ID_MESSAGE })
  googleProductId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  @Matches(PRODUCT_ID, { message: PRODUCT_ID_MESSAGE })
  appleProductId?: string | null;
}

export class ExamCreditTierDto extends ExamStoreProductsDto {
  /** Missing for a new tier. */
  @IsOptional()
  @IsUUID()
  id?: string;

  @IsInt()
  @Min(2)
  @Max(10000)
  minCredits: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99)
  discount: number;

  @IsBoolean()
  enabled: boolean;
}

export class UpdateExamPricingDto extends ExamStoreProductsDto {
  @IsBoolean()
  active: boolean;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(10000)
  basePrice: number;

  @IsInt()
  @Min(0)
  @Max(99)
  maxDiscountCap: number;

  @IsInt()
  @Min(1)
  @Max(10000)
  minCreditsPerPack: number;

  @IsInt()
  @Min(1)
  @Max(10000)
  maxOrderCap: number;

  @ValidateNested()
  @Type(() => ExamFreeTrialDto)
  freeTrial: ExamFreeTrialDto;

  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ExamCreditTierDto)
  tiers: ExamCreditTierDto[];
}

export class ExamPacksQueryDto {
  @IsEnum(StorePaymentProvider)
  provider: StorePaymentProvider;
}

export class ExamPurchasesQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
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

export class RequestExamRefundDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
