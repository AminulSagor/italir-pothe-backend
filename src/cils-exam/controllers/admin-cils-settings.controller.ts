import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';

import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import { UserRole } from '../../users/entities/user.entity';
import { UpdateCilsSettingsDto } from '../dto/cils-settings.dto';
import { CilsSettingsService } from '../services/cils-settings.service';

@Controller('admin/cils/settings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminCilsSettingsController {
  constructor(private readonly settingsService: CilsSettingsService) {}

  @Get()
  async getSettings() {
    return this.settingsService.getForAdmin();
  }

  @Put()
  async updateSettings(
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateCilsSettingsDto,
  ) {
    return this.settingsService.update(
      request.user?.id ?? request.user?.sub ?? null,
      dto,
    );
  }
}
