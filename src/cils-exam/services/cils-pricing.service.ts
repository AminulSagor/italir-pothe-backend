import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import { ExamPricingService } from '../../exam-credits/services/exam-pricing.service';
import { PackageStoreService } from '../../package-store/services/package-store.service';
import { StorePackageType } from '../../package-store/types/package-store.type';
import { CilsSettingsService } from './cils-settings.service';

@Injectable()
export class CilsPricingService extends ExamPricingService {
  constructor(
    dataSource: DataSource,
    packageStoreService: PackageStoreService,
    private readonly settingsService: CilsSettingsService,
  ) {
    super(StorePackageType.CILS_CREDIT, dataSource, packageStoreService);
  }

  protected getSettings(manager?: EntityManager) {
    return this.settingsService.getSettings(manager);
  }
}
