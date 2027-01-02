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
import { CilsPricingService } from '../services/cils-pricing.service';
import { CilsPurchasesService } from '../services/cils-purchases.service';

/** Refunds use the existing package-store order refund endpoint. */
@Controller('admin/cils')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminCilsCreditsController {
  constructor(
    private readonly pricingService: CilsPricingService,
    private readonly purchasesService: CilsPurchasesService,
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
