import { Module } from '@nestjs/common';

import { ProEntitlementController } from './controllers/pro-entitlement.controller';
import { ProEntitlementRealtimeService } from './services/pro-entitlement-realtime.service';
import { ProEntitlementService } from './services/pro-entitlement.service';

@Module({
  controllers: [ProEntitlementController],
  providers: [ProEntitlementService, ProEntitlementRealtimeService],
  exports: [ProEntitlementService, ProEntitlementRealtimeService],
})
export class ProEntitlementsModule {}
