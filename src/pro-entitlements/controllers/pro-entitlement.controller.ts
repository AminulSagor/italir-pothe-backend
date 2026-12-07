import {
  Controller,
  Get,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';

import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from 'src/common/interfaces/authenticated-request.interface';
import { ProEntitlementService } from '../services/pro-entitlement.service';

@Controller('pro-entitlements')
export class ProEntitlementController {
  constructor(private readonly entitlements: ProEntitlementService) {}

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@Req() request: AuthenticatedRequest) {
    const userId = request.user?.id ?? request.user?.sub;
    if (!userId) throw new UnauthorizedException('Authenticated user not found.');
    const capable =
      request.headers['x-pro-entitlement-capability'] === 'v1';
    const decision = this.entitlements.isDecisionEnabledForUser(userId, capable)
      ? await this.entitlements.resolve(userId)
      : this.entitlements.unknownDecision(false);
    return {
      ...decision,
      validUntil: decision.validUntil?.toISOString() ?? null,
      evaluatedAt: decision.evaluatedAt.toISOString(),
    };
  }
}
