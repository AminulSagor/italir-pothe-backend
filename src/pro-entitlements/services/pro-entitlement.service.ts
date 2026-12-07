import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { DataSource } from 'typeorm';

import {
  StoreOrderStatus,
  StorePackageType,
  StoreProviderVerificationStatus,
} from 'src/package-store/types/package-store.type';
import { StoreSubscriptionEntitlementStatus } from 'src/billing/types/google-play-subscription.type';
import {
  AdminCourseAccessGrantStatus,
} from 'src/module-2/course-commerce/entities/admin-course-access-grant.entity';
import {
  CourseAccessType,
  CoursePurchaseStatus,
} from 'src/module-2/course-commerce/types/course-commerce.type';
import {
  ProEntitlementDecision,
  ProEntitlementSource,
  ProEntitlementState,
} from '../types/pro-entitlement.type';

type EntitlementRow = {
  source: ProEntitlementSource;
  validUntil: Date | string | null;
};

@Injectable()
export class ProEntitlementService {
  private readonly logger = new Logger(ProEntitlementService.name);
  private shadowComparisons = 0;
  private shadowMismatches = 0;

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {}

  isEnabled(): boolean {
    return (
      this.config.get<string>('CENTRALIZED_PRO_ENTITLEMENT_ENABLED') === 'true'
    );
  }

  isShadowEnabled(): boolean {
    return (
      this.config.get<string>('CENTRALIZED_PRO_ENTITLEMENT_SHADOW_ENABLED') ===
      'true'
    );
  }

  isLegacyClientDecisionEnabled(): boolean {
    return (
      this.isEnabled() &&
      this.config.get<string>(
        'CENTRALIZED_PRO_ENTITLEMENT_LEGACY_CLIENTS_ENABLED',
      ) === 'true'
    );
  }

  isDecisionEnabledForUser(userId: string, clientCapable: boolean): boolean {
    if (!clientCapable || !this.isEnabled()) return false;

    const allowlist = new Set(
      (this.config.get<string>('CENTRALIZED_PRO_ENTITLEMENT_USER_ALLOWLIST') ?? '')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean),
    );
    if (allowlist.has(userId)) return true;

    const configured = Number(
      this.config.get<string>('CENTRALIZED_PRO_ENTITLEMENT_ROLLOUT_PERCENT') ??
        '0',
    );
    const percentage = Number.isFinite(configured)
      ? Math.min(100, Math.max(0, configured))
      : 0;
    if (percentage <= 0) return false;
    if (percentage >= 100) return true;

