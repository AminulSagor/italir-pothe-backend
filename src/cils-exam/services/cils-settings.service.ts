import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';

import { UpdateCilsSettingsDto } from '../dto/cils-settings.dto';
import { CilsSettings } from '../entities/cils-settings.entity';

const DEFAULT_SETTING_KEY = 'default';

@Injectable()
export class CilsSettingsService {
  constructor(
    @InjectRepository(CilsSettings)
    private readonly settingsRepository: Repository<CilsSettings>,
  ) {}

  async getSettings(manager?: EntityManager): Promise<CilsSettings> {
    const repository = manager
      ? manager.getRepository(CilsSettings)
      : this.settingsRepository;
    const where = { settingKey: DEFAULT_SETTING_KEY };
    const settings = await repository.findOne({ where });
    if (settings) return settings;

    await repository
      .createQueryBuilder()
      .insert()
      // A copy, because the insert adds the new id to this object.
      .values({ ...where })
      .orIgnore()
      .execute();
    return repository.findOneOrFail({ where });
  }

  async getForAdmin() {
    const { resultDelayMinutes } = await this.getSettings();
    return { resultDelayMinutes };
  }

  /** Exams that are already finished keep their result time. */
  async update(adminId: string | null, dto: UpdateCilsSettingsDto) {
    const settings = await this.getSettings();
    await this.settingsRepository.update(settings.id, {
      resultDelayMinutes: dto.resultDelayMinutes,
      updatedByAdminId: adminId,
    });
    return this.getForAdmin();
  }
}
