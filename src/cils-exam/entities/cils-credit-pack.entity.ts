import { Entity, Unique } from 'typeorm';

import { ExamCreditPack } from '../../exam-credits/entities/exam-credit-pack.base';

@Entity('cils_credit_packs')
@Unique('UQ_cils_credit_packs_package', ['packageId'])
export class CilsCreditPack extends ExamCreditPack {}