    const bucket = Number.parseInt(
      createHash('sha256').update(userId).digest('hex').slice(0, 8),
      16,
    ) % 10_000;
    return bucket < percentage * 100;
  }

  unknownDecision(enabled: boolean): ProEntitlementDecision {
    return {
      enabled,
      state: ProEntitlementState.UNKNOWN,
      isPro: false,
      sources: [],
      validUntil: null,
      evaluatedAt: new Date(),
    };
  }

  recordShadowComparison(params: {
    userId: string;
    legacyIsPro: boolean;
    centralized: ProEntitlementDecision;
  }): void {
    if (!this.isShadowEnabled()) return;
    this.shadowComparisons += 1;
    if (params.centralized.state === ProEntitlementState.UNKNOWN) return;

    const centralizedIsPro = params.centralized.state === ProEntitlementState.ACTIVE;
    if (centralizedIsPro === params.legacyIsPro) return;

    this.shadowMismatches += 1;
    const userRef = createHash('sha256')
      .update(params.userId)
      .digest('hex')
      .slice(0, 12);
    this.logger.warn({
      event: 'pro_entitlement_shadow_mismatch',
      userRef,
      legacyState: params.legacyIsPro ? 'active' : 'inactive',
      centralizedState: params.centralized.state,
      centralizedSources: params.centralized.sources,
      comparisons: this.shadowComparisons,
      mismatches: this.shadowMismatches,
    });
  }

  async resolve(userId: string): Promise<ProEntitlementDecision> {
    const evaluatedAt = new Date();
    const rows = await this.dataSource.query<EntitlementRow[]>(
      `
        SELECT 'course_purchase' AS source,
               CASE WHEN snapshot."accessType" = $2 THEN NULL
                    ELSE purchase."entitlementExpiresAt" END AS "validUntil"
          FROM "course_purchase_orders" purchase
          JOIN "course_order_provider_snapshots" snapshot
            ON snapshot."orderId" = purchase.id
          JOIN "course_order_provider_transactions" provider_transaction
            ON provider_transaction."orderId" = purchase.id
         WHERE purchase."userId" = $1
           AND purchase.status = $3
           AND purchase."refundedAt" IS NULL
           AND provider_transaction."verificationStatus" = $9
           AND provider_transaction."verifiedAt" IS NOT NULL
           AND provider_transaction."providerTransactionId" IS NOT NULL
           AND (
             (snapshot."accessType" = $2 AND purchase."entitlementExpiresAt" IS NULL)
             OR
             (snapshot."accessType" = $4 AND purchase."entitlementExpiresAt" > $5)
           )
        UNION ALL
        SELECT 'admin_grant' AS source,
               CASE WHEN admin_grant."accessType" = $2 THEN NULL ELSE admin_grant."expiresAt" END
          FROM "admin_course_access_grants" admin_grant
         WHERE admin_grant."userId" = $1
           AND admin_grant.status = $6
           AND admin_grant."revokedAt" IS NULL
           AND (
             (admin_grant."accessType" = $2 AND admin_grant."expiresAt" IS NULL)
             OR
             (admin_grant."accessType" = $4 AND admin_grant."expiresAt" > $5)
           )
        UNION ALL
        SELECT 'ad_free_subscription' AS source,
               subscription."expiresAt"
          FROM "store_subscriptions" subscription
          JOIN "store_order_package_snapshots" package
            ON package."orderId" = subscription."initialOrderId"
          JOIN "store_orders" store_order
            ON store_order.id = subscription."initialOrderId"
          JOIN "store_order_provider_transactions" store_transaction
            ON store_transaction."orderId" = subscription."initialOrderId"
         WHERE subscription."userId" = $1
           AND store_order.status = $10
           AND store_transaction."verificationStatus" = $11
           AND store_transaction."verifiedAt" IS NOT NULL
           AND store_transaction."providerTransactionId" IS NOT NULL
           AND subscription."entitlementActive" = true
           AND subscription."entitlementStatus" = $8
           AND subscription."revokedAt" IS NULL
           AND subscription."expiresAt" > $5
           AND package."packageType" = $7
      `,
      [
        userId,
        CourseAccessType.LIFETIME,
        CoursePurchaseStatus.PAID,
        CourseAccessType.TIME_LIMITED,
        evaluatedAt,
        AdminCourseAccessGrantStatus.ACTIVE,
        StorePackageType.AD_FREE,
        StoreSubscriptionEntitlementStatus.ACTIVE,
        'verified',
        StoreOrderStatus.COMPLETED,
        StoreProviderVerificationStatus.VERIFIED,
      ],
    );

    const sources = [...new Set(rows.map((row) => row.source))];
    const hasLifetime = rows.some((row) => row.validUntil === null);
    const expirations = rows
      .map((row) => row.validUntil)
      .filter((value): value is Date | string => value !== null)
      .map((value) => new Date(value))
      .filter((value) => !Number.isNaN(value.getTime()));
    const validUntil = hasLifetime || expirations.length === 0
      ? null
      : new Date(Math.max(...expirations.map((value) => value.getTime())));

    return {
      enabled: true,
      state: rows.length > 0
        ? ProEntitlementState.ACTIVE
        : ProEntitlementState.INACTIVE,
      isPro: rows.length > 0,
      sources,
      validUntil,
      evaluatedAt,
    };
  }
}
