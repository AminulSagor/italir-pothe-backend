import type { StorePackageType } from '../../package-store/types/package-store.type';

/** Store packages that hold credits for one exam. */
export type ExamCreditPackageType =
  | StorePackageType.CEFR_CREDIT
  | StorePackageType.CILS_CREDIT;

/** The price rules in the settings of an exam. */
export interface ExamCreditSettings {
  id: string;
  freeTestsEnabled: boolean;
  freeTestLimit: number;
  creditSalesEnabled: boolean;
  baseCreditPriceEur: string;
  maxDiscountPercentage: number;
  minCreditsPerPack: number;
  maxCreditsPerPack: number;
  updatedByAdminId: string | null;
}
