export enum ProEntitlementState {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
  UNKNOWN = 'unknown',
}

export enum ProEntitlementSource {
  COURSE_PURCHASE = 'course_purchase',
  ADMIN_GRANT = 'admin_grant',
  AD_FREE_SUBSCRIPTION = 'ad_free_subscription',
}

export interface ProEntitlementDecision {
  enabled: boolean;
  state: ProEntitlementState;
  isPro: boolean;
  sources: ProEntitlementSource[];
  validUntil: Date | null;
  evaluatedAt: Date;
}
