import { CommerceCurrency } from 'src/module-2/course-commerce/types/course-commerce.type';

export enum StorePackageType {
  AI_BUNDLE = 'ai_bundle',
  STREAK_FREEZE = 'streak_freeze',
  CV_CREDIT = 'cv_credit',
  AD_FREE = 'ad_free',
  CEFR_CREDIT = 'cefr_credit',
  CILS_CREDIT = 'cils_credit',
}

export enum CvGenerationChargeSource {
  NONE = 'none',
  FREE_ALLOWANCE = 'free_allowance',
  PAID_CREDIT = 'paid_credit',
}

export enum StorePackageStatus {
  PUBLISHED = 'published',
  ARCHIVED = 'archived',
}

export enum StoreMarketingBadge {
  NONE = 'none',
  LIMITED_TIME = 'limited_time',
  MOST_POPULAR = 'most_popular',
  BEST_VALUE = 'best_value',
}

export enum StoreBillingModel {
  ONE_TIME = 'one_time',
  MONTHLY = 'monthly',
  YEARLY = 'yearly',
}

export enum StreakProtectionMode {
  FINITE = 'finite',
  MONTHLY_UNLIMITED = 'monthly_unlimited',
}

export enum StorePaymentProvider {
  GOOGLE_PLAY = 'google_play',
  APP_STORE = 'app_store',
}

export enum StoreProviderProductType {
  CONSUMABLE = 'consumable',
  NON_CONSUMABLE = 'non_consumable',
  SUBSCRIPTION = 'subscription',
}

export enum StoreProviderEnvironment {
  DEVELOPMENT = 'development',
  SANDBOX = 'sandbox',
  PRODUCTION = 'production',
}

export enum StoreProviderVerificationStatus {
  PENDING = 'pending',
  VERIFIED = 'verified',
  FAILED = 'failed',
}

export enum StoreOrderStatus {
  PENDING = 'pending',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
  EXPIRED = 'expired',
  REFUNDED = 'refunded',
}

export enum StoreTimelineEventType {
  ORDER_PLACED = 'order_placed',
  ORDER_CANCELLED = 'order_cancelled',
  ORDER_EXPIRED = 'order_expired',
  PAYMENT_PROCESSED = 'payment_processed',
  PAYMENT_FAILED = 'payment_failed',
  ENTITLEMENT_GRANTED = 'entitlement_granted',
  REFUND_PROCESSED = 'refund_processed',
}

export enum StoreSortOrder {
  ASC = 'ASC',
  DESC = 'DESC',
}

export enum StorePublicPackageSortBy {
  SORT_ORDER = 'sortOrder',
  PRICE = 'priceEur',
  NAME = 'name',
  CREATED_AT = 'createdAt',
}

export enum PurchaseHistoryCategory {
  ALL = 'all',
  COURSE = 'course',
  AI_REFILL = 'ai_refill',
  STREAK_FREEZE = 'streak_freeze',
  CV_CREDIT = 'cv_credit',
  AD_FREE = 'ad_free',
  CEFR_CREDIT = 'cefr_credit',
  CILS_CREDIT = 'cils_credit',
}

export enum PurchaseHistorySortBy {
  PURCHASED_AT = 'purchasedAt',
  AMOUNT = 'amount',
  NAME = 'name',
}

export enum CheckoutPaymentMethod {
  GOOGLE_PLAY = 'google_play',
  APP_STORE = 'app_store',
}

export interface StoreTimelineItem {
  eventType: StoreTimelineEventType;
  title: string;
  description: string | null;
  occurredAt: string;
  metadata?: Record<string, unknown>;
}

export interface StoreQuote {
  basePriceEur: string;
  couponCode: string | null;
  discountPercentage: number;
  discountAmountEur: string;
  totalAmountEur: string;

  selectedCurrency: CommerceCurrency;
  forexRate: string | null;

  originalAmount: string;
  discountAmount: string;
  totalAmount: string;
}

export interface StoreProviderProductResponse {
  id: string;
  provider: StorePaymentProvider;
  productId: string;
  productType: StoreProviderProductType;
  basePlanId: string | null;
  offerId: string | null;
  appleCouponOfferId?: string | null;
  isActive: boolean;
}

export interface StorePackageResponse {
  id: string;
  type: StorePackageType;
  name: string;
  description: string | null;
  priceEur: string;
  billingModel: StoreBillingModel;
  marketingBadge: StoreMarketingBadge | null;

  aiVoiceMinutes: number;
  aiTextTokens: number;

  cvCredits: number;

  streakFreezeCount: number;
  streakProtectionMode: StreakProtectionMode | null;
  protectionDurationDays: number | null;

  couponEnabled: boolean;
  appleCouponEnabled?: boolean;
  appleCouponOfferId?: string;
  couponCode: string | null;

  sortOrder: number;

  /**
   * Public catalog responses return the active mapping selected by
   * the requested provider. Admin responses also return providerProducts.
   */
  storeProduct: StoreProviderProductResponse | null;
  providerProducts?: StoreProviderProductResponse[];
}
