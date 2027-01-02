import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import { ExamPricingService } from '../../exam-credits/services/exam-pricing.service';
import { PackageStoreService } from '../../package-store/services/package-store.service';
import { StorePackageType } from '../../package-store/types/package-store.type';
import { CefrAccessService } from './cefr-access.service';

@Injectable()
export class CefrPricingService extends ExamPricingService {
  constructor(
    dataSource: DataSource,
    packageStoreService: PackageStoreService,
    private readonly accessService: CefrAccessService,
  ) {
    super(StorePackageType.CEFR_CREDIT, dataSource, packageStoreService);
  }

  protected getSettings(manager?: EntityManager) {
    return this.accessService.getSettings(manager);
  }
}
