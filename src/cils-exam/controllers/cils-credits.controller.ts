import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';

import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../../common/interfaces/authenticated-request.interface';
import {
  ExamPacksQueryDto,
  RequestExamRefundDto,
} from '../../exam-credits/dto/exam-credits.dto';
import { CilsAccessService } from '../services/cils-access.service';
import { CilsPricingService } from '../services/cils-pricing.service';
import { CilsPurchasesService } from '../services/cils-purchases.service';

/** Buying itself uses the existing package-store order endpoints. */
@Controller('cils/credits')
@UseGuards(JwtAuthGuard)
export class CilsCreditsController {
  constructor(
    private readonly accessService: CilsAccessService,
    private readonly pricingService: CilsPricingService,
    private readonly purchasesService: CilsPurchasesService,
  ) {}

  @Get()
  async getAccess(@Req() request: AuthenticatedRequest) {
    return this.accessService.getAccess(this.requireUserId(request));
  }

  @Get('packs')
  async getPacks(@Query() query: ExamPacksQueryDto) {
    return this.pricingService.getPacks(query.provider);
  }

  @Get('purchases')
  async getPurchases(@Req() request: AuthenticatedRequest) {
    return this.purchasesService.getUserPurchases(this.requireUserId(request));
  }

  @Post('purchases/:orderId/refund-request')
  async requestRefund(
    @Req() request: AuthenticatedRequest,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: RequestExamRefundDto,
  ) {
    return this.purchasesService.requestRefund(
      this.requireUserId(request),
      orderId,
      dto.reason,
    );
  }

  private requireUserId(request: AuthenticatedRequest): string {
    const userId = request.user?.id ?? request.user?.sub;
    if (!userId) {
      throw new UnauthorizedException('Authenticated user is required');
    }
    return userId;
  }
}
