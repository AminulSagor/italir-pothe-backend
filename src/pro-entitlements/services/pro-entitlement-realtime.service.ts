import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef } from '@nestjs/core';

import { ChatGateway } from 'src/chat/chat.gateway';

@Injectable()
export class ProEntitlementRealtimeService {
  private readonly logger = new Logger(ProEntitlementRealtimeService.name);

  constructor(
    private readonly moduleRef: ModuleRef,
    private readonly config: ConfigService,
  ) {}

  isEnabled(): boolean {
    return (
      this.config.get<string>('CENTRALIZED_PRO_ENTITLEMENT_ENABLED') === 'true'
    );
  }

  notifyUser(userId: string, reason: string): void {
    if (!this.isEnabled()) return;

    try {
      const chatGateway = this.moduleRef.get(ChatGateway, { strict: false });
      chatGateway.sendToUser(userId, 'pro_entitlement_changed', {
        reason,
        occurredAt: new Date().toISOString(),
      });
    } catch (error) {
      // Realtime delivery is an optimization. App resume and bounded polling
      // remain the fallback and entitlement writes must never fail because a
      // user has no active socket.
      this.logger.debug(
        `Could not emit Pro entitlement change: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
