import { Entity, Unique } from 'typeorm';

import { ExamCreditPack } from '../../exam-credits/entities/exam-credit-pack.base';

@Entity('cefr_credit_packs')
@Unique('UQ_cefr_credit_packs_package', ['packageId'])
export class CefrCreditPack extends ExamCreditPack {}
