import { Check, Entity, Index, Unique } from 'typeorm';

import { ExamCreditGrant } from '../../exam-credits/entities/exam-credit-grant.base';

@Entity('cils_credit_grants')
@Unique('UQ_cils_credit_grants_order', ['orderId'])
@Index('IDX_cils_credit_grants_user', ['userId'])
@Check('CHK_cils_credit_grants_remaining', `"remainingCredits" >= 0`)
export class CilsCreditGrant extends ExamCreditGrant {}
