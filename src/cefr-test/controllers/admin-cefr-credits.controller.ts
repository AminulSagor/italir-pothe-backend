import {
  Body,
  Controller,
  Get,
  Put,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';

import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import { UserRole } from '../../users/entities/user.entity';
import {
  ExamPurchasesQueryDto,
  UpdateExamPricingDto,
} from '../../exam-credits/dto/exam-credits.dto';
import { CefrPricingService } from '../services/cefr-pricing.service';
import { CefrPurchasesService } from '../services/cefr-purchases.service';

/** Refunds use the existing package-store order refund endpoint. */
@Controller('admin/cefr')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminCefrCreditsController {
  constructor(
    private readonly pricingService: CefrPricingService,
    private readonly purchasesService: CefrPurchasesService,
  ) {}

  @Get('pricing')
  async getPricing() {
    return this.pricingService.getPricing();
  }

  @Put('pricing')
  async updatePricing(
    @Req() request: AuthenticatedRequest,
    @Body() dto: UpdateExamPricingDto,
  ) {
    const adminId = request.user?.id ?? request.user?.sub;
    if (!adminId) {
      throw new UnauthorizedException('Authenticated admin is required');
    }
    return this.pricingService.updatePricing(adminId, dto);
  }

  @Get('purchases')
  async getPurchases(@Query() query: ExamPurchasesQueryDto) {
    return this.purchasesService.getAdminPurchases(query);
  }
}
