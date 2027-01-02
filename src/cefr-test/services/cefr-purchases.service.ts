import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';

import { ExamPurchasesService } from '../../exam-credits/services/exam-purchases.service';
import { StorePackageType } from '../../package-store/types/package-store.type';
import { CefrUserState } from '../entities/cefr-user-state.entity';

@Injectable()
export class CefrPurchasesService extends ExamPurchasesService {
  constructor(
    dataSource: DataSource,
    @InjectRepository(CefrUserState)
    private readonly stateRepository: Repository<CefrUserState>,
  ) {
    super(StorePackageType.CEFR_CREDIT, dataSource);
  }

  protected countStudents(): Promise<number> {
    return this.stateRepository.count();
  }

  protected async getLevels(userIds: string[]) {
    const states = await this.stateRepository.findBy({ userId: In(userIds) });
    return new Map(states.map((state) => [state.userId, state.finalLevel]));
  }
}
