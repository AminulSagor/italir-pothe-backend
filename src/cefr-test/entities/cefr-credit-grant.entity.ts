import { Check, Entity, Index, Unique } from 'typeorm';

import { ExamCreditGrant } from '../../exam-credits/entities/exam-credit-grant.base';

@Entity('cefr_credit_grants')
@Unique('UQ_cefr_credit_grants_order', ['orderId'])
@Index('IDX_cefr_credit_grants_user', ['userId'])
@Check('CHK_cefr_credit_grants_remaining', `"remainingCredits" >= 0`)
export class CefrCreditGrant extends ExamCreditGrant {}
