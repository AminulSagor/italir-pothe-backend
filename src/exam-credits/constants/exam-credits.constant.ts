import { CefrCreditGrant } from '../../cefr-test/entities/cefr-credit-grant.entity';
import { CefrCreditPack } from '../../cefr-test/entities/cefr-credit-pack.entity';
import { CefrSettings } from '../../cefr-test/entities/cefr-settings.entity';
import { CilsCreditGrant } from '../../cils-exam/entities/cils-credit-grant.entity';
import { CilsCreditPack } from '../../cils-exam/entities/cils-credit-pack.entity';
import { CilsSettings } from '../../cils-exam/entities/cils-settings.entity';
import { StorePackageType } from '../../package-store/types/package-store.type';
import type { ExamCreditGrant } from '../entities/exam-credit-grant.base';
import type { ExamCreditPack } from '../entities/exam-credit-pack.base';
import type {
  ExamCreditPackageType,
  ExamCreditSettings,
} from '../types/exam-credits.type';

interface ExamCreditDetails {
  program: 'cefr' | 'cils';
  label: string;
  /** Name of one credit in the store and on the invoice. */
  creditName: string;
  /** Column of the store package and the order with the number of credits. */
  countColumn: 'cefrCreditCount' | 'cilsCreditCount';
  /** Used in the order timeline after a partial refund. */
  reversedCountKey: string;
  grant: new () => ExamCreditGrant;
  pack: new () => ExamCreditPack;
  settings: new () => ExamCreditSettings;
}

/** The credits of every exam are kept apart. One never pays for the other. */
export const EXAM_CREDITS: Record<ExamCreditPackageType, ExamCreditDetails> = {
  [StorePackageType.CEFR_CREDIT]: {
    program: 'cefr',
    label: 'CEFR',
    creditName: 'CEFR Test Credit',
    countColumn: 'cefrCreditCount',
    reversedCountKey: 'reversedCefrCredits',
    grant: CefrCreditGrant,
    pack: CefrCreditPack,
    settings: CefrSettings,
  },
  [StorePackageType.CILS_CREDIT]: {
    program: 'cils',
    label: 'CILS',
    creditName: 'CILS Exam Credit',
    countColumn: 'cilsCreditCount',
    reversedCountKey: 'reversedCilsCredits',
    grant: CilsCreditGrant,
    pack: CilsCreditPack,
    settings: CilsSettings,
  },
};

export const EXAM_CREDIT_TYPES = Object.keys(
  EXAM_CREDITS,
) as ExamCreditPackageType[];

export const isExamCreditType = (
  packageType: StorePackageType,
): packageType is ExamCreditPackageType => packageType in EXAM_CREDITS;
