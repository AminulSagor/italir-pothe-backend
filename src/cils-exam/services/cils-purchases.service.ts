import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { ExamPurchasesService } from '../../exam-credits/services/exam-purchases.service';
import { StorePackageType } from '../../package-store/types/package-store.type';
import { CilsExam } from '../entities/cils-exam.entity';

/** The only level of the CILS exam. */
const CILS_LEVEL = 'A2';

@Injectable()
export class CilsPurchasesService extends ExamPurchasesService {
  constructor(
    dataSource: DataSource,
    @InjectRepository(CilsExam)
    private readonly examRepository: Repository<CilsExam>,
  ) {
    super(StorePackageType.CILS_CREDIT, dataSource);
  }

  protected async countStudents(): Promise<number> {
    const row = await this.examRepository
      .createQueryBuilder('exam')
      .select('COUNT(DISTINCT exam.userId)', 'students')
      .where('exam.startedAt IS NOT NULL')
      .getRawOne<{ students: string }>();
    return Number(row?.students ?? 0);
  }

  protected getLevels(userIds: string[]) {
    return Promise.resolve(
      new Map<string, string | null>(userIds.map((id) => [id, CILS_LEVEL])),
    );
  }
}
