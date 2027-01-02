import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomUUID } from 'crypto';
import {
  DataSource,
  EntityManager,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';

import { CoursePurchaseOrder } from 'src/module-2/course-commerce/entities/course-purchase-order.entity';
import { FOREX_RATE_PROVIDER } from 'src/module-2/course-commerce/providers/forex-rate-provider';
import type { ForexRateProvider } from 'src/module-2/course-commerce/providers/forex-rate-provider';
import { CommerceCurrency } from 'src/module-2/course-commerce/types/course-commerce.type';

import {
  AdminStoreOrderQueryDto,
  CreateStoreProviderProductDto,
  UpdateStoreProviderProductDto,
  VerifyStoreAppStorePurchaseDto,
  RestoreStoreAppStoreSubscriptionDto,
  VerifyStoreGooglePlayPurchaseDto,
  CreateStoreOrderDto,
  CreateStorePackageDto,
  PublicStorePackageQueryDto,
  RefundStoreOrderDto,
  ReorderStorePackagesDto,
  StoreOrderHistoryQueryDto,
  StorePackageQueryDto,
  StorePackageQuoteQueryDto,
  UpdateCvEconomyConfigDto,
  UpdateStorePackageDto,
  CancelStoreOrderDto,
} from '../dto/package-store.dto';
import { CvEconomyConfig } from '../entities/cv-economy-config.entity';
import { StoreOrder } from '../entities/store-order.entity';
import { StoreOrderPackageSnapshot } from '../entities/store-order-package-snapshot.entity';
import { StoreOrderPayment } from '../entities/store-order-payment.entity';
import { StoreOrderProviderSnapshot } from '../entities/store-order-provider-snapshot.entity';
import { StoreOrderProviderTransaction } from '../entities/store-order-provider-transaction.entity';
import { StoreOrderPricing } from '../entities/store-order-pricing.entity';
import { StoreOrderReversal } from '../entities/store-order-reversal.entity';
import { StoreOrderTimelineEvent } from '../entities/store-order-timeline-event.entity';
import { StorePackage } from '../entities/store-package.entity';
import { StorePackageCommerce } from '../entities/store-package-commerce.entity';
import { StorePackageEntitlement } from '../entities/store-package-entitlement.entity';
import { StorePackageProviderProduct } from '../entities/store-package-provider-product.entity';
import {
  PurchaseHistoryCategory,
  PurchaseHistorySortBy,
  StoreBillingModel,
  StoreMarketingBadge,
  StoreOrderStatus,
  StorePackageStatus,
  StorePackageType,
  StorePaymentProvider,
  StoreProviderEnvironment,
  StoreProviderProductType,
  StoreProviderVerificationStatus,
  StorePublicPackageSortBy,
  StoreSortOrder,
  StoreTimelineEventType,
  StreakProtectionMode,
  type StorePackageResponse,
  type StoreProviderProductResponse,
  type StoreQuote,
} from '../types/package-store.type';
import { StoreWalletService } from './store-wallet.service';
import {
  EXAM_CREDIT_TYPES,
  EXAM_CREDITS,
  isExamCreditType,
} from 'src/exam-credits/constants/exam-credits.constant';
import type { ExamCreditPackageType } from 'src/exam-credits/types/exam-credits.type';
import { CourseProviderProduct } from 'src/module-2/course-commerce/entities/course-provider-product.entity';
import { CourseOrderProviderTransaction } from 'src/module-2/course-commerce/entities/course-order-provider-transaction.entity';
import { GooglePlayBillingService } from 'src/billing/google-play/google-play-billing.service';
import { ProviderRefundOperation } from 'src/billing/entities/provider-refund-operation.entity';
import { StoreSubscription } from 'src/billing/google-play-subscriptions/entities/store-subscription.entity';

/**
 * How an Ad-Free checkout relates to the user's current Ad-Free subscription.
 * - new: no active Ad-Free subscription.
 * - already_subscribed: the requested plan is the one already active (blocked).
 * - upgrade: monthly -> yearly in the same store. Allowed in-app; the store
 *   replaces the plan immediately and credits unused time.
 * - downgrade: yearly -> monthly. Blocked in-app so the paid year is not cut
 *   short; the user turns off renewal in the store and buys monthly after
 *   the year ends (industry practice: downgrades apply at renewal).
 * - managed_elsewhere: another plan is active in the other store (blocked).
 */
export type AdFreeSubscriptionChangeMode =
  | 'new'
  | 'already_subscribed'
  | 'upgrade'
  | 'downgrade'
  | 'managed_elsewhere';

export interface AdFreeSubscriptionChange {
  mode: AdFreeSubscriptionChangeMode;
  currentPackageId: string | null;
  currentProvider: StorePaymentProvider | null;
  currentProductId: string | null;
  currentBasePlanId: string | null;
  currentExpiresAt: string | null;
  currentAutoRenewEnabled: boolean | null;
}
import {
  BillingOrderDomain,
  BillingPaymentProvider,
  ProviderRefundSource,
  ProviderRefundStatus,
} from 'src/billing/types/provider-refund.type';
import { GooglePlaySubscriptionLifecycleService } from 'src/billing/google-play-subscriptions/services/google-play-subscription-lifecycle.service';
import { AppStoreBillingService } from 'src/billing/app-store/services/app-store-billing.service';
import { Environment, OfferType, Type } from '@apple/app-store-server-library';
import { AppStoreSubscriptionLifecycleService } from 'src/billing/app-store/services/app-store-subscription-lifecycle.service';
import { InfluencerHubService } from 'src/influencer-hub/services/influencer-hub.service';
import {
  AppStoreCouponOfferType,
  InfluencerBillingProvider,
  InfluencerCouponProductDomain,
  InfluencerOrderDomain,
  type InfluencerCheckoutCouponResolution,
} from 'src/influencer-hub/types/influencer-hub.type';
import { Cron } from '@nestjs/schedule';
import { PackageStoreInvoiceService } from './package-store-invoice.service';
import { User } from 'src/users/entities/user.entity';
import {
  SocialAuthProvider,
  UserSocialAccount,
} from 'src/auth/entities/user-social-account.entity';
import { ProEntitlementRealtimeService } from 'src/pro-entitlements/services/pro-entitlement-realtime.service';

interface AppliedPackageCoupon {
  code: string | null;
  percentage: number;
}

interface NormalizedPackageValues {
  priceEur: string;
  billingModel: StoreBillingModel;
  marketingBadge: StoreMarketingBadge;
  couponsEnabled: boolean;
  couponCode: string | null;
  voiceMinutes: number | null;
  textTokens: number | null;
  freezeCount: number | null;
  cvCreditCount: number | null;
  streakProtectionMode: StreakProtectionMode | null;
  protectionDurationDays: number | null;
}

interface PackageNormalizationInput {
  priceEur: string;
  billingModel?: StoreBillingModel;

  voiceMinutes?: number | null;
  textTokens?: number | null;
  freezeCount?: number | null;
  cvCreditCount?: number | null;

  streakProtectionMode?: StreakProtectionMode | null;
  protectionDurationDays?: number | null;

  marketingBadge?: StoreMarketingBadge;

  couponsEnabled?: boolean;
  couponCode?: string | null;
}

interface CourseHistoryRecord {
  id: string;
  orderNumber: string;
  userId: string;
  courseId: string;

  courseTitleSnapshot?: string;
  courseNameSnapshot?: string;

  status: string;

  paymentProvider?: string | null;
  paymentCurrency?: CommerceCurrency;

  paymentAmount?: string;
  payableAmountEur?: string;
  totalAmountEur?: string;

  paidAt?: Date | null;
  createdAt: Date;
}

@Injectable()
export class PackageStoreService {
  constructor(
    @InjectRepository(StorePackage)
    private readonly packageRepository: Repository<StorePackage>,

    @InjectRepository(StorePackageCommerce)
    private readonly packageCommerceRepository: Repository<StorePackageCommerce>,

    @InjectRepository(StorePackageEntitlement)
    private readonly packageEntitlementRepository: Repository<StorePackageEntitlement>,

    @InjectRepository(StorePackageProviderProduct)
    private readonly providerProductRepository: Repository<StorePackageProviderProduct>,

    @InjectRepository(StoreOrder)
    private readonly orderRepository: Repository<StoreOrder>,

    @InjectRepository(StoreOrderPackageSnapshot)
    private readonly orderSnapshotRepository: Repository<StoreOrderPackageSnapshot>,

    @InjectRepository(StoreOrderPricing)
    private readonly orderPricingRepository: Repository<StoreOrderPricing>,

    @InjectRepository(StoreOrderPayment)
    private readonly orderPaymentRepository: Repository<StoreOrderPayment>,

    @InjectRepository(StoreOrderProviderSnapshot)
    private readonly orderProviderSnapshotRepository: Repository<StoreOrderProviderSnapshot>,

    @InjectRepository(StoreOrderProviderTransaction)
    private readonly orderProviderTransactionRepository: Repository<StoreOrderProviderTransaction>,

    @InjectRepository(StoreOrderReversal)
    private readonly orderReversalRepository: Repository<StoreOrderReversal>,

    @InjectRepository(StoreOrderTimelineEvent)
    private readonly timelineRepository: Repository<StoreOrderTimelineEvent>,

    @InjectRepository(CvEconomyConfig)
    private readonly configRepository: Repository<CvEconomyConfig>,

    @InjectRepository(CoursePurchaseOrder)
    private readonly courseOrderRepository: Repository<CoursePurchaseOrder>,

    @InjectRepository(CourseProviderProduct)
    private readonly courseProviderProductRepository: Repository<CourseProviderProduct>,

    @InjectRepository(CourseOrderProviderTransaction)
    private readonly courseProviderTransactionRepository: Repository<CourseOrderProviderTransaction>,

    @InjectRepository(ProviderRefundOperation)
    private readonly refundOperationRepository: Repository<ProviderRefundOperation>,

    private readonly packageStoreInvoiceService: PackageStoreInvoiceService,

    private readonly appStoreBillingService: AppStoreBillingService,

    private readonly appStoreSubscriptionLifecycleService: AppStoreSubscriptionLifecycleService,

    @Inject(FOREX_RATE_PROVIDER)
    private readonly forexRateProvider: ForexRateProvider,

    private readonly googlePlaySubscriptionLifecycleService: GooglePlaySubscriptionLifecycleService,

    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
    private readonly walletService: StoreWalletService,
    private readonly googlePlayBillingService: GooglePlayBillingService,
    private readonly influencerHubService: InfluencerHubService,

    @Optional()
    private readonly proEntitlementRealtime?: ProEntitlementRealtimeService,
  ) {}

  private readonly logger = new Logger(PackageStoreService.name);
  // =========================================================
  // Admin dashboard
  // =========================================================

  @Cron('*/5 * * * *', {
    name: 'package-store-expire-stale-checkouts',
  })
  async expireStaleCheckoutOrders(): Promise<void> {
    const now = new Date();

    const orders = await this.orderRepository
      .createQueryBuilder('storeOrder')
      .where('storeOrder.status = :status', {
        status: StoreOrderStatus.PENDING,
      })
      .andWhere('storeOrder.checkoutExpiresAt IS NOT NULL')
      .andWhere('storeOrder.checkoutExpiresAt <= :now', {
        now,
      })
      .orderBy('storeOrder.checkoutExpiresAt', 'ASC')
      .limit(100)
      .getMany();

    for (const order of orders) {
      try {
        await this.expireSingleCheckoutOrder(order.id);
      } catch (error) {
        this.logger.warn(
          `Failed to expire checkout order ${order.id}: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`,
        );
      }
    }
  }

  private async expireSingleCheckoutOrder(orderId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const order = await this.getOrderGraphWithManager(manager, orderId);

      if (order.status !== StoreOrderStatus.PENDING) {
        return;
      }

      if (
        order.checkoutExpiresAt &&
        order.checkoutExpiresAt.getTime() > Date.now()
      ) {
        return;
      }

      order.status = StoreOrderStatus.EXPIRED;
      order.expiredAt = new Date();

      order.payment.failureCode = 'checkout_expired';
      order.payment.failureMessage =
        'Checkout expired before payment was completed.';

      await manager.getRepository(StoreOrder).save(order);

      await manager.getRepository(StoreOrderPayment).save(order.payment);

      await this.addTimelineEvent(
        manager,
        order.id,
        StoreTimelineEventType.ORDER_EXPIRED,
        'Checkout expired',
        'The checkout order expired before payment was completed.',
        {
          checkoutExpiresAt: order.checkoutExpiresAt?.toISOString() ?? null,
        },
      );
    });
  }

  async getDashboard() {
    const [orders, packages] = await Promise.all([
      this.orderRepository.find({
        relations: ['snapshot', 'pricing', 'payment'],
      }),
      this.packageRepository.find({
        relations: ['commerce', 'entitlement', 'providerProducts'],
      }),
    ]);

    const completedOrders = orders.filter(
      (order) => order.status === StoreOrderStatus.COMPLETED,
    );

    const totalRevenueEur = completedOrders.reduce(
      (sum, order) => sum + Number(order.pricing?.totalAmountEur ?? 0),
      0,
    );

    const now = new Date();

    const currentMonthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );

    const previousMonthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1),
    );

    const currentMonthOrders = completedOrders.filter(
      (order) =>
        order.payment?.paidAt && order.payment.paidAt >= currentMonthStart,
    );

    const previousMonthOrders = completedOrders.filter(
      (order) =>
        order.payment?.paidAt &&
        order.payment.paidAt >= previousMonthStart &&
        order.payment.paidAt < currentMonthStart,
    );

    const currentMonthRevenue = currentMonthOrders.reduce(
      (sum, order) => sum + Number(order.pricing?.totalAmountEur ?? 0),
      0,
    );

    const previousMonthRevenue = previousMonthOrders.reduce(
      (sum, order) => sum + Number(order.pricing?.totalAmountEur ?? 0),
      0,
    );

    const packageSales = new Map<
      string,
      {
        packageId: string;
        packageName: string;
        orders: number;
      }
    >();

    for (const order of completedOrders) {
      const current = packageSales.get(order.packageId);

      if (current) {
        current.orders += 1;
      } else {
        packageSales.set(order.packageId, {
          packageId: order.packageId,
          packageName: order.snapshot?.packageName ?? 'Unknown package',
          orders: 1,
        });
      }
    }

    const topPackage =
      [...packageSales.values()].sort(
        (left, right) => right.orders - left.orders,
      )[0] ?? null;

    return {
      totalRevenueEur: this.formatMoneyFromNumber(totalRevenueEur),

      totalOrders: completedOrders.length,

      topPackage: topPackage
        ? {
            id: topPackage.packageId,
            name: topPackage.packageName,
            orderCount: topPackage.orders,

            salesPercentage:
              completedOrders.length > 0
                ? Number(
                    (
                      (topPackage.orders / completedOrders.length) *
                      100
                    ).toFixed(2),
                  )
                : 0,
          }
        : null,

      changes: {
        revenuePercentage: this.calculatePercentageChange(
          previousMonthRevenue,
          currentMonthRevenue,
        ),

        orderPercentage: this.calculatePercentageChange(
          previousMonthOrders.length,
          currentMonthOrders.length,
        ),
      },

      packageCounts: {
        total: packages.length,

        published: packages.filter(
          (item) => item.status === StorePackageStatus.PUBLISHED,
        ).length,

        archived: packages.filter(
          (item) => item.status === StorePackageStatus.ARCHIVED,
        ).length,
      },
    };
  }

  // =========================================================
  // Admin package management
  // =========================================================

  async createPackage(dto: CreateStorePackageDto) {
    this.assertNotExamCreditPackage(dto.packageType);
    this.validateAdFreePackageCreation(dto);
    const normalized = this.normalizePackageValues(dto.packageType, {
      priceEur: dto.priceEur,
      billingModel: dto.billingModel,
      voiceMinutes: dto.voiceMinutes,
      textTokens: dto.textTokens,
      freezeCount: dto.freezeCount,
      cvCreditCount: dto.cvCreditCount,

      streakProtectionMode: dto.streakProtectionMode,

      protectionDurationDays: dto.protectionDurationDays,

      marketingBadge: dto.marketingBadge,
      couponsEnabled: dto.couponsEnabled,
      couponCode: dto.couponCode,
    });

    const packageId = await this.dataSource.transaction(async (manager) => {
      const packageRepository = manager.getRepository(StorePackage);

      if (dto.packageType === StorePackageType.AD_FREE) {
        await manager.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
          `ad-free:${normalized.billingModel}`,
        ]);
        const duplicate = await packageRepository
          .createQueryBuilder('storePackage')
          .innerJoin('storePackage.commerce', 'commerce')
          .where('storePackage.packageType = :packageType', {
            packageType: StorePackageType.AD_FREE,
          })
          .andWhere('commerce.billingModel = :billingModel', {
            billingModel: normalized.billingModel,
          })
          .getOne();
        if (duplicate) {
          throw new ConflictException(
            `A non-deleted ${normalized.billingModel} Ad-Free package already exists.`,
          );
        }
      }

      const commerceRepository = manager.getRepository(StorePackageCommerce);

      const entitlementRepository = manager.getRepository(
        StorePackageEntitlement,
      );

      const storePackage = await packageRepository.save(
        packageRepository.create({
          packageType: dto.packageType,

          name: dto.name.trim(),

          description: dto.description?.trim() || null,

          sortOrder: dto.sortOrder ?? 0,

          status: StorePackageStatus.PUBLISHED,

          publishedAt: new Date(),
          archivedAt: null,
        }),
      );

      await commerceRepository.save(
        commerceRepository.create({
          packageId: storePackage.id,

          priceEur: normalized.priceEur,

          billingModel: normalized.billingModel,

          marketingBadge: normalized.marketingBadge,

          couponsEnabled: normalized.couponsEnabled,

          couponCode: normalized.couponCode,
        }),
      );

      await entitlementRepository.save(
        entitlementRepository.create({
          packageId: storePackage.id,

          voiceMinutes: normalized.voiceMinutes,

          textTokens: normalized.textTokens,

          freezeCount: normalized.freezeCount,

          cvCreditCount: normalized.cvCreditCount,

          streakProtectionMode: normalized.streakProtectionMode,

          protectionDurationDays: normalized.protectionDurationDays,
        }),
      );

      if (dto.packageType === StorePackageType.AD_FREE) {
        const providerRepository = manager.getRepository(
          StorePackageProviderProduct,
        );
        for (const mapping of dto.providerProducts ?? []) {
          const productId = mapping.productId.trim();
          const basePlanId = mapping.basePlanId?.trim() || null;
          await this.assertProviderProductIdentityAvailable(manager, {
            provider: mapping.provider,
            productId,
            basePlanId,
          });
          await this.assertProductNotMappedToCourse(
            mapping.provider,
            productId,
            manager,
          );
          await providerRepository.save(
            providerRepository.create({
              packageId: storePackage.id,
              provider: mapping.provider,
              productId,
              productType: StoreProviderProductType.SUBSCRIPTION,
              basePlanId,
              offerId: null,
              isActive: true,
            }),
          );
        }
      }

      return storePackage.id;
    });

    return this.findPackageById(packageId);
  }

  async findPackages(query: StorePackageQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const queryBuilder = this.packageRepository
      .createQueryBuilder('storePackage')
      .leftJoinAndSelect('storePackage.commerce', 'commerce')
      .leftJoinAndSelect('storePackage.entitlement', 'entitlement')
      .leftJoinAndSelect('storePackage.providerProducts', 'providerProducts')
      .orderBy('storePackage.sortOrder', 'ASC')
      .addOrderBy('storePackage.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (query.packageType) {
      queryBuilder.andWhere('storePackage.packageType = :packageType', {
        packageType: query.packageType,
      });
    } else {
      // Exam credits have their own screens.
      queryBuilder.andWhere('storePackage.packageType NOT IN (:...examTypes)', {
        examTypes: EXAM_CREDIT_TYPES,
      });
    }

    if (query.status) {
      queryBuilder.andWhere('storePackage.status = :status', {
        status: query.status,
      });
    }

    if (query.provider) {
      queryBuilder.andWhere('providerProducts.provider = :provider', {
        provider: query.provider,
      });
    }

    if (query.search?.trim()) {
      queryBuilder.andWhere(
        `(
          storePackage.name ILIKE :search
          OR storePackage.description ILIKE :search
        )`,
        {
          search: `%${query.search.trim()}%`,
        },
      );
    }

    const [items, total] = await queryBuilder.getManyAndCount();

    return {
      items: items.map((item) => this.mapPackage(item, true)),

      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findPackageById(packageId: string) {
    const storePackage = await this.getPackageById(packageId);

    return this.mapPackage(storePackage, true);
  }

  async updatePackage(packageId: string, dto: UpdateStorePackageDto) {
    const current = await this.getPackageById(packageId);
    this.assertNotExamCreditPackage(current.packageType);

    if (current.packageType === StorePackageType.AD_FREE) {
      throw new BadRequestException(
        'Ad-Free packages are immutable after creation. Disable or delete the package instead.',
      );
    }

    const normalized = this.normalizePackageValues(current.packageType, {
      priceEur: dto.priceEur ?? current.commerce.priceEur,

      billingModel: dto.billingModel ?? current.commerce.billingModel,

      voiceMinutes: dto.voiceMinutes ?? current.entitlement.voiceMinutes,

      textTokens: dto.textTokens ?? current.entitlement.textTokens,

      freezeCount: dto.freezeCount ?? current.entitlement.freezeCount,

      cvCreditCount: dto.cvCreditCount ?? current.entitlement.cvCreditCount,

      streakProtectionMode:
        dto.streakProtectionMode !== undefined
          ? dto.streakProtectionMode
          : current.entitlement.streakProtectionMode,

      protectionDurationDays:
        dto.protectionDurationDays !== undefined
          ? dto.protectionDurationDays
          : current.entitlement.protectionDurationDays,

      marketingBadge: dto.marketingBadge ?? current.commerce.marketingBadge,

      couponsEnabled: dto.couponsEnabled ?? current.commerce.couponsEnabled,

      couponCode:
        dto.couponCode !== undefined
          ? dto.couponCode
          : current.commerce.couponCode,
    });

    await this.dataSource.transaction(async (manager) => {
      const packageRepository = manager.getRepository(StorePackage);

      const commerceRepository = manager.getRepository(StorePackageCommerce);

      const entitlementRepository = manager.getRepository(
        StorePackageEntitlement,
      );

      if (dto.name !== undefined) {
        current.name = dto.name.trim();
      }

      if (dto.description !== undefined) {
        current.description = dto.description?.trim() || null;
      }

      if (dto.sortOrder !== undefined) {
        current.sortOrder = dto.sortOrder;
      }

      current.commerce.priceEur = normalized.priceEur;

      current.commerce.billingModel = normalized.billingModel;

      current.commerce.marketingBadge = normalized.marketingBadge;

      current.commerce.couponsEnabled = normalized.couponsEnabled;

      current.commerce.couponCode = normalized.couponCode;

      current.entitlement.voiceMinutes = normalized.voiceMinutes;

      current.entitlement.textTokens = normalized.textTokens;

      current.entitlement.freezeCount = normalized.freezeCount;

      current.entitlement.cvCreditCount = normalized.cvCreditCount;

      current.entitlement.streakProtectionMode =
        normalized.streakProtectionMode;

      current.entitlement.protectionDurationDays =
        normalized.protectionDurationDays;

      await packageRepository.save(current);

      await commerceRepository.save(current.commerce);

      await entitlementRepository.save(current.entitlement);
    });

    return this.findPackageById(packageId);
  }

  async createProviderProduct(
    packageId: string,
    dto: CreateStoreProviderProductDto,
  ) {
    const storePackage = await this.getPackageById(packageId);
    this.assertNotExamCreditPackage(storePackage.packageType);

    if (storePackage.packageType === StorePackageType.AD_FREE) {
      throw new BadRequestException(
        'Ad-Free store mappings must be supplied during package creation and cannot be edited later.',
      );
    }

    const productId = dto.productId.trim();
    const basePlanId = dto.basePlanId?.trim() || null;
    const offerId = dto.offerId?.trim() || null;
    const appleCouponOfferId = this.validateAppleCouponMapping(
      storePackage, dto.provider, productId, dto.appleCouponOfferId,
    );

    this.validateProviderProductConfiguration(storePackage, {
      provider: dto.provider,
      productType: dto.productType,
      basePlanId,
    });

    const providerProductId = await this.dataSource.transaction(
      async (manager) => {
        await this.lockProviderProductIdentity(
          manager,
          dto.provider,
          productId,
        );

        const repository = manager.getRepository(StorePackageProviderProduct);

        const duplicatePackageProduct = await repository.findOne({
          where: {
            provider: dto.provider,
            productId,
          },
        });

        if (duplicatePackageProduct) {
          throw new ConflictException(
            'This provider product ID is already mapped to another package version.',
          );
        }

        await this.assertProductNotMappedToCourse(
          dto.provider,
          productId,
          manager,
        );

        const saved = await repository.save(
          repository.create({
            packageId,
            provider: dto.provider,
            productId,
            productType: dto.productType,
            basePlanId,
            offerId,
            appleCouponOfferId,
            isActive: dto.isActive ?? true,
          }),
        );

        return saved.id;
      },
    );

    return this.getProviderProductById(packageId, providerProductId);
  }

  async findProviderProducts(packageId: string) {
    await this.getPackageById(packageId);

    const items = await this.providerProductRepository.find({
      where: { packageId },
      order: {
        provider: 'ASC',
        isActive: 'DESC',
        createdAt: 'DESC',
      },
    });

    return {
      items: items.map((item) => this.mapProviderProduct(item, true)),
    };
  }

  async updateProviderProduct(
    packageId: string,
    providerProductId: string,
    dto: UpdateStoreProviderProductDto,
  ) {
    const storePackage = await this.getPackageById(packageId);
    this.assertNotExamCreditPackage(storePackage.packageType);
    if (storePackage.packageType === StorePackageType.AD_FREE) {
      throw new BadRequestException(
        'Ad-Free store mappings are immutable after package creation.',
      );
    }
    const current = await this.getProviderProductEntity(
      packageId,
      providerProductId,
    );

    const identityIsChanging =
      (dto.productId !== undefined &&
        dto.productId.trim() !== current.productId) ||
      (dto.productType !== undefined &&
        dto.productType !== current.productType) ||
      (dto.basePlanId !== undefined &&
        (dto.basePlanId?.trim() || null) !== current.basePlanId) ||
      (dto.offerId !== undefined &&
        (dto.offerId?.trim() || null) !== current.offerId);

    if (identityIsChanging) {
      const referencedOrderCount =
        await this.orderProviderSnapshotRepository.count({
          where: {
            providerProductId: current.id,
          },
        });

      if (referencedOrderCount > 0) {
        throw new ConflictException(
          'A provider mapping used by an order is immutable. Deactivate it and create a new mapping version.',
        );
      }
    }

    const productId = dto.productId?.trim() ?? current.productId;
    const productType = dto.productType ?? current.productType;
    const basePlanId =
      dto.basePlanId !== undefined
        ? dto.basePlanId?.trim() || null
        : current.basePlanId;
    const offerId =
      dto.offerId !== undefined ? dto.offerId?.trim() || null : current.offerId;
    const isActive = dto.isActive ?? current.isActive;

    this.validateProviderProductConfiguration(storePackage, {
      provider: current.provider,
      productType,
      basePlanId,
    });

    const duplicate = await this.providerProductRepository
      .createQueryBuilder('providerProduct')
      .where('providerProduct.provider = :provider', {
        provider: current.provider,
      })
      .andWhere('providerProduct.productId = :productId', { productId })
      .andWhere('providerProduct.id != :providerProductId', {
        providerProductId,
      })
      .getOne();

    if (duplicate) {
      throw new ConflictException(
        'This provider product ID is already mapped to another package version.',
      );
    }

    await this.dataSource.transaction(async (manager) => {
      await this.lockProviderProductIdentity(
        manager,
        current.provider,
        productId,
      );

      const repository = manager.getRepository(StorePackageProviderProduct);

      const duplicatePackageProduct = await repository
        .createQueryBuilder('providerProduct')
        .where('providerProduct.provider = :provider', {
          provider: current.provider,
        })
        .andWhere('providerProduct.productId = :productId', {
          productId,
        })
        .andWhere('providerProduct.id != :providerProductId', {
          providerProductId,
        })
        .getOne();

      if (duplicatePackageProduct) {
        throw new ConflictException(
          'This provider product ID is already mapped to another package version.',
        );
      }

      await this.assertProductNotMappedToCourse(
        current.provider,
        productId,
        manager,
      );

      current.productId = productId;
      current.productType = productType;
      current.basePlanId = basePlanId;
      current.offerId = offerId;
      current.appleCouponOfferId = this.validateAppleCouponMapping(
        storePackage, current.provider, productId,
        dto.appleCouponOfferId === undefined
          ? current.appleCouponOfferId
          : dto.appleCouponOfferId,
      );
      current.isActive = isActive;

      await repository.save(current);
    });

    return this.getProviderProductById(packageId, providerProductId);
  }

  async deleteProviderProduct(packageId: string, providerProductId: string) {
    const storePackage = await this.getPackageById(packageId);
    this.assertNotExamCreditPackage(storePackage.packageType);
    if (storePackage.packageType === StorePackageType.AD_FREE) {
      throw new BadRequestException(
        'Ad-Free store mappings are removed only with their package.',
      );
    }
    const providerProduct = await this.getProviderProductEntity(
      packageId,
      providerProductId,
    );

    const referencedOrderCount =
      await this.orderProviderSnapshotRepository.count({
        where: {
          providerProductId: providerProduct.id,
        },
      });

    if (referencedOrderCount > 0) {
      throw new ConflictException(
        'This provider product mapping is already used by an order. Deactivate it instead of deleting it.',
      );
    }

    await this.providerProductRepository.delete({
      id: providerProduct.id,
      packageId,
    });

    return {
      message: 'Provider product mapping deleted successfully.',
      providerProductId,
    };
  }

  async archivePackage(packageId: string) {
    const storePackage = await this.getPackageById(packageId);
    this.assertNotExamCreditPackage(storePackage.packageType);

    if (storePackage.packageType === StorePackageType.AD_FREE) {
      await this.dataSource.transaction(async (manager) => {
        await manager.delete(StorePackageProviderProduct, { packageId });
        await manager.update(
          StorePackage,
          { id: packageId },
          {
            status: StorePackageStatus.ARCHIVED,
            archivedAt: new Date(),
          },
        );
        await manager.softDelete(StorePackage, packageId);
      });
      return {
        message: 'Ad-Free package deleted successfully.',
        packageId,
      };
    }

    storePackage.status = StorePackageStatus.ARCHIVED;

    storePackage.archivedAt = new Date();

    await this.packageRepository.save(storePackage);

    return {
      message: 'Package archived successfully.',
      packageId,
    };
  }

  async setPackageAvailability(packageId: string, enabled: boolean) {
    const storePackage = await this.getPackageById(packageId);
    if (storePackage.packageType !== StorePackageType.AD_FREE) {
      throw new BadRequestException(
        'This availability operation is reserved for Ad-Free packages.',
      );
    }
    storePackage.status = enabled
      ? StorePackageStatus.PUBLISHED
      : StorePackageStatus.ARCHIVED;
    storePackage.publishedAt = enabled
      ? (storePackage.publishedAt ?? new Date())
      : storePackage.publishedAt;
    storePackage.archivedAt = enabled ? null : new Date();
    await this.packageRepository.save(storePackage);
    await this.providerProductRepository.update(
      { packageId },
      { isActive: enabled },
    );
    return {
      message: `Ad-Free package ${enabled ? 'enabled' : 'disabled'} successfully.`,
      packageId,
      enabled,
    };
  }

  async restorePackage(packageId: string) {
    const storePackage = await this.getPackageById(packageId);
    this.assertNotExamCreditPackage(storePackage.packageType);

    storePackage.status = StorePackageStatus.PUBLISHED;

    storePackage.publishedAt = storePackage.publishedAt ?? new Date();

    storePackage.archivedAt = null;

    await this.packageRepository.save(storePackage);

    return {
      message: 'Package restored successfully.',
      packageId,
    };
  }

  async reorderPackages(dto: ReorderStorePackagesDto) {
    const ids = dto.items.map((item) => item.packageId);

    const count = await this.packageRepository
      .createQueryBuilder('storePackage')
      .where('storePackage.id IN (:...ids)', {
        ids,
      })
      .getCount();

    if (count !== ids.length) {
      throw new BadRequestException('One or more packages were not found.');
    }

    await this.dataSource.transaction(async (manager) => {
      for (const item of dto.items) {
        await manager.update(StorePackage, item.packageId, {
          sortOrder: item.sortOrder,
        });
      }
    });

    return {
      message: 'Package order updated successfully.',
    };
  }

  // =========================================================
  // CV economy
  // =========================================================

  async getCvEconomyConfig() {
    return this.walletService.getOrCreateCvEconomyConfig();
  }

  async updateCvEconomyConfig(
    first: string | UpdateCvEconomyConfigDto,
    second?: string | UpdateCvEconomyConfigDto,
  ) {
    const adminUserId =
      typeof first === 'string'
        ? first
        : typeof second === 'string'
          ? second
          : null;

    const dto =
      typeof first === 'string' ? (second as UpdateCvEconomyConfigDto) : first;

    if (!dto) {
      throw new BadRequestException('CV economy configuration is required.');
    }

    const config = await this.walletService.getOrCreateCvEconomyConfig();

    config.freeCreditsPerSignup = dto.freeCreditsPerSignup;

    config.allowEditingWithoutCredit = dto.allowEditingWithoutCredit;

    config.updatedByAdminId = adminUserId;

    return this.configRepository.save(config);
  }

  // =========================================================
  // User shop
  // =========================================================

  async getShop(userId: string, provider: StorePaymentProvider) {
    const [balances, packages, latestOrder] = await Promise.all([
      this.walletService.getBalances(userId),

      this.packageRepository
        .createQueryBuilder('storePackage')
        .leftJoinAndSelect('storePackage.commerce', 'commerce')
        .leftJoinAndSelect('storePackage.entitlement', 'entitlement')
        .innerJoinAndSelect(
          'storePackage.providerProducts',
          'providerProducts',
          'providerProducts.provider = :provider AND providerProducts.isActive = true',
          { provider },
        )
        .where('storePackage.status = :status', {
          status: StorePackageStatus.PUBLISHED,
        })
        .orderBy('storePackage.sortOrder', 'ASC')
        .addOrderBy('storePackage.createdAt', 'DESC')
        .getMany(),

      this.orderRepository.findOne({
        where: {
          userId,
        },
        order: {
          createdAt: 'DESC',
        },
      }),
    ]);

    const packageTypes = [
      StorePackageType.AI_BUNDLE,
      StorePackageType.CV_CREDIT,
      StorePackageType.STREAK_FREEZE,
      StorePackageType.AD_FREE,
    ];

    const sections = packageTypes.map((packageType) => {
      const matching = packages.filter(
        (item) => item.packageType === packageType,
      );

      const startingPrice =
        matching.length > 0
          ? matching
              .map((item) => Number(item.commerce.priceEur))
              .sort((left, right) => left - right)[0]
          : null;

      return {
        packageType,

        title:
          packageType === StorePackageType.AI_BUNDLE
            ? 'Refill AI Credits'
            : packageType === StorePackageType.CV_CREDIT
              ? 'CV Credit Pack'
              : packageType === StorePackageType.STREAK_FREEZE
                ? 'Buy Streak Freeze'
                : 'Remove Ads',

        subtitle:
          packageType === StorePackageType.AI_BUNDLE
            ? 'Buy more minutes and tokens.'
            : packageType === StorePackageType.CV_CREDIT
              ? 'Generate and export professional resumes.'
              : packageType === StorePackageType.STREAK_FREEZE
                ? 'Protect your learning streak.'
                : 'Disable advertising across the app.',

        packageCount: matching.length,

        startingPriceEur:
          startingPrice === null ? null : startingPrice.toFixed(2),
      };
    });

    return {
      provider,
      balances,
      sections,

      orderHistory: {
        hasOrders: Boolean(latestOrder),
        latestOrderId: latestOrder?.id ?? null,
        latestOrderNumber: latestOrder?.orderNumber ?? null,
        latestOrderStatus: latestOrder?.status ?? null,
      },
    };
  }

  async getMyBalances(userId: string) {
    return this.walletService.getBalances(userId);
  }

  async findPublicPackages(userId: string, query: PublicStorePackageQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const sortBy = query.sortBy ?? StorePublicPackageSortBy.SORT_ORDER;
    const sortOrder = query.sortOrder ?? StoreSortOrder.ASC;

    const sortMap: Record<StorePublicPackageSortBy, string> = {
      [StorePublicPackageSortBy.SORT_ORDER]: 'storePackage.sortOrder',
      [StorePublicPackageSortBy.PRICE]: 'commerce.priceEur',
      [StorePublicPackageSortBy.NAME]: 'storePackage.name',
      [StorePublicPackageSortBy.CREATED_AT]: 'storePackage.createdAt',
    };

    const queryBuilder = this.packageRepository
      .createQueryBuilder('storePackage')
      .leftJoinAndSelect('storePackage.commerce', 'commerce')
      .leftJoinAndSelect('storePackage.entitlement', 'entitlement')
      .innerJoinAndSelect(
        'storePackage.providerProducts',
        'providerProducts',
        'providerProducts.provider = :provider AND providerProducts.isActive = true',
        { provider: query.provider },
      )
      .where('storePackage.status = :status', {
        status: StorePackageStatus.PUBLISHED,
      })
      .orderBy(sortMap[sortBy], sortOrder)
      .addOrderBy('storePackage.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit);

    if (query.packageType) {
      queryBuilder.andWhere('storePackage.packageType = :packageType', {
        packageType: query.packageType,
      });
    } else {
      // Exam credits have their own screens.
      queryBuilder.andWhere('storePackage.packageType NOT IN (:...examTypes)', {
        examTypes: EXAM_CREDIT_TYPES,
      });
    }

    if (query.billingModel) {
      queryBuilder.andWhere('commerce.billingModel = :billingModel', {
        billingModel: query.billingModel,
      });
    }

    if (query.search?.trim()) {
      queryBuilder.andWhere(
        `(
          storePackage.name ILIKE :search
          OR storePackage.description ILIKE :search
        )`,
        {
          search: `%${query.search.trim()}%`,
        },
      );
    }

    const [items, total] = await queryBuilder.getManyAndCount();

    return {
      provider: query.provider,
      balances: await this.walletService.getBalances(userId),
      items: items.map((item) => this.mapPackage(item, false, query.provider)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findPublicPackageById(
    packageId: string,
    provider: StorePaymentProvider,
  ) {
    const storePackage = await this.getPublishedPackage(packageId);
    const providerProduct = this.getActiveProviderProduct(
      storePackage,
      provider,
    );

    if (!providerProduct) {
      throw new NotFoundException(
        'This package is not available for the selected store provider.',
      );
    }

    return this.mapPackage(storePackage, false, provider);
  }

  // =========================================================
  // Quote
  // =========================================================

  private isNativeAppStorePromotionalOffer(
    provider: StorePaymentProvider,
    providerProduct: StorePackageProviderProduct,
    resolution: InfluencerCheckoutCouponResolution,
  ): boolean {
    if (!resolution.providerOfferId?.trim()) {
      return false;
    }

    if (
      provider !== StorePaymentProvider.APP_STORE ||
      providerProduct.productType !== StoreProviderProductType.SUBSCRIPTION ||
      resolution.discountedProviderProductId !== providerProduct.productId
    ) {
      throw new BadRequestException(
        'App Store promotional offers require the same auto-renewable subscription product ID as the regular product.',
      );
    }

    return true;
  }

  async getQuote(
    userId: string,
    packageId: string,
    query: StorePackageQuoteQueryDto,
  ) {
    const storePackage = await this.getPublishedPackage(packageId);
    const providerProduct = this.requireActiveProviderProduct(
      storePackage,
      query.provider,
    );
    const currency = query.currency ?? CommerceCurrency.EUR;

    let couponResolution: InfluencerCheckoutCouponResolution | null = null;
    let quote: StoreQuote;
    let storeProduct = this.mapProviderProduct(providerProduct);

    if (query.appleCouponCode?.trim()) {
      this.requireApplePackageOffer(storePackage, providerProduct, query.couponCode);
      quote = await this.calculateStoreQuote(storePackage, currency, query.appleCouponCode);
      // Redemption codes use the regular SKU, never a signed promotional price.
      storeProduct = { ...storeProduct, offerId: null };
    } else if (query.couponCode?.trim()) {
      if (storePackage.packageType === StorePackageType.AD_FREE) {
        throw new BadRequestException(
          'Ad-Free subscriptions do not support coupons.',
        );
      }
      couponResolution =
        await this.influencerHubService.resolveCouponForCheckout({
          couponCode: query.couponCode,
          productDomain: InfluencerCouponProductDomain.STORE_PACKAGE,
          productId: storePackage.id,
          provider: query.provider as unknown as InfluencerBillingProvider,
          regularProviderProductId: providerProduct.productId,
          providerOfferId:
            providerProduct.productType ===
            StoreProviderProductType.SUBSCRIPTION
              ? providerProduct.offerId
              : null,
          basePriceEur: storePackage.commerce.priceEur,
        });

      const nativeAppStoreOffer = this.isNativeAppStorePromotionalOffer(
        query.provider,
        providerProduct,
        couponResolution,
      );

      quote = await this.buildStoreQuoteFromInfluencerResolution(
        couponResolution,
        currency,
      );

      if (nativeAppStoreOffer) {
        storeProduct = {
          ...this.mapProviderProduct(providerProduct),
          offerId: couponResolution.providerOfferId,
        };
      } else {
        const discountedProviderProduct = this.requireActiveProviderProduct(
          storePackage,
          query.provider,
          couponResolution.discountedProviderProductId,
        );
        storeProduct = this.mapProviderProduct(discountedProviderProduct);
      }
    } else {
      quote = await this.calculateStoreQuote(storePackage, currency);
    }

    const subscriptionChange = await this.resolveAdFreeSubscriptionChange(
      userId,
      storePackage,
      query.provider,
    );

    return {
      package: this.mapPackage(storePackage, false, query.provider),
      storeProduct,
      subscriptionChange,
      pricing: {
        baseCurrency: CommerceCurrency.EUR,
        selectedCurrency: quote.selectedCurrency,
        basePriceEur: quote.basePriceEur,
        originalAmount: quote.originalAmount,
        couponCode: quote.couponCode,
        discountPercentage: quote.discountPercentage,
        discountAmount: quote.discountAmount,
        payableAmount: quote.totalAmount,
        discountAmountEur: quote.discountAmountEur,
        payableAmountEur: quote.totalAmountEur,
        forexRate: quote.forexRate,
        taxWarning:
          couponResolution?.taxWarning ??
          'Google Play or App Store controls the final localized amount charged.',
      },
      balances: await this.walletService.getBalances(userId),
      payment: {
        provider: query.provider,
        developmentVerification: this.isDevelopmentVerificationForProvider(
          query.provider,
        ),
      },
    };
  }

  // =========================================================
  // Order creation and checkout
  // =========================================================

  async createOrder(
    userId: string,
    dto: CreateStoreOrderDto,
    verifiedRedemptionOffer?: string,
  ) {
    const existingOrder = await this.orderRepository.findOne({
      where: {
        userId,
        idempotencyKey: dto.idempotencyKey,
      },
      relations: [
        'snapshot',
        'providerSnapshot',
        'providerTransaction',
        'pricing',
        'payment',
        'reversal',
        'timeline',
      ],
    });

    const selectedCurrency = dto.currency ?? CommerceCurrency.EUR;

    const googlePlayObfuscatedAccountId =
      dto.paymentProvider === StorePaymentProvider.GOOGLE_PLAY
        ? createHash('sha256').update(userId).digest('hex')
        : null;

    if (existingOrder) {
      if (
        Boolean(existingOrder.providerSnapshot?.applePackageCoupon) !==
          Boolean(dto.appleCouponCode?.trim()) ||
        existingOrder.packageId !== dto.packageId ||
        existingOrder.payment?.provider !== dto.paymentProvider ||
        existingOrder.providerSnapshot?.productId !== dto.productId ||
        existingOrder.pricing?.paymentCurrency !== selectedCurrency ||
        (existingOrder.pricing?.couponCode ?? null) !==
          ((dto.appleCouponCode || dto.couponCode)?.trim().toUpperCase() ?? null)
      ) {
        throw new ConflictException(
          'The idempotency key is already assigned to another order request.',
        );
      }

      this.assertOrderRelations(existingOrder);

      if (
        googlePlayObfuscatedAccountId &&
        !existingOrder.providerTransaction.obfuscatedAccountId
      ) {
        existingOrder.providerTransaction.obfuscatedAccountId =
          googlePlayObfuscatedAccountId;

        await this.orderProviderTransactionRepository.save(
          existingOrder.providerTransaction,
        );
      }

      return {
        ...this.mapOrder(existingOrder),
        googlePlayObfuscatedAccountId,
      };
    }

    const storePackage = await this.getPublishedPackage(dto.packageId);
    // An already-paid redemption must not be blocked by an abandoned checkout.
    if (!verifiedRedemptionOffer) {
      await this.assertMonthlyStreakPurchaseAllowed(userId, storePackage);
    }
    await this.assertAdFreePurchaseAllowed(
      userId,
      storePackage,
      dto.paymentProvider,
    );
    if (
      storePackage.packageType === StorePackageType.AD_FREE &&
      dto.couponCode?.trim()
    ) {
      throw new BadRequestException(
        'Ad-Free subscriptions do not support coupons.',
      );
    }
    const regularProviderProduct = this.requireActiveProviderProduct(
      storePackage,
      dto.paymentProvider,
    );

    let providerProduct = regularProviderProduct;
    let checkoutProductId = dto.productId.trim();
    let checkoutBasePlanId = regularProviderProduct.basePlanId;
    let checkoutOfferId =
      dto.paymentProvider === StorePaymentProvider.APP_STORE
        ? null
        : regularProviderProduct.offerId;
    let checkoutOfferType: AppStoreCouponOfferType | null = null;
    let couponResolution: InfluencerCheckoutCouponResolution | null = null;
    let quote: StoreQuote;

    if (dto.appleCouponCode?.trim()) {
      if (checkoutProductId !== regularProviderProduct.productId) {
        throw new BadRequestException('Apple coupon product mismatch.');
      }
      checkoutOfferId = this.requireApplePackageOffer(
        storePackage, regularProviderProduct, dto.couponCode,
      );
      if (verifiedRedemptionOffer && checkoutOfferId !== verifiedRedemptionOffer) {
        throw new ConflictException('Apple offer changed during recovery.');
      }
      checkoutOfferType = AppStoreCouponOfferType.OFFER_CODE;
      quote = await this.calculateStoreQuote(
        storePackage, selectedCurrency, dto.appleCouponCode,
      );
    } else if (dto.couponCode?.trim()) {
      couponResolution =
        await this.influencerHubService.resolveCouponForCheckout({
          couponCode: dto.couponCode,
          productDomain: InfluencerCouponProductDomain.STORE_PACKAGE,
          productId: storePackage.id,
          provider: dto.paymentProvider as unknown as InfluencerBillingProvider,
          regularProviderProductId: regularProviderProduct.productId,
          providerOfferId:
            regularProviderProduct.productType ===
            StoreProviderProductType.SUBSCRIPTION
              ? regularProviderProduct.offerId
              : null,
          basePriceEur: storePackage.commerce.priceEur,
        });

      const nativeAppStoreOffer = this.isNativeAppStorePromotionalOffer(
        dto.paymentProvider,
        regularProviderProduct,
        couponResolution,
      );

      if (nativeAppStoreOffer) {
        checkoutProductId = regularProviderProduct.productId;
        providerProduct = regularProviderProduct;
        checkoutBasePlanId = null;
        checkoutOfferId = couponResolution.providerOfferId;
        checkoutOfferType = couponResolution.appStoreOfferType;
      } else {
        checkoutProductId = couponResolution.discountedProviderProductId;
        providerProduct = this.requireActiveProviderProduct(
          storePackage,
          dto.paymentProvider,
          checkoutProductId,
        );
        checkoutBasePlanId = providerProduct.basePlanId;
        checkoutOfferId = providerProduct.offerId;
      }

      if (dto.productId.trim() !== checkoutProductId) {
        throw new BadRequestException(
          'The selected store product does not match the validated coupon discount product.',
        );
      }

      quote = await this.buildStoreQuoteFromInfluencerResolution(
        couponResolution,
        selectedCurrency,
      );
    } else {
      providerProduct = this.requireActiveProviderProduct(
        storePackage,
        dto.paymentProvider,
        dto.productId,
      );

      checkoutProductId = providerProduct.productId;
      checkoutBasePlanId = providerProduct.basePlanId;
      checkoutOfferId =
        dto.paymentProvider === StorePaymentProvider.APP_STORE
          ? null
          : providerProduct.offerId;

      quote = await this.calculateStoreQuote(storePackage, selectedCurrency);
    }

    await this.assertProductNotMappedToCourse(
      dto.paymentProvider,
      checkoutProductId,
    );

    const orderId = await this.dataSource.transaction(async (manager) => {
      const orderRepository = manager.getRepository(StoreOrder);
      const snapshotRepository = manager.getRepository(
        StoreOrderPackageSnapshot,
      );
      const providerSnapshotRepository = manager.getRepository(
        StoreOrderProviderSnapshot,
      );
      const providerTransactionRepository = manager.getRepository(
        StoreOrderProviderTransaction,
      );
      const pricingRepository = manager.getRepository(StoreOrderPricing);
      const paymentRepository = manager.getRepository(StoreOrderPayment);
      const reversalRepository = manager.getRepository(StoreOrderReversal);

      const order = await orderRepository.save(
        orderRepository.create({
          orderNumber: this.generateOrderNumber(),
          userId,
          packageId: storePackage.id,
          idempotencyKey: dto.idempotencyKey,
          status: StoreOrderStatus.PENDING,
          checkoutExpiresAt: this.buildCheckoutExpiresAt(),
          cancelledAt: null,
          expiredAt: null,
        }),
      );

      await snapshotRepository.save(
        snapshotRepository.create({
          orderId: order.id,
          packageType: storePackage.packageType,
          packageName: storePackage.name,
          packageDescription: storePackage.description,
          billingModel: storePackage.commerce.billingModel,
          marketingBadge: storePackage.commerce.marketingBadge,
          voiceMinutes: storePackage.entitlement.voiceMinutes,
          textTokens: storePackage.entitlement.textTokens,
          freezeCount: storePackage.entitlement.freezeCount,
          cvCreditCount: storePackage.entitlement.cvCreditCount,
          cefrCreditCount: storePackage.entitlement.cefrCreditCount,
          cilsCreditCount: storePackage.entitlement.cilsCreditCount,
          streakProtectionMode: storePackage.entitlement.streakProtectionMode,
          protectionDurationDays:
            storePackage.entitlement.protectionDurationDays,
        }),
      );

      await providerSnapshotRepository.save(
        providerSnapshotRepository.create({
          orderId: order.id,
          providerProductId: providerProduct.id,
          provider: providerProduct.provider,
          productId: checkoutProductId,
          productType: providerProduct.productType,
          basePlanId: checkoutBasePlanId,
          offerId: checkoutOfferId,
          offerType: checkoutOfferType,
          applePackageCoupon: !!dto.appleCouponCode?.trim(),
        }),
      );

      await providerTransactionRepository.save(
        providerTransactionRepository.create({
          orderId: order.id,
          provider: providerProduct.provider,
          productId: checkoutProductId,
          obfuscatedAccountId: googlePlayObfuscatedAccountId,
          tokenHash: null,
          providerTransactionId: null,
          environment: StoreProviderEnvironment.DEVELOPMENT,
          verificationStatus: StoreProviderVerificationStatus.PENDING,
          verifiedAt: null,
          verificationPayload: null,
        }),
      );

      await pricingRepository.save(
        pricingRepository.create({
          orderId: order.id,
          basePriceEur: quote.basePriceEur,
          couponCode: quote.couponCode,
          discountPercentage: quote.discountPercentage,
          discountAmountEur: quote.discountAmountEur,
          totalAmountEur: quote.totalAmountEur,
          paymentCurrency: quote.selectedCurrency,
          forexRate: quote.forexRate,
          paymentAmount: quote.totalAmount,
        }),
      );

      await paymentRepository.save(
        paymentRepository.create({
          orderId: order.id,
          provider: dto.paymentProvider,
          providerReference: null,
          failureCode: null,
          failureMessage: null,
          paidAt: null,
          refundedAt: null,
          refundReason: null,
        }),
      );

      await reversalRepository.save(
        reversalRepository.create({
          orderId: order.id,
          reversedVoiceMinutes: 0,
          reversedTextTokens: 0,
          reversedFreezeCount: 0,
          reversedCvCredits: 0,
          unlimitedProtectionPreviousUntil: null,
          unlimitedProtectionGrantedUntil: null,
        }),
      );

      await this.addTimelineEvent(
        manager,
        order.id,
        StoreTimelineEventType.ORDER_PLACED,
        'Order placed',
        'The package checkout order was created.',
        {
          packageId: storePackage.id,
          paymentProvider: dto.paymentProvider,
          productId: checkoutProductId,
          providerProductId: providerProduct.id,
          currency: quote.selectedCurrency,
          paymentAmount: quote.totalAmount,
          checkoutExpiresAt: order.checkoutExpiresAt?.toISOString() ?? null,
        },
      );

      if (couponResolution) {
        await this.influencerHubService.recordPendingOrderAttribution(manager, {
          userId,
          orderDomain: InfluencerOrderDomain.STORE_PACKAGE,
          orderId: order.id,
          productId: storePackage.id,
          resolution: couponResolution,
        });
      }

      return order.id;
    });

    const createdOrder = await this.findOwnedOrderById(userId, orderId);

    return {
      ...createdOrder,
      googlePlayObfuscatedAccountId,
    };
  }

  private async assertMonthlyStreakPurchaseAllowed(
    userId: string,
    storePackage: StorePackage,
  ): Promise<void> {
    const isMonthlyStreakProtection =
      storePackage.packageType === StorePackageType.STREAK_FREEZE &&
      storePackage.commerce.billingModel === StoreBillingModel.MONTHLY &&
      storePackage.entitlement.streakProtectionMode ===
        StreakProtectionMode.MONTHLY_UNLIMITED;

    if (!isMonthlyStreakProtection) {
      return;
    }

    const activeSubscription =
      await this.googlePlaySubscriptionLifecycleService.findCurrentStreakProtectionForUser(
        userId,
      );

    if (activeSubscription) {
      throw new ConflictException(
        'An active monthly streak-protection subscription already exists.',
      );
    }

    const pendingMonthlyOrder = await this.orderRepository
      .createQueryBuilder('storeOrder')
      .innerJoin('storeOrder.snapshot', 'snapshot')
      .where('storeOrder.userId = :userId', {
        userId,
      })
      .andWhere('storeOrder.status = :status', {
        status: StoreOrderStatus.PENDING,
      })
      .andWhere(
        `(
          storeOrder.checkoutExpiresAt IS NULL
          OR storeOrder.checkoutExpiresAt > :now
        )`,
        {
          now: new Date(),
        },
      )
      .andWhere('snapshot.packageType = :packageType', {
        packageType: StorePackageType.STREAK_FREEZE,
      })
      .andWhere('snapshot.streakProtectionMode = :protectionMode', {
        protectionMode: StreakProtectionMode.MONTHLY_UNLIMITED,
      })
      .getOne();

    if (pendingMonthlyOrder) {
      throw new ConflictException(
        'A monthly streak-protection purchase is already pending.',
      );
    }
  }
  private buildCheckoutExpiresAt(): Date {
    const minutes = this.parsePositiveInteger(
      this.configService.get<string>('PACKAGE_STORE_CHECKOUT_TTL_MINUTES'),
      15,
    );

    return new Date(Date.now() + minutes * 60 * 1000);
  }

  private parsePositiveInteger(value: string | undefined, fallback: number) {
    const parsed = Number(value);

    if (!Number.isInteger(parsed) || parsed <= 0) {
      return fallback;
    }

    return parsed;
  }

  private isUuid(value: string | null | undefined): value is string {
    return Boolean(
      value &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value,
      ),
    );
  }

  async getCheckout(userId: string, orderId: string) {
    const order = await this.getOwnedOrderGraph(userId, orderId);

    const currentOrder = await this.expireOrderIfTimedOut(order);

    if (currentOrder.status !== StoreOrderStatus.PENDING) {
      throw new BadRequestException(
        `Checkout is not available for order status ${currentOrder.status}.`,
      );
    }

    const provider = currentOrder.payment.provider;

    const label =
      provider === StorePaymentProvider.GOOGLE_PLAY
        ? 'Google Play'
        : 'App Store';

    const developmentVerification =
      this.isDevelopmentVerificationForProvider(provider);

    const promotionalOffer =
      provider === StorePaymentProvider.APP_STORE &&
      currentOrder.providerSnapshot.productType ===
        StoreProviderProductType.SUBSCRIPTION &&
      currentOrder.providerSnapshot.offerId &&
      currentOrder.providerSnapshot.offerType !==
        AppStoreCouponOfferType.OFFER_CODE
        ? this.appStoreBillingService.createPromotionalOfferSignature({
            productId: currentOrder.providerSnapshot.productId,
            offerId: currentOrder.providerSnapshot.offerId,
            appAccountToken: currentOrder.id,
          })
        : null;

    const paymentMethod = {
      provider,
      enabled: true,

      // Flutter specifically reads this field.
      productId: currentOrder.providerSnapshot.productId,

      productType: currentOrder.providerSnapshot.productType,
      basePlanId: currentOrder.providerSnapshot.basePlanId,
      offerId: currentOrder.providerSnapshot.offerId,
      offerType: currentOrder.providerSnapshot.offerType,
      promotionalOffer,

      developmentVerification,
      label,
      unavailableReason: '',
    };

    return {
      order: this.mapOrder(currentOrder),

      checkoutExpiresAt: currentOrder.checkoutExpiresAt,

      // Required by StoreCheckoutResponseModel in Flutter.
      paymentMethod,

      // Keep this for compatibility with any older clients.
      paymentOptions: [
        {
          method: provider,
          provider,
          enabled: true,
          label,

          amount: currentOrder.pricing.paymentAmount,
          currency: currentOrder.pricing.paymentCurrency,

          productId: currentOrder.providerSnapshot.productId,

          // Retained for older response consumers.
          providerProductId: currentOrder.providerSnapshot.productId,

          productType: currentOrder.providerSnapshot.productType,
          basePlanId: currentOrder.providerSnapshot.basePlanId,
          offerId: currentOrder.providerSnapshot.offerId,
          offerType: currentOrder.providerSnapshot.offerType,
          promotionalOffer,

          developmentVerification,
          unavailableReason: '',
        },
      ],

      note: 'Google Play or App Store controls the final localized charge.',
    };
  }

  private async expireOrderIfTimedOut(order: StoreOrder): Promise<StoreOrder> {
    if (
      order.status !== StoreOrderStatus.PENDING ||
      !order.checkoutExpiresAt ||
      order.checkoutExpiresAt.getTime() > Date.now()
    ) {
      return order;
    }

    await this.expireSingleCheckoutOrder(order.id);

    return this.getOrderGraph(order.id);
  }

  async cancelOrder(userId: string, orderId: string, dto: CancelStoreOrderDto) {
    return this.dataSource.transaction(async (manager) => {
      const orderRepository = manager.getRepository(StoreOrder);

      const order = await this.getOrderGraphWithManager(
        manager,
        orderId,
        userId,
      );

      if (order.status === StoreOrderStatus.COMPLETED) {
        throw new ConflictException('A completed order cannot be cancelled.');
      }

      if (order.status === StoreOrderStatus.REFUNDED) {
        throw new ConflictException('A refunded order cannot be cancelled.');
      }

      if (order.status === StoreOrderStatus.CANCELLED) {
        return this.mapOrder(order);
      }

      if (order.status === StoreOrderStatus.EXPIRED) {
        return this.mapOrder(order);
      }

      if (order.status !== StoreOrderStatus.PENDING) {
        throw new BadRequestException(
          `Order cannot be cancelled from status ${order.status}.`,
        );
      }

      const now = new Date();

      order.status = StoreOrderStatus.CANCELLED;
      order.cancelledAt = now;

      order.payment.failureCode = 'user_cancelled';
      order.payment.failureMessage =
        dto.reason?.trim() || 'User cancelled checkout before payment.';

      await orderRepository.save(order);

      await manager.getRepository(StoreOrderPayment).save(order.payment);

      await this.addTimelineEvent(
        manager,
        order.id,
        StoreTimelineEventType.ORDER_CANCELLED,
        'Checkout cancelled',
        order.payment.failureMessage,
        {
          cancelledBy: 'user',
          reason: dto.reason?.trim() || null,
        },
      );

      return this.mapOrder(order);
    });
  }

  async verifyGooglePlayPurchase(params: {
    userId: string;
    orderId: string;
    dto: VerifyStoreGooglePlayPurchaseDto;
  }) {
    const order = await this.getOwnedOrderGraph(params.userId, params.orderId);

    if (order.providerSnapshot.provider !== StorePaymentProvider.GOOGLE_PLAY) {
      throw new BadRequestException(
        'This order was not created for Google Play.',
      );
    }

    const productId = params.dto.productId.trim();
    const purchaseToken = params.dto.purchaseToken.trim();

    if (productId !== order.providerSnapshot.productId) {
      throw new BadRequestException(
        'Google Play product ID does not match the ordered package.',
      );
    }

    if (!this.googlePlayBillingService.isRealVerificationEnabled()) {
      this.assertDevelopmentPaymentMode();

      const tokenHash = createHash('sha256')
        .update(purchaseToken)
        .digest('hex');

      const providerReference =
        params.dto.transactionId?.trim() || `google-play:${tokenHash}`;

      await this.markProviderTransactionVerified({
        order,
        tokenHash,
        providerTransactionId: providerReference,
        environment: StoreProviderEnvironment.DEVELOPMENT,
        payload: {
          source: 'development_google_play_verifier',
        },
      });

      return this.completeOrder({
        userId: params.userId,
        orderId: params.orderId,
        provider: StorePaymentProvider.GOOGLE_PLAY,
        providerReference,
      });
    }

    const expectedObfuscatedAccountId = createHash('sha256')
      .update(order.userId)
      .digest('hex');

    if (
      order.providerSnapshot.productType ===
      StoreProviderProductType.SUBSCRIPTION
    ) {
      const verifiedSubscription =
        await this.googlePlayBillingService.verifySubscription({
          purchaseToken,
          expectedProductId: order.providerSnapshot.productId,
          expectedBasePlanId: order.providerSnapshot.basePlanId,
          expectedOfferId: order.providerSnapshot.offerId,
          expectedObfuscatedAccountId,
        });

      const providerReference =
        verifiedSubscription.latestOrderId ||
        `google-play:${verifiedSubscription.purchaseTokenHash}`;

      await this.markProviderTransactionVerified({
        order,
        tokenHash: verifiedSubscription.purchaseTokenHash,
        providerTransactionId: providerReference,
        environment: verifiedSubscription.isTestPurchase
          ? StoreProviderEnvironment.SANDBOX
          : StoreProviderEnvironment.PRODUCTION,
        payload: {
          source: 'google_play_developer_api_subscription',
          productId: verifiedSubscription.productId,
          basePlanId: verifiedSubscription.basePlanId,
          offerId: verifiedSubscription.offerId,
          latestOrderId: verifiedSubscription.latestOrderId,
          subscriptionState: verifiedSubscription.subscriptionState,
          acknowledgementState: verifiedSubscription.acknowledgementState,
          startedAt: verifiedSubscription.startedAt,
          expiryTime: verifiedSubscription.expiresAt,
          autoRenewEnabled: verifiedSubscription.autoRenewEnabled,
          regionCode: verifiedSubscription.regionCode,
          isTestPurchase: verifiedSubscription.isTestPurchase,
        },
      });

      const completion = await this.completeOrder({
        userId: params.userId,
        orderId: params.orderId,
        provider: StorePaymentProvider.GOOGLE_PLAY,
        providerReference,
      });

      const acknowledgement =
        await this.googlePlayBillingService.acknowledgeSubscription({
          subscriptionId: order.providerSnapshot.productId,

          purchaseToken,
        });

      const subscriptionLifecycle =
        await this.googlePlaySubscriptionLifecycleService.registerInitialPurchase(
          {
            initialOrderId: order.id,

            userId: order.userId,

            purchaseToken,

            eventTime: new Date(),
          },
        );
      this.proEntitlementRealtime?.notifyUser(
        order.userId,
        'store_subscription_changed',
      );

      const refreshedBalances = await this.walletService.getBalances(
        order.userId,
      );

      return {
        ...completion,

        balances: refreshedBalances,

        googlePlayProcessing: {
          type: 'subscription',

          acknowledged: acknowledgement.acknowledged,

          alreadyAcknowledged: acknowledgement.alreadyAcknowledged,
        },

        subscriptionLifecycle,
      };
    }

    if (
      order.providerSnapshot.productType !== StoreProviderProductType.CONSUMABLE
    ) {
      throw new BadRequestException(
        'This package is not configured as a consumable Google Play product.',
      );
    }

    const verifiedPurchase =
      await this.googlePlayBillingService.verifyOneTimeProduct({
        purchaseToken,
        expectedProductId: order.providerSnapshot.productId,
        expectedOfferId: order.providerSnapshot.offerId,
        expectedObfuscatedAccountId,
      });

    if (
      verifiedPurchase.quantity !== 1 &&
      !this.supportsMultipleQuantity(order)
    ) {
      throw new BadRequestException(
        'This package supports a quantity of exactly one.',
      );
    }

    const providerReference =
      verifiedPurchase.orderId ||
      `google-play:${verifiedPurchase.purchaseTokenHash}`;

    await this.markProviderTransactionVerified({
      order,
      tokenHash: verifiedPurchase.purchaseTokenHash,
      providerTransactionId: providerReference,
      environment: verifiedPurchase.isTestPurchase
        ? StoreProviderEnvironment.SANDBOX
        : StoreProviderEnvironment.PRODUCTION,
      payload: {
        source: 'google_play_developer_api',
        productId: verifiedPurchase.productId,
        orderId: verifiedPurchase.orderId,
        purchaseOptionId: verifiedPurchase.purchaseOptionId,
        offerId: verifiedPurchase.offerId,
        purchaseState: verifiedPurchase.purchaseState,
        acknowledgementState: verifiedPurchase.acknowledgementState,
        consumptionState: verifiedPurchase.consumptionState,
        purchaseCompletionTime: verifiedPurchase.purchaseCompletionTime,
        regionCode: verifiedPurchase.regionCode,
        isTestPurchase: verifiedPurchase.isTestPurchase,
        quantity: verifiedPurchase.quantity,
      },
    });

    const completion = await this.completeOrder({
      userId: params.userId,
      orderId: params.orderId,
      provider: StorePaymentProvider.GOOGLE_PLAY,
      providerReference,
      quantity: verifiedPurchase.quantity,
    });

    const consumption =
      await this.googlePlayBillingService.consumeOneTimeProduct({
        productId: order.providerSnapshot.productId,
        purchaseToken,
      });

    return {
      ...completion,
      googlePlayProcessing: {
        type: 'consumable',
        consumed: consumption.consumed,
        alreadyConsumed: consumption.alreadyConsumed,
      },
    };
  }

  // Only an authenticated, explicitly confirmed redemption may create an
  // order after purchase. Never accept a client-supplied package or price.
  async recoverPackageRedemption(userId: string, dto: VerifyStoreAppStorePurchaseDto) {
    const provider = StorePaymentProvider.APP_STORE;
    const verified = await this.appStoreBillingService.verifyTransaction({
      signedTransactionInfo: dto.signedTransactionInfo,
      expectedTransactionId: dto.transactionId,
      expectedProductId: dto.productId,
      expectedType: null,
    });
    const offer = verified.decoded.offerIdentifier;
    if (!offer || verified.decoded.offerType !== OfferType.OFFER_CODE ||
        !verified.purchaseDate || verified.appAccountToken ||
        verified.originalTransactionId !== verified.transactionId) {
      throw new BadRequestException('Only original, unlinked Apple package codes are eligible.');
    }

    const previous = await this.orderProviderTransactionRepository.findOne({
      where: { provider, providerTransactionId: verified.transactionId },
    });
    let orderId = previous?.orderId;
    if (!orderId) {
      const mapping = await this.providerProductRepository.findOne({
        where: { provider, productId: verified.productId, appleCouponOfferId: offer, isActive: true },
      });
      if (!mapping) throw new BadRequestException('Unknown Apple package offer.');
      const pack = await this.getPublishedPackage(mapping.packageId);
      const code = pack.commerce.couponCode;
      const expected = mapping.productType === StoreProviderProductType.SUBSCRIPTION
        ? Type.AUTO_RENEWABLE_SUBSCRIPTION : Type.CONSUMABLE;
      if (!code || !pack.commerce.couponsEnabled ||
          !this.supportsApplePackageCoupon(pack) || verified.type !== expected ||
          this.requireActiveProviderProduct(pack, provider).id !== mapping.id) {
        throw new BadRequestException('Ineligible Apple package offer.');
      }
      const created = await this.createOrder(userId, {
        packageId: pack.id,
        paymentProvider: provider,
        productId: mapping.productId,
        appleCouponCode: code,
        idempotencyKey: randomUUID(),
      }, offer);
      orderId = created.id;
    }
    const order = await this.getOwnedOrderGraph(userId, orderId);
    if (!order.providerSnapshot.applePackageCoupon ||
        order.providerSnapshot.offerId !== offer ||
        order.providerSnapshot.productId !== verified.productId ||
        order.providerSnapshot.provider !== provider) {
      throw new ConflictException('Transaction does not match the Apple package order.');
    }
    return this.deliverApplePurchase(order, verified, true);
  }

  async verifyAppStorePurchase(params: {
    userId: string;
    orderId: string;
    dto: VerifyStoreAppStorePurchaseDto;
  }) {
    const order = await this.getOwnedOrderGraph(params.userId, params.orderId);

    if (order.providerSnapshot.provider !== StorePaymentProvider.APP_STORE) {
      throw new BadRequestException(
        'This order was not created for the App Store.',
      );
    }

    const productId = params.dto.productId.trim();

    if (productId !== order.providerSnapshot.productId) {
      throw new BadRequestException(
        'App Store product ID does not match the ordered package.',
      );
    }

    if (!this.appStoreBillingService.isRealVerificationEnabled()) {
      this.assertDevelopmentPaymentMode();

      const providerReference = params.dto.transactionId.trim();

      const tokenHash = createHash('sha256')
        .update(params.dto.signedTransactionInfo)
        .digest('hex');

      await this.markProviderTransactionVerified({
        order,

        tokenHash,

        providerTransactionId: providerReference,

        environment: StoreProviderEnvironment.DEVELOPMENT,

        payload: {
          source: 'development_storekit_verifier',

          signedTransactionProvided: true,
        },
      });

      return this.completeOrder({
        userId: params.userId,

        orderId: params.orderId,

        provider: StorePaymentProvider.APP_STORE,

        providerReference,
      });
    }

    const expectedType =
      order.providerSnapshot.productType ===
      StoreProviderProductType.SUBSCRIPTION
        ? Type.AUTO_RENEWABLE_SUBSCRIPTION
        : order.providerSnapshot.productType ===
            StoreProviderProductType.CONSUMABLE
          ? Type.CONSUMABLE
          : Type.NON_CONSUMABLE;

    const codeRedemption = order.providerSnapshot.applePackageCoupon;
    if (codeRedemption && (
      order.providerSnapshot.offerType !== AppStoreCouponOfferType.OFFER_CODE ||
      !order.providerSnapshot.offerId
    )) {
      throw new BadRequestException('Missing Apple package coupon mapping.');
    }

    const verified = await this.appStoreBillingService.verifyTransaction({
      signedTransactionInfo: params.dto.signedTransactionInfo,

      expectedTransactionId: params.dto.transactionId,

      expectedProductId: order.providerSnapshot.productId,

      expectedAppAccountToken: codeRedemption ? null : order.id,

      expectedType,

      expectedOfferId: order.providerSnapshot.offerId,
      expectedOfferType:
        order.providerSnapshot.offerType ===
        AppStoreCouponOfferType.PROMOTIONAL_OFFER
          ? OfferType.PROMOTIONAL_OFFER
          : codeRedemption ? OfferType.OFFER_CODE : null,
      allowMultipleQuantity: this.supportsMultipleQuantity(order),
    });

    if (codeRedemption) {
      // A redemption sheet can omit the token. Never accept a conflicting
      // token or a transaction from before this checkout (allow clock skew).
      const purchasedAt = verified.decoded.purchaseDate;
      if (
        (verified.appAccountToken &&
          verified.appAccountToken.toLowerCase() !== order.id.toLowerCase()) ||
        !purchasedAt || purchasedAt < order.createdAt.getTime() - 60_000
      ) {
        throw new BadRequestException('Apple purchase does not match this checkout.');
      }
    }
    return this.deliverApplePurchase(order, verified);
  }

  private async deliverApplePurchase(
    order: StoreOrder,
    verified: Awaited<ReturnType<AppStoreBillingService['verifyTransaction']>>,
    externalRedemption = false,
  ) {
    if (order.providerSnapshot.applePackageCoupon &&
        order.providerSnapshot.productType === StoreProviderProductType.SUBSCRIPTION &&
        (verified.transactionId !== verified.originalTransactionId || !verified.decoded.expiresDate)) {
      throw new BadRequestException('Expected an initial Apple subscription purchase.');
    }
    const tokenHash = this.appStoreBillingService.hash(verified.originalTransactionId);

    await this.markProviderTransactionVerified({
      order,

      tokenHash,

      providerTransactionId: verified.transactionId,

      environment:
        String(verified.environment) === String(Environment.PRODUCTION)
          ? StoreProviderEnvironment.PRODUCTION
          : StoreProviderEnvironment.SANDBOX,

      payload: {
        source: 'app_store_server_api',

        ...verified.sanitizedPayload,
      },
    });

    const completion = await this.completeOrder({
      userId: order.userId,
      orderId: order.id,

      provider: StorePaymentProvider.APP_STORE,

      providerReference: verified.transactionId,

      quantity: verified.quantity,
    });

    if (
      order.providerSnapshot.productType ===
      StoreProviderProductType.SUBSCRIPTION
    ) {
      const subscriptionLifecycle =
        externalRedemption
          ? await this.syncRecoveredStreak(order, verified.originalTransactionId, verified.environment)
          : await this.appStoreSubscriptionLifecycleService.registerInitialPurchase(
          {
            initialOrderId: order.id,

            userId: order.userId,

            transaction: verified.decoded,
          },
        );
      this.proEntitlementRealtime?.notifyUser(
        order.userId,
        'store_subscription_changed',
      );

      return {
        ...completion,

        appStoreProcessing: {
          type: 'auto_renewable_subscription',

          verified: true,

          finishTransactionOnDevice: true,
        },

        subscriptionLifecycle,
      };
    }

    return {
      ...completion,

      appStoreProcessing: {
        type: order.providerSnapshot.productType,

        verified: true,

        /*
         * Apple StoreKit transactions are finished
         * by Flutter only after this API succeeds.
         */
        finishTransactionOnDevice: true,
      },
    };
  }

  private async syncRecoveredStreak(
    order: StoreOrder,
    original: string,
    environment: Environment | string,
  ) {
    const state = await this.appStoreBillingService.getCurrentSubscriptionState({
      originalTransactionId: original, environment,
    });
    if (state.transaction.originalTransactionId !== original ||
        state.transaction.productId !== order.providerSnapshot.productId) {
      throw new ConflictException('Apple subscription identity mismatch.');
    }
    return this.appStoreSubscriptionLifecycleService.restoreVerifiedSubscription({
      initialOrderId: order.id,
      userId: order.userId,
      transaction: state.transaction,
      renewalInfo: state.renewalInfo,
      appleStatus: state.status,
    });
  }

  // Completed orders are the durable retry queue. A successful subscription
  // sync removes the order from this query, even after a server restart.
  private repairingAppleCoupons = false;

  @Cron('*/5 * * * *', { name: 'recover-apple-package-subscriptions' })
  async repairAppleCouponSubscriptions(): Promise<void> {
    if (this.repairingAppleCoupons || !this.appStoreBillingService.isRealVerificationEnabled()) return;
    this.repairingAppleCoupons = true;
    try {
      const orders = await this.orderRepository.createQueryBuilder('o')
        .innerJoinAndSelect('o.providerSnapshot', 'p')
        .innerJoinAndSelect('o.providerTransaction', 't')
        .innerJoin('o.snapshot', 'pack')
        .leftJoin(StoreSubscription, 'sub', 'sub.initialOrderId = o.id')
        .where('o.status = :completed', { completed: StoreOrderStatus.COMPLETED })
        .andWhere('p.provider = :apple AND p.applePackageCoupon = true', {
          apple: StorePaymentProvider.APP_STORE,
        })
        .andWhere('pack.packageType = :streak AND pack.billingModel = :monthly', {
          streak: StorePackageType.STREAK_FREEZE, monthly: StoreBillingModel.MONTHLY,
        })
        .andWhere('t.verificationStatus = :verified AND sub.id IS NULL', {
          verified: StoreProviderVerificationStatus.VERIFIED,
        })
        .andWhere('t.verifiedAt < :cutoff', { cutoff: new Date(Date.now() - 60_000) })
        .orderBy('RANDOM()')
        .limit(25)
        .getMany();

      for (const order of orders) {
        const tx = order.providerTransaction;
        const original = tx.verificationPayload?.originalTransactionId;
        if (typeof original !== 'string' || !original ||
            this.appStoreBillingService.hash(original) !== tx.tokenHash) continue;
        try {
          await this.syncRecoveredStreak(
            order, original,
            tx.environment === StoreProviderEnvironment.PRODUCTION
              ? Environment.PRODUCTION : Environment.SANDBOX,
          );
          this.proEntitlementRealtime?.notifyUser(order.userId, 'store_subscription_changed');
        } catch {
          this.logger.warn(`Apple subscription recovery will retry order ${order.id}`);
        }
      }
    } finally {
      this.repairingAppleCoupons = false;
    }
  }

  async restoreAppStoreSubscription(params: {
    userId: string;
    dto: RestoreStoreAppStoreSubscriptionDto;
  }) {
    if (!this.appStoreBillingService.isRealVerificationEnabled()) {
      throw new ServiceUnavailableException(
        'Secure App Store restore requires real App Store verification.',
      );
    }

    const verified =
      await this.appStoreBillingService.verifyRestoredSubscription({
        signedTransactionInfo: params.dto.signedTransactionInfo,
        expectedTransactionId: params.dto.transactionId,
        expectedProductId: params.dto.productId,
      });
    const existing =
      await this.appStoreSubscriptionLifecycleService.findByOriginalTransactionId(
        verified.originalTransactionId,
      );

    let initialOrder: StoreOrder;
    let completion: ReturnType<PackageStoreService['buildCompletionResponse']>;

    if (existing) {
      if (existing.userId !== params.userId) {
        const accountHint = await this.buildPurchaseOwnerAccountHint(
          existing.userId,
        );
        throw new ConflictException({
          code: 'APP_STORE_SUBSCRIPTION_LINKED_TO_ANOTHER_USER',
          message: 'This App Store subscription is linked to another account.',
          accountHint,
        });
      }
      initialOrder = await this.getOwnedOrderGraph(
        params.userId,
        existing.initialOrderId,
      );
      completion = this.buildCompletionResponse(
        initialOrder,
        await this.walletService.getBalances(params.userId),
      );
    } else {
      const linkedOrderId =
        params.dto.pendingOrderId?.trim() ||
        (this.isUuid(verified.appAccountToken)
          ? verified.appAccountToken
          : null);

      if (!linkedOrderId) {
        throw new ConflictException(
          'This subscription cannot be securely linked to the signed-in account.',
        );
      }

      // Apple has already verified the signed transaction and its embedded
      // order token. Resolve the original app-account owner before using the
      // normal owner-scoped lookup. This also covers purchases whose lifecycle
      // row was not created because the original verification was interrupted.
      const linkedOrderOwner = await this.orderRepository.findOne({
        where: { id: linkedOrderId },
        select: { id: true, userId: true },
      });
      if (linkedOrderOwner && linkedOrderOwner.userId !== params.userId) {
        const accountHint = await this.buildPurchaseOwnerAccountHint(
          linkedOrderOwner.userId,
        );
        throw new ConflictException({
          code: 'APP_STORE_SUBSCRIPTION_LINKED_TO_ANOTHER_USER',
          message: 'This App Store subscription is linked to another account.',
          accountHint,
        });
      }

      initialOrder = await this.getOwnedOrderGraph(
        params.userId,
        linkedOrderId,
      );

      if (
        initialOrder.providerSnapshot.provider !==
          StorePaymentProvider.APP_STORE ||
        initialOrder.providerSnapshot.productType !==
          StoreProviderProductType.SUBSCRIPTION ||
        initialOrder.providerSnapshot.productId !== verified.productId
      ) {
        throw new BadRequestException(
          'The restored subscription does not match this App Store order.',
        );
      }

      const isOfferCodeRecovery =
        params.dto.pendingOrderId?.trim() === initialOrder.id;
      if (isOfferCodeRecovery) {
        if (
          initialOrder.providerSnapshot.applePackageCoupon ||
          initialOrder.providerSnapshot.offerType !==
            AppStoreCouponOfferType.OFFER_CODE ||
          !initialOrder.providerSnapshot.offerId ||
          verified.decoded.offerType !== OfferType.OFFER_CODE ||
          verified.decoded.offerIdentifier !==
            initialOrder.providerSnapshot.offerId
        ) {
          throw new BadRequestException(
            'The redeemed App Store offer code does not match the validated coupon.',
          );
        }

        await this.markProviderTransactionVerified({
          order: initialOrder,
          tokenHash: this.appStoreBillingService.hash(
            verified.originalTransactionId,
          ),
          providerTransactionId: verified.transactionId,
          environment:
            String(verified.environment) === String(Environment.PRODUCTION)
              ? StoreProviderEnvironment.PRODUCTION
              : StoreProviderEnvironment.SANDBOX,
          payload: {
            source: 'app_store_offer_code_restore',
            ...verified.sanitizedPayload,
          },
        });
        completion = await this.completeOrder({
          userId: params.userId,
          orderId: initialOrder.id,
          provider: StorePaymentProvider.APP_STORE,
          providerReference: verified.transactionId,
        });
      } else {
        if (initialOrder.status !== StoreOrderStatus.COMPLETED) {
          throw new ConflictException(
            'The App Store order is not completed and cannot be restored.',
          );
        }
        completion = this.buildCompletionResponse(
          initialOrder,
          await this.walletService.getBalances(params.userId),
        );
      }
    }

    const current =
      await this.appStoreBillingService.getCurrentSubscriptionState({
        originalTransactionId: verified.originalTransactionId,
        environment: verified.environment,
      });

    if (
      current.transaction.originalTransactionId !==
        verified.originalTransactionId ||
      current.transaction.productId !== initialOrder.providerSnapshot.productId
    ) {
      throw new ConflictException(
        'The current App Store subscription state does not match the restored order.',
      );
    }

    const subscriptionLifecycle =
      await this.appStoreSubscriptionLifecycleService.restoreVerifiedSubscription(
        {
          userId: params.userId,
          initialOrderId: existing ? null : initialOrder.id,
          transaction: current.transaction,
          renewalInfo: current.renewalInfo,
          appleStatus: current.status,
        },
      );

    this.logger.log(
      `Restored App Store subscription for user ${params.userId} and product ${verified.productId}.`,
    );

    return {
      ...completion,
      restored: true,
      appStoreProcessing: {
        type: 'auto_renewable_subscription',
        verified: true,
        finishTransactionOnDevice: true,
      },
      subscriptionLifecycle,
    };
  }

  private async buildPurchaseOwnerAccountHint(userId: string): Promise<{
    maskedName: string | null;
    signInMethods: string[];
  }> {
    const [user, socialAccounts] = await Promise.all([
      this.dataSource.getRepository(User).findOne({
        where: { id: userId },
        select: { fullName: true, email: true, phone: true },
      }),
      this.dataSource.getRepository(UserSocialAccount).find({
        where: { userId },
        select: { provider: true },
      }),
    ]);

    const socialMethods = socialAccounts.map((account) => account.provider);
    const signInMethods = Array.from(
      new Set<string>([
        ...socialMethods,
        ...(user?.email ? ['email'] : []),
        ...(user?.phone ? ['phone'] : []),
      ]),
    ).sort((left, right) => {
      const priority: Record<string, number> = {
        [SocialAuthProvider.APPLE]: 0,
        [SocialAuthProvider.GOOGLE]: 1,
        [SocialAuthProvider.FACEBOOK]: 2,
        email: 3,
        phone: 4,
      };
      return (priority[left] ?? 99) - (priority[right] ?? 99);
    });

    return {
      maskedName: this.maskAccountName(user?.fullName ?? null),
      signInMethods,
    };
  }

  private maskAccountName(value: string | null): string | null {
    const words = value?.trim().split(/\s+/).filter(Boolean) ?? [];
    if (words.length === 0) return null;

    return words
      .slice(0, 3)
      .map((word) => `${Array.from(word)[0]}***`)
      .join(' ');
  }

  // =========================================================
  // User order APIs
  // =========================================================

  async findOwnedOrderById(userId: string, orderId: string) {
    const order = await this.getOwnedOrderGraph(userId, orderId);

    return this.mapOrder(order);
  }

  async findPurchaseHistory(userId: string, query: StoreOrderHistoryQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;

    const category = query.category ?? PurchaseHistoryCategory.ALL;

    const sortBy = query.sortBy ?? PurchaseHistorySortBy.PURCHASED_AT;

    const sortOrder = query.sortOrder ?? StoreSortOrder.DESC;

    const [storeOrders, rawCourseOrders] = await Promise.all([
      this.orderRepository.find({
        where: {
          userId,
        },
        relations: ['snapshot', 'pricing', 'payment'],
      }),

      this.courseOrderRepository.find({
        where: {
          userId,
        },
      }),
    ]);

    const storeItems = storeOrders.map((order) => ({
      id: order.id,

      orderNumber: order.orderNumber,

      category: this.getPackageHistoryCategory(order.snapshot.packageType),

      name: order.snapshot.packageName,

      status: order.status,

      paymentProvider: order.payment.provider,

      currency: order.pricing.paymentCurrency,

      amount: order.pricing.paymentAmount,

      amountEur: order.pricing.totalAmountEur,

      purchasedAt: order.payment.paidAt ?? order.createdAt,

      iconType: order.snapshot.packageType,

      source: 'package_store' as const,
    }));

    const courseItems = rawCourseOrders.map((rawOrder) => {
      const order = rawOrder as unknown as CourseHistoryRecord;

      const amountEur =
        order.payableAmountEur ?? order.totalAmountEur ?? '0.00';

      const paymentAmount = order.paymentAmount ?? amountEur;

      return {
        id: order.id,

        orderNumber: order.orderNumber,

        category: PurchaseHistoryCategory.COURSE,

        name:
          order.courseTitleSnapshot ??
          order.courseNameSnapshot ??
          'Course Purchase',

        status: this.mapExternalOrderStatus(order.status),

        paymentProvider: order.paymentProvider ?? null,

        currency: order.paymentCurrency ?? CommerceCurrency.EUR,

        amount: paymentAmount,

        amountEur,

        purchasedAt: order.paidAt ?? order.createdAt,

        iconType: 'course',

        source: 'course_commerce' as const,
      };
    });

    let filtered = [...storeItems, ...courseItems];

    if (!query.includeUnfinished) {
      filtered = filtered.filter((item) =>
        [StoreOrderStatus.COMPLETED, StoreOrderStatus.REFUNDED].includes(
          item.status,
        ),
      );
    }

    if (query.status) {
      filtered = filtered.filter((item) => item.status === query.status);
    }

    if (query.paymentProvider) {
      filtered = filtered.filter(
        (item) => item.paymentProvider === query.paymentProvider,
      );
    }

    if (query.search?.trim()) {
      const search = query.search.trim().toLowerCase();

      filtered = filtered.filter(
        (item) =>
          item.name.toLowerCase().includes(search) ||
          item.orderNumber.toLowerCase().includes(search),
      );
    }

    if (query.dateFrom) {
      const dateFrom = new Date(query.dateFrom);

      filtered = filtered.filter(
        (item) => new Date(item.purchasedAt) >= dateFrom,
      );
    }

    if (query.dateTo) {
      const dateTo = new Date(query.dateTo);

      dateTo.setUTCHours(23, 59, 59, 999);

      filtered = filtered.filter(
        (item) => new Date(item.purchasedAt) <= dateTo,
      );
    }

    const counts = {
      all: filtered.length,

      course: filtered.filter(
        (item) => item.category === PurchaseHistoryCategory.COURSE,
      ).length,

      aiRefill: filtered.filter(
        (item) => item.category === PurchaseHistoryCategory.AI_REFILL,
      ).length,

      streakFreeze: filtered.filter(
        (item) => item.category === PurchaseHistoryCategory.STREAK_FREEZE,
      ).length,

      cvCredit: filtered.filter(
        (item) => item.category === PurchaseHistoryCategory.CV_CREDIT,
      ).length,
    };

    if (category !== PurchaseHistoryCategory.ALL) {
      filtered = filtered.filter((item) => item.category === category);
    }

    filtered.sort((left, right) => {
      let comparison = 0;

      if (sortBy === PurchaseHistorySortBy.PURCHASED_AT) {
        comparison =
          new Date(left.purchasedAt).getTime() -
          new Date(right.purchasedAt).getTime();
      }

      if (sortBy === PurchaseHistorySortBy.AMOUNT) {
        comparison = Number(left.amountEur) - Number(right.amountEur);
      }

      if (sortBy === PurchaseHistorySortBy.NAME) {
        comparison = left.name.localeCompare(right.name);
      }

      return sortOrder === StoreSortOrder.ASC ? comparison : -comparison;
    });

    const total = filtered.length;
    const offset = (page - 1) * limit;

    const items = filtered.slice(offset, offset + limit).map((item) => ({
      ...item,

      formattedAmount: this.formatCurrencyAmount(item.amount, item.currency),
    }));

    return {
      items,
      filters: counts,

      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getOwnedInvoice(userId: string, orderId: string) {
    const order = await this.getOwnedOrderGraph(userId, orderId);

    if (
      order.status !== StoreOrderStatus.COMPLETED &&
      order.status !== StoreOrderStatus.REFUNDED
    ) {
      throw new BadRequestException(
        'An invoice is only available for a completed or refunded order.',
      );
    }

    return this.packageStoreInvoiceService.buildInvoice(order);
  }

  async getAdminInvoice(orderId: string) {
    const order = await this.getOrderGraph(orderId);

    if (
      order.status !== StoreOrderStatus.COMPLETED &&
      order.status !== StoreOrderStatus.REFUNDED
    ) {
      throw new BadRequestException(
        'An invoice is only available for a completed or refunded order.',
      );
    }

    return this.packageStoreInvoiceService.buildInvoice(order);
  }

  // =========================================================
  // Admin orders
  // =========================================================

  async findAdminOrders(query: AdminStoreOrderQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;

    const queryBuilder = this.buildAdminOrderQuery(query);

    const [items, total] = await queryBuilder
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return {
      items: items.map((item) => this.mapOrder(item)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async exportOrdersCsv(query: AdminStoreOrderQueryDto): Promise<string> {
    const orders = await this.buildAdminOrderQuery(query).getMany();

    const header = [
      'Order ID',
      'Order Number',
      'Customer Name',
      'Customer Email',
      'Package Name',
      'Package Type',
      'Billing Model',
      'Payment Provider',
      'Currency',
      'Amount Paid',
      'Amount EUR',
      'Coupon Code',
      'Discount Percentage',
      'Status',
      'Order Date',
      'Paid Date',
      'Refunded Date',
    ];

    const rows = orders.map((order) => {
      const user = order.user as unknown as {
        firstName?: string;
        lastName?: string;
        name?: string;
        email?: string;
      };

      const customerName =
        user?.name ||
        [user?.firstName, user?.lastName].filter(Boolean).join(' ') ||
        '';

      return [
        order.id,
        order.orderNumber,
        customerName,
        user?.email ?? '',
        order.snapshot.packageName,
        order.snapshot.packageType,
        order.snapshot.billingModel,
        order.payment.provider,
        order.pricing.paymentCurrency,
        order.pricing.paymentAmount,
        order.pricing.totalAmountEur,
        order.pricing.couponCode ?? '',
        order.pricing.discountPercentage,
        order.status,
        order.createdAt.toISOString(),
        order.payment.paidAt?.toISOString() ?? '',
        order.payment.refundedAt?.toISOString() ?? '',
      ];
    });

    const csvLines = [
      header.map((value) => this.escapeCsvCell(value)).join(','),
      ...rows.map((row) =>
        row.map((value) => this.escapeCsvCell(value)).join(','),
      ),
    ];

    // UTF-8 BOM lets Excel display Unicode text correctly.
    return `\uFEFF${csvLines.join('\r\n')}`;
  }

  private buildAdminOrderQuery(
    query: AdminStoreOrderQueryDto,
  ): SelectQueryBuilder<StoreOrder> {
    const sortBy = query.sortBy ?? 'createdAt';
    const sortOrder = query.sortOrder ?? StoreSortOrder.DESC;

    const sortMap: Record<
      NonNullable<AdminStoreOrderQueryDto['sortBy']>,
      string
    > = {
      createdAt: 'storeOrder.createdAt',
      totalAmountEur: 'pricing.totalAmountEur',
      orderNumber: 'storeOrder.orderNumber',
    };

    const queryBuilder = this.orderRepository
      .createQueryBuilder('storeOrder')
      .leftJoinAndSelect('storeOrder.snapshot', 'snapshot')
      .leftJoinAndSelect('storeOrder.providerSnapshot', 'providerSnapshot')
      .leftJoinAndSelect(
        'storeOrder.providerTransaction',
        'providerTransaction',
      )
      .leftJoinAndSelect('storeOrder.pricing', 'pricing')
      .leftJoinAndSelect('storeOrder.payment', 'payment')
      .leftJoinAndSelect('storeOrder.reversal', 'reversal')
      .leftJoinAndSelect('storeOrder.user', 'user')
      .orderBy(sortMap[sortBy], sortOrder)
      .addOrderBy('storeOrder.id', 'ASC');

    if (query.search?.trim()) {
      queryBuilder.andWhere(
        `(
        storeOrder.orderNumber ILIKE :search
        OR snapshot.packageName ILIKE :search
        OR user.email ILIKE :search
        OR user.fulltName ILIKE :search
      )`,
        {
          search: `%${query.search.trim()}%`,
        },
      );
    }

    if (query.packageType) {
      queryBuilder.andWhere('snapshot.packageType = :packageType', {
        packageType: query.packageType,
      });
    }

    if (query.status) {
      queryBuilder.andWhere('storeOrder.status = :status', {
        status: query.status,
      });
    }

    if (query.paymentProvider) {
      queryBuilder.andWhere('payment.provider = :paymentProvider', {
        paymentProvider: query.paymentProvider,
      });
    }

    if (query.dateFrom) {
      queryBuilder.andWhere('storeOrder.createdAt >= :dateFrom', {
        dateFrom: new Date(query.dateFrom),
      });
    }

    if (query.dateTo) {
      const dateTo = new Date(query.dateTo);

      dateTo.setUTCHours(23, 59, 59, 999);

      queryBuilder.andWhere('storeOrder.createdAt <= :dateTo', {
        dateTo,
      });
    }

    return queryBuilder;
  }

  private escapeCsvCell(
    value: string | number | boolean | null | undefined,
  ): string {
    if (value === null || value === undefined) {
      return '""';
    }

    const normalized = String(value).replace(/"/g, '""');

    return `"${normalized}"`;
  }

  async findAdminOrderById(orderId: string) {
    const order = await this.getOrderGraph(orderId);

    return this.mapOrder(order);
  }

  async refundGooglePlayOrder(params: {
    orderId: string;
    adminUserId: string;
    dto: RefundStoreOrderDto;
  }) {
    if (!this.googlePlayBillingService.isRealVerificationEnabled()) {
      throw new BadRequestException(
        'Real Google Play verification must be enabled before issuing a real refund.',
      );
    }

    const prepared = await this.preparePackageRefundOperation({
      orderId: params.orderId,
      adminUserId: params.adminUserId,
      reason: params.dto.reason,
    });

    if (prepared.operation.status === ProviderRefundStatus.COMPLETED) {
      return {
        message: 'Google Play package refund was already completed.',

        refundOperation: this.mapRefundOperation(prepared.operation),

        order: await this.findAdminOrderById(params.orderId),
      };
    }

    if (prepared.shouldCallProvider) {
      try {
        await this.googlePlayBillingService.refundOrder({
          orderId: prepared.operation.providerOrderId,
          revoke: true,
        });

        await this.markPackageRefundProviderCompleted(prepared.operation.id);
      } catch (error) {
        await this.markPackageRefundFailure({
          operationId: prepared.operation.id,
          error,
          preserveProviderCompleted: false,
        });
        await this.walletService.releaseExamRefundHold(params.orderId);

        throw error;
      }
    }

    try {
      await this.applyPackageRefundLocally({
        orderId: params.orderId,
        operationId: prepared.operation.id,
        reason: params.dto.reason,
      });
    } catch (error) {
      await this.markPackageRefundFailure({
        operationId: prepared.operation.id,
        error,
        preserveProviderCompleted: true,
      });

      throw error;
    }

    const operation = await this.refundOperationRepository.findOne({
      where: {
        id: prepared.operation.id,
      },
    });

    if (!operation) {
      throw new NotFoundException('Refund operation not found.');
    }

    return {
      message: 'Google Play package refund completed successfully.',

      refundOperation: this.mapRefundOperation(operation),

      order: await this.findAdminOrderById(params.orderId),
    };
  }

  async demoRefund(orderId: string, dto?: RefundStoreOrderDto) {
    this.assertDemoMode();

    await this.dataSource.transaction(async (manager) => {
      const order = await this.getOrderGraphWithManager(manager, orderId);

      if (order.status === StoreOrderStatus.REFUNDED) {
        throw new ConflictException('Package order was already refunded.');
      }

      if (order.status !== StoreOrderStatus.COMPLETED) {
        throw new BadRequestException('Only completed orders can be refunded.');
      }

      if (isExamCreditType(order.snapshot.packageType)) {
        await this.walletService.holdExamCreditsForRefund(
          order.id,
          order.snapshot.packageType,
          manager,
        );
      }

      await this.walletService.reverseOrder(order, manager);

      order.status = StoreOrderStatus.REFUNDED;

      order.payment.refundedAt = new Date();

      order.payment.refundReason = dto?.reason?.trim() || 'Demo refund';

      await manager.getRepository(StoreOrder).save(order);

      await manager.getRepository(StoreOrderPayment).save(order.payment);

      await this.addTimelineEvent(
        manager,
        order.id,

        StoreTimelineEventType.REFUND_PROCESSED,

        'Demo refund processed',

        order.payment.refundReason,

        {
          reversedVoiceMinutes: order.reversal.reversedVoiceMinutes,

          reversedTextTokens: order.reversal.reversedTextTokens,

          reversedFreezeCount: order.reversal.reversedFreezeCount,

          reversedCvCredits: order.reversal.reversedCvCredits,
        },
      );
    });

    return this.findAdminOrderById(orderId);
  }

  // Compatibility aliases
  async findOrders(query: AdminStoreOrderQueryDto) {
    return this.findAdminOrders(query);
  }

  async findOrderById(orderId: string) {
    return this.findAdminOrderById(orderId);
  }

  async applyGooglePlayVoidedPurchase(params: {
    internalOrderId: string;
    providerOrderId: string;
    purchaseTokenHash: string;
    eventTime: Date;
  }) {
    const operation = await this.dataSource.transaction(async (manager) => {
      const operationRepository = manager.getRepository(
        ProviderRefundOperation,
      );

      const order = await this.getOrderGraphWithManager(
        manager,
        params.internalOrderId,
      );

      if (
        order.payment.provider !== StorePaymentProvider.GOOGLE_PLAY ||
        order.providerSnapshot.provider !== StorePaymentProvider.GOOGLE_PLAY
      ) {
        throw new BadRequestException(
          'The package order is not a Google Play order.',
        );
      }

      const tokenMatches =
        order.providerTransaction.tokenHash === params.purchaseTokenHash;

      const orderMatches =
        order.providerTransaction.providerTransactionId ===
        params.providerOrderId;

      if (!tokenMatches && !orderMatches) {
        throw new ConflictException(
          'Voided purchase does not match the package order.',
        );
      }

      let operation = await operationRepository.findOne({
        where: {
          orderDomain: BillingOrderDomain.PACKAGE_STORE,

          internalOrderId: order.id,

          provider: BillingPaymentProvider.GOOGLE_PLAY,
        },

        lock: {
          mode: 'pessimistic_write',
        },
      });

      if (!operation) {
        operation = operationRepository.create({
          orderDomain: BillingOrderDomain.PACKAGE_STORE,

          internalOrderId: order.id,

          provider: BillingPaymentProvider.GOOGLE_PLAY,

          providerOrderId: params.providerOrderId,

          status: ProviderRefundStatus.PROVIDER_COMPLETED,

          source: ProviderRefundSource.GOOGLE_RTDN,

          revoke: true,

          reason: 'Google Play voided the purchase.',

          requestedByAdminId: null,

          providerCompletedAt: params.eventTime,

          completedAt: null,

          failureCode: null,

          failureMessage: null,
        });
      } else if (operation.status !== ProviderRefundStatus.COMPLETED) {
        operation.status = ProviderRefundStatus.PROVIDER_COMPLETED;

        operation.source = ProviderRefundSource.GOOGLE_RTDN;

        operation.revoke = true;

        operation.providerCompletedAt =
          operation.providerCompletedAt ?? params.eventTime;

        operation.failureCode = null;

        operation.failureMessage = null;
      }

      return operationRepository.save(operation);
    });

    if (operation.status !== ProviderRefundStatus.COMPLETED) {
      await this.applyPackageRefundLocally({
        orderId: params.internalOrderId,

        operationId: operation.id,

        reason: 'Google Play voided the purchase.',
      });
    }

    const updatedOperation = await this.refundOperationRepository.findOne({
      where: {
        id: operation.id,
      },
    });

    if (!updatedOperation) {
      throw new NotFoundException('Refund operation not found.');
    }

    return {
      message: 'Google Play voided purchase was applied successfully.',

      refundOperation: this.mapRefundOperation(updatedOperation),

      order: await this.findAdminOrderById(params.internalOrderId),
    };
  }

  /**
   * Google refunded some units of a multi-unit purchase. Returns false when
   * the refund was not partial, so the caller handles it as before.
   */
  async applyGooglePlayPartialRefund(params: {
    internalOrderId: string;
    purchaseToken: string;
    providerOrderId: string;
  }): Promise<boolean> {
    const current = await this.orderRepository.findOne({
      where: { id: params.internalOrderId },
      relations: ['snapshot', 'providerSnapshot'],
    });

    if (!current || current.snapshot.quantity <= 1) {
      return false;
    }

    const remaining = await this.googlePlayBillingService.getUnrefundedQuantity(
      {
        productId: current.providerSnapshot.productId,
        purchaseToken: params.purchaseToken,
      },
    );

    if (remaining <= 0) {
      return false;
    }

    await this.dataSource.transaction(async (manager) => {
      const order = await this.getOrderGraphWithManager(
        manager,
        params.internalOrderId,
      );

      if (order.status !== StoreOrderStatus.COMPLETED) {
        return;
      }

      const unitsBefore =
        order.snapshot.quantity - order.reversal.refundedQuantity;

      // Google can report the same refund more than once.
      if (remaining >= unitsBefore) {
        return;
      }

      const refundedUnits = unitsBefore - remaining;

      const { packageType } = order.snapshot;
      const reversedCount = isExamCreditType(packageType)
        ? await this.walletService.reverseExamCreditUnits(
            order,
            packageType,
            refundedUnits,
            manager,
          )
        : await this.walletService.reverseFreezeUnits(
            order,
            refundedUnits,
            manager,
          );

      this.scaleOrderPricing(order, remaining, unitsBefore);

      await manager.getRepository(StoreOrderPricing).save(order.pricing);

      await this.addTimelineEvent(
        manager,
        order.id,
        StoreTimelineEventType.REFUND_PROCESSED,
        'Google Play partial refund processed',
        `${refundedUnits} of ${order.snapshot.quantity} units were refunded.`,
        {
          providerOrderId: params.providerOrderId,
          refundedUnits,
          remainingUnits: remaining,
          [isExamCreditType(packageType)
            ? EXAM_CREDITS[packageType].reversedCountKey
            : 'reversedFreezeCount']: reversedCount,
        },
      );
    });

    return true;
  }

  // =========================================================
  // Internal order processing
  // =========================================================

  private async preparePackageRefundOperation(params: {
    orderId: string;
    adminUserId: string;
    reason?: string;
  }): Promise<{
    operation: ProviderRefundOperation;
    shouldCallProvider: boolean;
  }> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtext($1)::bigint)',
        [`package-refund:${params.orderId}`],
      );

      const operationRepository = manager.getRepository(
        ProviderRefundOperation,
      );

      const order = await this.getOrderGraphWithManager(
        manager,
        params.orderId,
      );

      if (
        order.providerSnapshot.provider !== StorePaymentProvider.GOOGLE_PLAY ||
        order.payment.provider !== StorePaymentProvider.GOOGLE_PLAY
      ) {
        throw new BadRequestException(
          'Only Google Play package orders can use this refund endpoint.',
        );
      }

      if (
        order.providerTransaction.verificationStatus !==
        StoreProviderVerificationStatus.VERIFIED
      ) {
        throw new BadRequestException(
          'The Google Play transaction has not been verified.',
        );
      }

      const providerOrderId =
        order.providerTransaction.providerTransactionId?.trim();

      if (!providerOrderId || providerOrderId.startsWith('google-play:')) {
        throw new ConflictException(
          'The verified transaction does not contain a refundable Google Play order ID.',
        );
      }

      let operation = await operationRepository.findOne({
        where: {
          orderDomain: BillingOrderDomain.PACKAGE_STORE,

          internalOrderId: order.id,

          provider: BillingPaymentProvider.GOOGLE_PLAY,
        },

        lock: {
          mode: 'pessimistic_write',
        },
      });

      if (order.status === StoreOrderStatus.REFUNDED) {
        if (operation?.status === ProviderRefundStatus.COMPLETED) {
          return {
            operation,
            shouldCallProvider: false,
          };
        }

        throw new ConflictException(
          'The package order was already refunded outside this refund operation.',
        );
      }

      if (order.status !== StoreOrderStatus.COMPLETED) {
        throw new BadRequestException(
          'Only a completed package order can be refunded.',
        );
      }

      if (
        isExamCreditType(order.snapshot.packageType) &&
        (!operation || operation.status === ProviderRefundStatus.FAILED)
      ) {
        await this.walletService.holdExamCreditsForRefund(
          order.id,
          order.snapshot.packageType,
          manager,
        );
      }

      if (!operation) {
        operation = operationRepository.create({
          orderDomain: BillingOrderDomain.PACKAGE_STORE,

          internalOrderId: order.id,

          provider: BillingPaymentProvider.GOOGLE_PLAY,

          providerOrderId,

          status: ProviderRefundStatus.PROCESSING,

          source: ProviderRefundSource.ADMIN,

          revoke: true,

          reason: params.reason?.trim() || null,

          requestedByAdminId: params.adminUserId,

          providerCompletedAt: null,
          completedAt: null,

          failureCode: null,
          failureMessage: null,
        });

        operation = await operationRepository.save(operation);

        return {
          operation,
          shouldCallProvider: true,
        };
      }

      if (operation.providerOrderId !== providerOrderId) {
        throw new ConflictException(
          'The stored refund operation references another Google Play order.',
        );
      }

      if (operation.status === ProviderRefundStatus.COMPLETED) {
        return {
          operation,
          shouldCallProvider: false,
        };
      }

      if (operation.status === ProviderRefundStatus.PROVIDER_COMPLETED) {
        return {
          operation,
          shouldCallProvider: false,
        };
      }

      if (operation.status === ProviderRefundStatus.PROCESSING) {
        throw new ConflictException(
          'A refund request for this package order is already processing.',
        );
      }

      operation.status = ProviderRefundStatus.PROCESSING;

      operation.reason = params.reason?.trim() || operation.reason;

      operation.requestedByAdminId = params.adminUserId;

      operation.failureCode = null;
      operation.failureMessage = null;

      operation = await operationRepository.save(operation);

      return {
        operation,
        shouldCallProvider: true,
      };
    });
  }

  private async markPackageRefundProviderCompleted(
    operationId: string,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(ProviderRefundOperation);

      const operation = await repository.findOne({
        where: {
          id: operationId,
        },

        lock: {
          mode: 'pessimistic_write',
        },
      });

      if (!operation) {
        throw new NotFoundException('Refund operation not found.');
      }

      if (operation.status === ProviderRefundStatus.COMPLETED) {
        return;
      }

      operation.status = ProviderRefundStatus.PROVIDER_COMPLETED;

      operation.providerCompletedAt = new Date();

      operation.failureCode = null;
      operation.failureMessage = null;

      await repository.save(operation);
    });
  }

  private async applyPackageRefundLocally(params: {
    orderId: string;
    operationId: string;
    reason?: string;
  }): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const operationRepository = manager.getRepository(
        ProviderRefundOperation,
      );

      const operation = await operationRepository.findOne({
        where: {
          id: params.operationId,
        },

        lock: {
          mode: 'pessimistic_write',
        },
      });

      if (!operation) {
        throw new NotFoundException('Refund operation not found.');
      }

      if (
        operation.status !== ProviderRefundStatus.PROVIDER_COMPLETED &&
        operation.status !== ProviderRefundStatus.COMPLETED
      ) {
        throw new ConflictException(
          'Google Play has not completed the refund.',
        );
      }

      const order = await this.getOrderGraphWithManager(
        manager,
        params.orderId,
      );

      if (order.status !== StoreOrderStatus.REFUNDED) {
        if (order.status !== StoreOrderStatus.COMPLETED) {
          throw new BadRequestException(
            'Only a completed package order can be refunded.',
          );
        }

        /*
         * Google refunds the money, but the developer must
         * handle already consumed in-app resources locally.
         */
        await this.walletService.reverseOrder(order, manager);

        const now = new Date();

        order.status = StoreOrderStatus.REFUNDED;

        order.payment.refundedAt = now;

        order.payment.refundReason =
          params.reason?.trim() || operation.reason || null;

        await manager.getRepository(StoreOrder).save(order);

        await manager.getRepository(StoreOrderPayment).save(order.payment);

        await this.addTimelineEvent(
          manager,
          order.id,

          StoreTimelineEventType.REFUND_PROCESSED,

          'Google Play refund processed',

          order.payment.refundReason ||
            'The order was refunded and revoked through Google Play.',

          {
            refundOperationId: operation.id,

            providerOrderId: operation.providerOrderId,

            revoke: operation.revoke,

            reversedVoiceMinutes: order.reversal.reversedVoiceMinutes,

            reversedTextTokens: order.reversal.reversedTextTokens,

            reversedFreezeCount: order.reversal.reversedFreezeCount,

            reversedCvCredits: order.reversal.reversedCvCredits,
          },
        );
      }

      operation.status = ProviderRefundStatus.COMPLETED;

      operation.completedAt = operation.completedAt ?? new Date();

      operation.failureCode = null;
      operation.failureMessage = null;

      await operationRepository.save(operation);
    });
  }

  private async markPackageRefundFailure(params: {
    operationId: string;
    error: unknown;
    preserveProviderCompleted: boolean;
  }): Promise<void> {
    const normalized = this.normalizeProviderRefundError(params.error);

    await this.refundOperationRepository.update(
      {
        id: params.operationId,
      },
      {
        status: params.preserveProviderCompleted
          ? ProviderRefundStatus.PROVIDER_COMPLETED
          : ProviderRefundStatus.FAILED,

        failureCode: normalized.code,
        failureMessage: normalized.message,
      },
    );
  }

  private normalizeProviderRefundError(error: unknown): {
    code: string;
    message: string;
  } {
    if (error instanceof Error) {
      return {
        code: error.name.slice(0, 80),
        message: error.message.slice(0, 500),
      };
    }

    return {
      code: 'UNKNOWN_REFUND_ERROR',
      message: 'Unknown refund error.',
    };
  }

  private mapRefundOperation(operation: ProviderRefundOperation) {
    return {
      id: operation.id,

      orderDomain: operation.orderDomain,

      internalOrderId: operation.internalOrderId,

      provider: operation.provider,

      providerOrderId: operation.providerOrderId,

      status: operation.status,

      source: operation.source,

      revoke: operation.revoke,

      reason: operation.reason,

      requestedByAdminId: operation.requestedByAdminId,

      providerCompletedAt: operation.providerCompletedAt,

      completedAt: operation.completedAt,

      failureCode: operation.failureCode,

      failureMessage: operation.failureMessage,

      createdAt: operation.createdAt,

      updatedAt: operation.updatedAt,
    };
  }

  private async markProviderTransactionVerified(params: {
    order: StoreOrder;
    tokenHash: string | null;
    providerTransactionId: string;
    environment: StoreProviderEnvironment;
    payload: Record<string, unknown>;
  }) {
    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(StoreOrderProviderTransaction);

      const transaction = await repository.findOne({
        where: {
          orderId: params.order.id,
        },
        lock: {
          mode: 'pessimistic_write',
        },
      });

      if (!transaction) {
        throw new ConflictException(
          'The store order is missing its provider transaction record.',
        );
      }

      if (transaction.provider !== params.order.providerSnapshot.provider) {
        throw new ConflictException(
          'The provider transaction does not match the order provider.',
        );
      }

      if (transaction.productId !== params.order.providerSnapshot.productId) {
        throw new ConflictException(
          'The provider transaction product does not match the order.',
        );
      }

      await this.lockProviderTransactionIdentity(
        manager,
        transaction.provider,
        params.providerTransactionId,
        params.tokenHash,
      );

      await this.assertTransactionNotUsedByCourse(
        transaction.provider,
        params.providerTransactionId,
        params.tokenHash,
        manager,
      );

      const duplicateQuery = repository
        .createQueryBuilder('providerTransaction')
        .where('providerTransaction.provider = :provider', {
          provider: transaction.provider,
        })
        .andWhere('providerTransaction.id != :transactionId', {
          transactionId: transaction.id,
        })
        .andWhere(
          `(
          providerTransaction.providerTransactionId = :providerTransactionId
          ${
            params.tokenHash
              ? 'OR providerTransaction.tokenHash = :tokenHash'
              : ''
          }
        )`,
          {
            providerTransactionId: params.providerTransactionId,
            ...(params.tokenHash
              ? {
                  tokenHash: params.tokenHash,
                }
              : {}),
          },
        );

      const duplicate = await duplicateQuery.getOne();

      if (duplicate) {
        throw new ConflictException(
          'This store transaction has already been assigned to another order.',
        );
      }

      if (
        transaction.verificationStatus ===
        StoreProviderVerificationStatus.VERIFIED
      ) {
        const sameTransaction =
          transaction.providerTransactionId === params.providerTransactionId &&
          transaction.tokenHash === params.tokenHash;

        if (!sameTransaction) {
          throw new ConflictException(
            'This package order was already verified using another store transaction.',
          );
        }

        return;
      }

      transaction.tokenHash = params.tokenHash;
      transaction.providerTransactionId = params.providerTransactionId;
      transaction.environment = params.environment;
      transaction.verificationStatus = StoreProviderVerificationStatus.VERIFIED;
      transaction.verifiedAt = new Date();
      transaction.verificationPayload = params.payload;

      await repository.save(transaction);
    });
  }

  /** Streak Freezes and exam credits can be bought several at once. */
  private supportsMultipleQuantity(order: StoreOrder): boolean {
    if (isExamCreditType(order.snapshot.packageType)) {
      return true;
    }

    return (
      order.snapshot.packageType === StorePackageType.STREAK_FREEZE &&
      order.snapshot.streakProtectionMode !==
        StreakProtectionMode.MONTHLY_UNLIMITED &&
      order.providerSnapshot.productType === StoreProviderProductType.CONSUMABLE
    );
  }

  /** Orders are created for one unit; the store decides how many were paid. */
  private async applyPurchasedQuantity(
    order: StoreOrder,
    quantity: number,
    manager: EntityManager,
  ): Promise<void> {
    order.snapshot.quantity = quantity;

    const { packageType } = order.snapshot;
    if (isExamCreditType(packageType)) {
      const { countColumn } = EXAM_CREDITS[packageType];
      order.snapshot[countColumn] =
        (order.snapshot[countColumn] ?? 0) * quantity;
    } else {
      order.snapshot.freezeCount = (order.snapshot.freezeCount ?? 0) * quantity;
    }

    this.scaleOrderPricing(order, quantity, 1);

    await manager.getRepository(StoreOrderPackageSnapshot).save(order.snapshot);
    await manager.getRepository(StoreOrderPricing).save(order.pricing);
  }

  private scaleOrderPricing(
    order: StoreOrder,
    numerator: number,
    denominator: number,
  ): void {
    const scale = (amount: string) =>
      this.formatMoney(
        Math.round(
          (this.parseMoney(amount, 'Order amount') * numerator) / denominator,
        ),
      );

    const { pricing } = order;

    pricing.basePriceEur = scale(pricing.basePriceEur);
    pricing.discountAmountEur = scale(pricing.discountAmountEur);
    pricing.totalAmountEur = scale(pricing.totalAmountEur);
    pricing.paymentAmount = scale(pricing.paymentAmount);
  }

  private async completeOrder(params: {
    userId: string;
    orderId: string;
    provider: StorePaymentProvider;
    providerReference: string;
    quantity?: number;
  }) {
    return this.dataSource.transaction(async (manager) => {
      const order = await this.getOrderGraphWithManager(
        manager,
        params.orderId,
        params.userId,
      );

      if (order.payment.provider !== params.provider) {
        throw new BadRequestException(
          'Payment provider does not match the order.',
        );
      }

      if (order.providerSnapshot.provider !== params.provider) {
        throw new BadRequestException(
          'The provider product snapshot does not match the order.',
        );
      }

      if (order.providerTransaction.provider !== params.provider) {
        throw new BadRequestException(
          'The provider transaction does not match the order.',
        );
      }

      if (
        order.providerTransaction.verificationStatus !==
        StoreProviderVerificationStatus.VERIFIED
      ) {
        throw new BadRequestException(
          'The store transaction has not been verified.',
        );
      }

      if (
        order.providerTransaction.providerTransactionId !==
        params.providerReference
      ) {
        throw new BadRequestException(
          'The verified transaction reference does not match the payment.',
        );
      }

      if (order.status === StoreOrderStatus.COMPLETED) {
        if (order.payment.providerReference !== params.providerReference) {
          throw new ConflictException(
            'The completed package order uses another payment reference.',
          );
        }

        const balances = await this.walletService.getBalancesWithManager(
          order.userId,
          manager,
        );

        return this.buildCompletionResponse(order, balances);
      }

      const recoverableStatuses: StoreOrderStatus[] = [
        StoreOrderStatus.PENDING,
        StoreOrderStatus.EXPIRED,
        StoreOrderStatus.CANCELLED,
      ];

      if (!recoverableStatuses.includes(order.status)) {
        throw new BadRequestException(
          `Order cannot be completed from status ${order.status}.`,
        );
      }

      /*
       * The provider transaction has already passed real
       * Google Play verification above this point.
       *
       * Google Play is therefore authoritative even when
       * the local checkout timer has expired.
       */
      const recoveredFromStatus = order.status;

      const duplicatePayment = await manager
        .getRepository(StoreOrderPayment)
        .findOne({
          where: {
            provider: params.provider,
            providerReference: params.providerReference,
          },
        });

      if (duplicatePayment && duplicatePayment.orderId !== order.id) {
        throw new ConflictException(
          'This payment reference has already been used.',
        );
      }

      const quantity = params.quantity ?? 1;

      // Completed orders returned above, so this is applied only once.
      if (quantity > 1) {
        await this.applyPurchasedQuantity(order, quantity, manager);
      }

      const paidAt = new Date();

      order.status = StoreOrderStatus.COMPLETED;

      order.cancelledAt = null;
      order.expiredAt = null;

      order.payment.providerReference = params.providerReference;

      order.payment.failureCode = null;
      order.payment.failureMessage = null;
      order.payment.paidAt = paidAt;

      await manager.getRepository(StoreOrder).save(order);

      await manager.getRepository(StoreOrderPayment).save(order.payment);

      await this.addTimelineEvent(
        manager,
        order.id,
        StoreTimelineEventType.PAYMENT_PROCESSED,
        'Payment processed',
        'The payment was completed successfully.',
        {
          provider: params.provider,

          productId: order.providerSnapshot.productId,

          providerReference: params.providerReference,

          recoveredFromStatus:
            recoveredFromStatus === StoreOrderStatus.PENDING
              ? null
              : recoveredFromStatus,
        },
      );

      const balances = await this.walletService.grantOrder(order, manager);

      await this.addTimelineEvent(
        manager,
        order.id,
        StoreTimelineEventType.ENTITLEMENT_GRANTED,
        'Package resources credited',
        'The purchased package resources were added to the user balance.',
        {
          quantity,
          voiceMinutes: order.snapshot.voiceMinutes ?? 0,
          textTokens: order.snapshot.textTokens ?? 0,
          freezeCount: order.snapshot.freezeCount ?? 0,
          cvCreditCount: order.snapshot.cvCreditCount ?? 0,
          cefrCreditCount: order.snapshot.cefrCreditCount ?? 0,
          cilsCreditCount: order.snapshot.cilsCreditCount ?? 0,
          streakProtectionMode: order.snapshot.streakProtectionMode,
        },
      );

      await this.influencerHubService.convertOrderAttribution(manager, {
        orderDomain: InfluencerOrderDomain.STORE_PACKAGE,
        orderId: order.id,
        paidAt,
      });

      return this.buildCompletionResponse(order, balances);
    });
  }

  private isDevelopmentVerificationForProvider(
    provider: StorePaymentProvider,
  ): boolean {
    if (provider === StorePaymentProvider.GOOGLE_PLAY) {
      return !this.googlePlayBillingService.isRealVerificationEnabled();
    }

    return this.isDevelopmentPaymentMode();
  }

  private async failOrder(params: {
    userId: string;
    orderId: string;
    providerReference: string;
    failureCode: string;
    failureMessage: string;
  }) {
    await this.dataSource.transaction(async (manager) => {
      const order = await this.getOrderGraphWithManager(
        manager,
        params.orderId,
        params.userId,
      );

      if (order.status !== StoreOrderStatus.PENDING) {
        throw new BadRequestException(
          `Order cannot fail from status ${order.status}.`,
        );
      }

      order.status = StoreOrderStatus.FAILED;

      order.payment.providerReference = params.providerReference;

      order.payment.failureCode = params.failureCode;

      order.payment.failureMessage = params.failureMessage;

      await manager.getRepository(StoreOrder).save(order);

      await manager.getRepository(StoreOrderPayment).save(order.payment);

      await this.addTimelineEvent(
        manager,
        order.id,

        StoreTimelineEventType.PAYMENT_FAILED,

        'Payment failed',

        params.failureMessage,

        {
          failureCode: params.failureCode,

          providerReference: params.providerReference,
        },
      );
    });

    return this.findOwnedOrderById(params.userId, params.orderId);
  }

  // =========================================================
  // Provider product mapping
  // =========================================================

  private validateProviderProductConfiguration(
    storePackage: StorePackage,
    input: {
      provider: StorePaymentProvider;
      productType: StoreProviderProductType;
      basePlanId: string | null;
    },
  ) {
    if (
      storePackage.commerce.billingModel === StoreBillingModel.MONTHLY ||
      storePackage.commerce.billingModel === StoreBillingModel.YEARLY
    ) {
      if (input.productType !== StoreProviderProductType.SUBSCRIPTION) {
        throw new BadRequestException(
          'Recurring packages must map to a subscription product.',
        );
      }

      if (
        input.provider === StorePaymentProvider.GOOGLE_PLAY &&
        !input.basePlanId
      ) {
        throw new BadRequestException(
          'Google Play subscriptions require a basePlanId.',
        );
      }

      return;
    }

    if (
      storePackage.packageType === StorePackageType.AD_FREE &&
      input.productType !== StoreProviderProductType.NON_CONSUMABLE
    ) {
      throw new BadRequestException(
        'A one-time Ad-Free package must use a non-consumable store product.',
      );
    }

    if (
      storePackage.packageType !== StorePackageType.AD_FREE &&
      input.productType !== StoreProviderProductType.CONSUMABLE
    ) {
      throw new BadRequestException(
        'One-time AI, CV-credit and finite streak-freeze packages must use consumable store products.',
      );
    }

    if (input.basePlanId) {
      throw new BadRequestException(
        'A one-time consumable product cannot have a basePlanId.',
      );
    }
  }

  private async findActiveAdFreeSubscription(
    userId: string,
  ): Promise<StoreSubscription | null> {
    // A missed renewal notification leaves a stale expiry; re-check Google
    // Play before treating the subscriber as lapsed.
    await this.googlePlaySubscriptionLifecycleService.refreshLapsedSubscriptionsForUser(
      userId,
    );
    return this.dataSource
      .getRepository(StoreSubscription)
      .createQueryBuilder('subscription')
      .innerJoin(
        StoreOrderPackageSnapshot,
        'snapshot',
        'snapshot.orderId = subscription.initialOrderId',
      )
      .where('subscription.userId = :userId', { userId })
      .andWhere('subscription.entitlementActive = true')
      .andWhere('subscription.expiresAt > :now', { now: new Date() })
      .andWhere('snapshot.packageType = :packageType', {
        packageType: StorePackageType.AD_FREE,
      })
      .orderBy('subscription.expiresAt', 'DESC')
      .getOne();
  }

  private async resolveAdFreeSubscriptionChange(
    userId: string,
    storePackage: StorePackage,
    provider: StorePaymentProvider,
  ): Promise<AdFreeSubscriptionChange | null> {
    if (storePackage.packageType !== StorePackageType.AD_FREE) {
      return null;
    }

    const current = await this.findActiveAdFreeSubscription(userId);
    if (!current) {
      return {
        mode: 'new',
        currentPackageId: null,
        currentProvider: null,
        currentProductId: null,
        currentBasePlanId: null,
        currentExpiresAt: null,
        currentAutoRenewEnabled: null,
      };
    }

    const currentCommerce = await this.packageCommerceRepository.findOne({
      where: { packageId: current.packageId },
    });
    const isDowngrade =
      currentCommerce?.billingModel === StoreBillingModel.YEARLY &&
      storePackage.commerce.billingModel === StoreBillingModel.MONTHLY;

    const mode: AdFreeSubscriptionChangeMode =
      current.packageId === storePackage.id
        ? 'already_subscribed'
        : current.provider !== provider
          ? 'managed_elsewhere'
          : isDowngrade
            ? 'downgrade'
            : 'upgrade';

    return {
      mode,
      currentPackageId: current.packageId,
      currentProvider: current.provider,
      currentProductId: current.productId,
      currentBasePlanId: current.basePlanId,
      currentExpiresAt: current.expiresAt?.toISOString() ?? null,
      currentAutoRenewEnabled: current.autoRenewEnabled,
    };
  }

  private async assertAdFreePurchaseAllowed(
    userId: string,
    storePackage: StorePackage,
    provider: StorePaymentProvider,
  ): Promise<void> {
    const change = await this.resolveAdFreeSubscriptionChange(
      userId,
      storePackage,
      provider,
    );
    if (change?.mode === 'already_subscribed') {
      throw new ConflictException('You already have this Ad-Free plan.');
    }
    if (change?.mode === 'downgrade') {
      throw new ConflictException(
        'Your yearly Ad-Free plan stays active until it ends. Turn off renewal in your store subscriptions to move to monthly after that.',
      );
    }
    if (change?.mode === 'managed_elsewhere') {
      throw new ConflictException(
        'Your Ad-Free subscription is managed in the other app store. Change or cancel it there.',
      );
    }
  }

  /** The Subscription Hub owns these packages and keeps prices in step. */
  private assertNotExamCreditPackage(packageType: StorePackageType): void {
    if (isExamCreditType(packageType)) {
      throw new BadRequestException(
        `${EXAM_CREDITS[packageType].label} credit packages are managed from the Subscription Hub.`,
      );
    }
  }

  /**
   * Locks a store product ID and returns its current package mapping. Throws
   * when a course or another kind of package already sells this product.
   */
  async claimExamCreditProduct(
    manager: EntityManager,
    packageType: ExamCreditPackageType,
    provider: StorePaymentProvider,
    productId: string,
  ): Promise<StorePackageProviderProduct | null> {
    await this.lockProviderProductIdentity(manager, provider, productId);
    await this.assertProductNotMappedToCourse(provider, productId, manager);
    const existing = await manager
      .getRepository(StorePackageProviderProduct)
      .findOne({
        where: { provider, productId },
        relations: { package: true },
      });

    if (existing && existing.package?.packageType !== packageType) {
      throw new ConflictException(
        `The store product ID ${productId} is already used by another package.`,
      );
    }

    return existing;
  }

  private validateAdFreePackageCreation(dto: CreateStorePackageDto): void {
    if (dto.packageType !== StorePackageType.AD_FREE) {
      if (dto.providerProducts?.length) {
        throw new BadRequestException(
          'Inline store mappings are supported only for Ad-Free package creation.',
        );
      }
      return;
    }

    if (
      dto.billingModel !== StoreBillingModel.MONTHLY &&
      dto.billingModel !== StoreBillingModel.YEARLY
    ) {
      throw new BadRequestException(
        'Ad-Free packages must use monthly or yearly subscription billing.',
      );
    }

    const expectedName =
      dto.billingModel === StoreBillingModel.MONTHLY
        ? 'Ad-Free Monthly'
        : 'Ad-Free Yearly';
    const expectedPrice =
      dto.billingModel === StoreBillingModel.MONTHLY ? '1.99' : '15.00';
    if (dto.name.trim() !== expectedName) {
      throw new BadRequestException(`Package name must be ${expectedName}.`);
    }
    if (Number(dto.priceEur) !== Number(expectedPrice)) {
      throw new BadRequestException(
        `${expectedName} must use the ${expectedPrice} USD reference price.`,
      );
    }
    if (dto.couponsEnabled || dto.couponCode?.trim()) {
      throw new BadRequestException('Ad-Free packages do not support coupons.');
    }

    const mappings = dto.providerProducts ?? [];
    if (mappings.length !== 2) {
      throw new BadRequestException(
        'Ad-Free creation requires exactly one App Store and one Google Play mapping.',
      );
    }
    for (const provider of [
      StorePaymentProvider.APP_STORE,
      StorePaymentProvider.GOOGLE_PLAY,
    ]) {
      const matches = mappings.filter((item) => item.provider === provider);
      if (matches.length !== 1) {
        throw new BadRequestException(
          `Ad-Free creation requires exactly one ${provider} mapping.`,
        );
      }
      const mapping = matches[0];
      if (mapping.productType !== StoreProviderProductType.SUBSCRIPTION) {
        throw new BadRequestException(
          'Ad-Free store mappings must be auto-renewing subscription products.',
        );
      }
      if (mapping.isActive === false) {
        throw new BadRequestException(
          'New Ad-Free store mappings must be active.',
        );
      }
      if (mapping.offerId?.trim()) {
        throw new BadRequestException(
          'Ad-Free packages do not support promotional offer mappings.',
        );
      }
      if (
        provider === StorePaymentProvider.GOOGLE_PLAY &&
        !mapping.basePlanId?.trim()
      ) {
        throw new BadRequestException(
          'Google Play Ad-Free subscriptions require a basePlanId.',
        );
      }
      if (
        provider === StorePaymentProvider.APP_STORE &&
        mapping.basePlanId?.trim()
      ) {
        throw new BadRequestException(
          'App Store subscriptions do not use Google Play basePlanId values.',
        );
      }
    }
  }

  private async assertProviderProductIdentityAvailable(
    manager: EntityManager,
    input: {
      provider: StorePaymentProvider;
      productId: string;
      basePlanId: string | null;
    },
  ): Promise<void> {
    const query = manager
      .getRepository(StorePackageProviderProduct)
      .createQueryBuilder('providerProduct')
      .where('providerProduct.provider = :provider', {
        provider: input.provider,
      })
      .andWhere('providerProduct.productId = :productId', {
        productId: input.productId,
      });
    if (input.provider === StorePaymentProvider.GOOGLE_PLAY) {
      query.andWhere('providerProduct.basePlanId = :basePlanId', {
        basePlanId: input.basePlanId,
      });
    }
    if (await query.getOne()) {
      throw new ConflictException(
        'This provider product and base-plan mapping is already in use.',
      );
    }
  }

  private supportsApplePackageCoupon(pack: StorePackage): boolean {
    if (pack.packageType === StorePackageType.STREAK_FREEZE) {
      return pack.commerce.billingModel === StoreBillingModel.MONTHLY &&
        pack.entitlement.streakProtectionMode === StreakProtectionMode.MONTHLY_UNLIMITED;
    }
    return pack.commerce.billingModel === StoreBillingModel.ONE_TIME &&
      (pack.packageType === StorePackageType.AI_BUNDLE ||
        pack.packageType === StorePackageType.CV_CREDIT);
  }

  private validateAppleCouponMapping(
    pack: StorePackage,
    provider: StorePaymentProvider,
    productId: string,
    value?: string | null,
  ): string | null {
    const id = value?.trim() || null;
    if (id && (provider !== StorePaymentProvider.APP_STORE ||
      !this.supportsApplePackageCoupon(pack) ||
      this.isCouponProviderProductId(productId))) {
      throw new BadRequestException('Use a regular Apple AI, CV or monthly Streak product.');
    }
    return id;
  }

  private requireApplePackageOffer(
    pack: StorePackage,
    product: StorePackageProviderProduct,
    otherCoupon?: string,
  ): string {
    const id = this.validateAppleCouponMapping(
      pack, product.provider, product.productId, product.appleCouponOfferId,
    );
    if (!id || otherCoupon?.trim()) {
      throw new BadRequestException('Select one valid Apple package coupon.');
    }
    return id;
  }

  private isCouponProviderProductId(productId: string): boolean {
    return productId.trim().toLowerCase().startsWith('coupon_');
  }

  private getActiveProviderProduct(
    storePackage: StorePackage,
    provider: StorePaymentProvider,
    productId?: string,
  ) {
    const activeProducts = (storePackage.providerProducts ?? []).filter(
      (item) => item.provider === provider && item.isActive,
    );

    if (productId?.trim()) {
      const requestedProductId = productId.trim();

      return activeProducts.find(
        (item) => item.productId === requestedProductId,
      );
    }

    /*
     * Default product means regular product.
     * Coupon product must be selected only after coupon validation.
     */
    return (
      activeProducts.find(
        (item) => !this.isCouponProviderProductId(item.productId),
      ) ?? activeProducts[0]
    );
  }

  private requireActiveProviderProduct(
    storePackage: StorePackage,
    provider: StorePaymentProvider,
    productId?: string,
  ) {
    const providerProduct = this.getActiveProviderProduct(
      storePackage,
      provider,
      productId,
    );

    if (!providerProduct) {
      throw new BadRequestException(
        productId
          ? 'This package has no active mapping for the supplied store product ID.'
          : 'This package has no active regular product mapping for the selected provider.',
      );
    }

    this.validateProviderProductConfiguration(storePackage, {
      provider: providerProduct.provider,
      productType: providerProduct.productType,
      basePlanId: providerProduct.basePlanId,
    });

    return providerProduct;
  }

  private async getProviderProductEntity(
    packageId: string,
    providerProductId: string,
  ) {
    const providerProduct = await this.providerProductRepository.findOne({
      where: {
        id: providerProductId,
        packageId,
      },
    });

    if (!providerProduct) {
      throw new NotFoundException('Provider product mapping not found.');
    }

    return providerProduct;
  }

  private async getProviderProductById(
    packageId: string,
    providerProductId: string,
  ) {
    const providerProduct = await this.getProviderProductEntity(
      packageId,
      providerProductId,
    );

    return this.mapProviderProduct(providerProduct, true);
  }

  // =========================================================
  // Package normalization
  // =========================================================

  private normalizePackageValues(
    packageType: StorePackageType,
    input: PackageNormalizationInput,
  ): NormalizedPackageValues {
    const priceEur = this.formatMoney(
      this.parseMoney(input.priceEur, 'Package price'),
    );

    const billingModel = input.billingModel ?? StoreBillingModel.ONE_TIME;

    const marketingBadge = input.marketingBadge ?? StoreMarketingBadge.NONE;

    const couponsEnabled = input.couponsEnabled ?? false;

    let couponCode: string | null = null;

    if (couponsEnabled) {
      couponCode = input.couponCode?.trim().toUpperCase() || null;

      if (!couponCode) {
        throw new BadRequestException(
          'Coupon code is required when coupons are enabled.',
        );
      }

      this.parseCouponPercentage(couponCode);
    }

    let voiceMinutes: number | null = null;

    let textTokens: number | null = null;

    let freezeCount: number | null = null;

    let cvCreditCount: number | null = null;

    let streakProtectionMode: StreakProtectionMode | null = null;

    let protectionDurationDays: number | null = null;

    if (packageType === StorePackageType.AI_BUNDLE) {
      if (!input.voiceMinutes || input.voiceMinutes < 1) {
        throw new BadRequestException('AI bundles require voiceMinutes.');
      }

      if (!input.textTokens || input.textTokens < 1) {
        throw new BadRequestException('AI bundles require textTokens.');
      }

      voiceMinutes = input.voiceMinutes;

      textTokens = input.textTokens;
    }

    if (packageType === StorePackageType.CV_CREDIT) {
      if (!input.cvCreditCount || input.cvCreditCount < 1) {
        throw new BadRequestException(
          'CV credit packages require cvCreditCount.',
        );
      }

      cvCreditCount = input.cvCreditCount;
    }

    if (packageType === StorePackageType.STREAK_FREEZE) {
      streakProtectionMode =
        input.streakProtectionMode ?? StreakProtectionMode.FINITE;

      if (streakProtectionMode === StreakProtectionMode.FINITE) {
        if (!input.freezeCount || input.freezeCount < 1) {
          throw new BadRequestException(
            'Finite streak-freeze packages require freezeCount.',
          );
        }

        if (billingModel !== StoreBillingModel.ONE_TIME) {
          throw new BadRequestException(
            'Finite streak freezes must use one-time billing.',
          );
        }

        freezeCount = input.freezeCount;
      }

      if (streakProtectionMode === StreakProtectionMode.MONTHLY_UNLIMITED) {
        if (billingModel !== StoreBillingModel.MONTHLY) {
          throw new BadRequestException(
            'Unlimited streak protection must use monthly billing.',
          );
        }

        protectionDurationDays = input.protectionDurationDays ?? 30;

        if (protectionDurationDays < 1 || protectionDurationDays > 365) {
          throw new BadRequestException(
            'Protection duration must be between 1 and 365 days.',
          );
        }
      }
    }

    return {
      priceEur,
      billingModel,
      marketingBadge,
      couponsEnabled,
      couponCode,

      voiceMinutes,
      textTokens,
      freezeCount,
      cvCreditCount,
      streakProtectionMode,
      protectionDurationDays,
    };
  }

  // =========================================================
  // Quote calculation
  // =========================================================

  private async buildStoreQuoteFromInfluencerResolution(
    resolution: InfluencerCheckoutCouponResolution,
    currency: CommerceCurrency,
  ): Promise<StoreQuote> {
    if (currency === CommerceCurrency.EUR) {
      return {
        basePriceEur: resolution.basePriceEur,
        couponCode: resolution.couponCode,
        discountPercentage: resolution.discountPercentage,
        discountAmountEur: resolution.discountAmountEur,
        totalAmountEur: resolution.payableAmountEur,
        selectedCurrency: CommerceCurrency.EUR,
        forexRate: null,
        originalAmount: resolution.basePriceEur,
        discountAmount: resolution.discountAmountEur,
        totalAmount: resolution.payableAmountEur,
      };
    }

    let forexRate: string;

    try {
      forexRate = await this.forexRateProvider.getEurToBdtRate();
    } catch {
      throw new ServiceUnavailableException(
        'The EUR to BDT exchange rate is temporarily unavailable.',
      );
    }

    const numericRate = Number(forexRate);

    if (!Number.isFinite(numericRate) || numericRate <= 0) {
      throw new ServiceUnavailableException(
        'The forex provider returned an invalid exchange rate.',
      );
    }

    const originalBdtMinor = Math.round(
      this.parseMoney(resolution.basePriceEur, 'Base price') * numericRate,
    );
    const totalBdtMinor = Math.round(
      this.parseMoney(resolution.payableAmountEur, 'Payable amount') *
        numericRate,
    );
    const discountBdtMinor = originalBdtMinor - totalBdtMinor;

    return {
      basePriceEur: resolution.basePriceEur,
      couponCode: resolution.couponCode,
      discountPercentage: resolution.discountPercentage,
      discountAmountEur: resolution.discountAmountEur,
      totalAmountEur: resolution.payableAmountEur,
      selectedCurrency: CommerceCurrency.BDT,
      forexRate: numericRate.toFixed(4),
      originalAmount: this.formatMoney(originalBdtMinor),
      discountAmount: this.formatMoney(discountBdtMinor),
      totalAmount: this.formatMoney(totalBdtMinor),
    };
  }

  private async calculateStoreQuote(
    storePackage: StorePackage,
    currency: CommerceCurrency,
    suppliedCouponCode?: string,
  ): Promise<StoreQuote> {
    const basePriceMinor = this.parseMoney(
      storePackage.commerce.priceEur,
      'Package price',
    );

    const coupon = this.resolveStoreCoupon(storePackage, suppliedCouponCode);

    const discountMinor = this.percentageAmount(
      basePriceMinor,
      coupon.percentage,
    );

    const totalMinor = basePriceMinor - discountMinor;

    const basePriceEur = this.formatMoney(basePriceMinor);

    const discountAmountEur = this.formatMoney(discountMinor);

    const totalAmountEur = this.formatMoney(totalMinor);

    if (currency === CommerceCurrency.EUR) {
      return {
        basePriceEur,

        couponCode: coupon.code,

        discountPercentage: coupon.percentage,

        discountAmountEur,
        totalAmountEur,

        selectedCurrency: CommerceCurrency.EUR,

        forexRate: null,

        originalAmount: basePriceEur,

        discountAmount: discountAmountEur,

        totalAmount: totalAmountEur,
      };
    }

    let forexRate: string;

    try {
      forexRate = await this.forexRateProvider.getEurToBdtRate();
    } catch {
      throw new ServiceUnavailableException(
        'The EUR to BDT exchange rate is temporarily unavailable.',
      );
    }

    const numericRate = Number(forexRate);

    if (!Number.isFinite(numericRate) || numericRate <= 0) {
      throw new ServiceUnavailableException(
        'The forex provider returned an invalid exchange rate.',
      );
    }

    const originalBdtMinor = Math.round(basePriceMinor * numericRate);

    const totalBdtMinor = Math.round(totalMinor * numericRate);

    const discountBdtMinor = originalBdtMinor - totalBdtMinor;

    return {
      basePriceEur,

      couponCode: coupon.code,

      discountPercentage: coupon.percentage,

      discountAmountEur,
      totalAmountEur,

      selectedCurrency: CommerceCurrency.BDT,

      forexRate: numericRate.toFixed(4),

      originalAmount: this.formatMoney(originalBdtMinor),

      discountAmount: this.formatMoney(discountBdtMinor),

      totalAmount: this.formatMoney(totalBdtMinor),
    };
  }

  private resolveStoreCoupon(
    storePackage: StorePackage,
    suppliedCouponCode?: string,
  ): AppliedPackageCoupon {
    if (!suppliedCouponCode?.trim()) {
      return {
        code: null,
        percentage: 0,
      };
    }

    if (!storePackage.commerce.couponsEnabled) {
      throw new BadRequestException(
        'Coupons are not enabled for this package.',
      );
    }

    const configuredCode = storePackage.commerce.couponCode
      ?.trim()
      .toUpperCase();

    const suppliedCode = suppliedCouponCode.trim().toUpperCase();

    if (!configuredCode || configuredCode !== suppliedCode) {
      throw new BadRequestException('Coupon code is invalid for this package.');
    }

    return {
      code: configuredCode,

      percentage: this.parseCouponPercentage(configuredCode),
    };
  }

  private parseCouponPercentage(code: string): number {
    const match = code
      .trim()
      .toUpperCase()
      .match(/(\d{2})$/);

    if (!match) {
      throw new BadRequestException(
        'Coupon code must end with a two-digit percentage.',
      );
    }

    const percentage = Number(match[1]);

    if (!Number.isInteger(percentage) || percentage < 1 || percentage > 99) {
      throw new BadRequestException(
        'Coupon percentage must be between 01 and 99.',
      );
    }

    return percentage;
  }

  // =========================================================
  // Mapping
  // =========================================================

  private mapPackage(
    storePackage: StorePackage,
    includePrivateFields: boolean,
    selectedProvider?: StorePaymentProvider,
  ): StorePackageResponse & {
    status?: StorePackageStatus;
    publishedAt?: Date | null;
    archivedAt?: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
  } {
    const selectedProduct = selectedProvider
      ? this.getActiveProviderProduct(storePackage, selectedProvider)
      : null;

    const result: StorePackageResponse = {
      id: storePackage.id,
      type: storePackage.packageType,
      name: storePackage.name,
      description: storePackage.description,
      priceEur: this.formatMoney(
        this.parseMoney(storePackage.commerce.priceEur, 'Package price'),
      ),
      billingModel: storePackage.commerce.billingModel,
      marketingBadge: storePackage.commerce.marketingBadge,
      aiVoiceMinutes: storePackage.entitlement.voiceMinutes ?? 0,
      aiTextTokens: storePackage.entitlement.textTokens ?? 0,
      cvCredits: storePackage.entitlement.cvCreditCount ?? 0,
      streakFreezeCount: storePackage.entitlement.freezeCount ?? 0,
      streakProtectionMode: storePackage.entitlement.streakProtectionMode,
      protectionDurationDays: storePackage.entitlement.protectionDurationDays,
      couponEnabled: storePackage.commerce.couponsEnabled,
      ...(selectedProvider === StorePaymentProvider.APP_STORE && {
        ...(selectedProduct?.appleCouponOfferId && this.supportsApplePackageCoupon(storePackage)
          ? { appleCouponOfferId: selectedProduct.appleCouponOfferId }
          : {}),
        appleCouponEnabled: !!selectedProduct?.appleCouponOfferId &&
          storePackage.commerce.couponsEnabled &&
          this.supportsApplePackageCoupon(storePackage),
      }),
      couponCode: includePrivateFields
        ? storePackage.commerce.couponCode
        : null,
      sortOrder: storePackage.sortOrder,
      storeProduct: selectedProduct
        ? this.mapProviderProduct(selectedProduct)
        : null,
    };

    if (!includePrivateFields) {
      return result;
    }

    return {
      ...result,
      providerProducts: [...(storePackage.providerProducts ?? [])]
        .sort((left, right) => {
          if (left.provider !== right.provider) {
            return left.provider.localeCompare(right.provider);
          }

          if (left.isActive !== right.isActive) {
            return left.isActive ? -1 : 1;
          }

          return right.createdAt.getTime() - left.createdAt.getTime();
        })
        .map((item) => this.mapProviderProduct(item, true)),
      status: storePackage.status,
      publishedAt: storePackage.publishedAt,
      archivedAt: storePackage.archivedAt,
      createdAt: storePackage.createdAt,
      updatedAt: storePackage.updatedAt,
    };
  }

  private mapProviderProduct(
    providerProduct: StorePackageProviderProduct,
    admin = false,
  ): StoreProviderProductResponse {
    return {
      ...(admin && { appleCouponOfferId: providerProduct.appleCouponOfferId }),
      id: providerProduct.id,
      provider: providerProduct.provider,
      productId: providerProduct.productId,
      productType: providerProduct.productType,
      basePlanId: providerProduct.basePlanId,
      offerId: providerProduct.offerId,
      isActive: providerProduct.isActive,
    };
  }

  private mapOrder(order: StoreOrder) {
    const timeline = [...(order.timeline ?? [])].sort(
      (left, right) => left.occurredAt.getTime() - right.occurredAt.getTime(),
    );

    const rawUser = order.user as unknown as {
      id?: string;
      firstName?: string;
      lastName?: string;
      name?: string;
      email?: string;
      studentId?: string;
    };

    const displayName =
      rawUser?.name ||
      [rawUser?.firstName, rawUser?.lastName].filter(Boolean).join(' ') ||
      null;

    return {
      id: order.id,

      orderNumber: order.orderNumber,

      status: order.status,

      user: order.user
        ? {
            id: rawUser.id ?? order.userId,

            name: displayName,

            email: rawUser.email ?? null,

            studentId: rawUser.studentId ?? null,
          }
        : null,

      package: {
        id: order.packageId,

        type: order.snapshot.packageType,

        name: order.snapshot.packageName,

        description: order.snapshot.packageDescription,

        billingModel: order.snapshot.billingModel,

        marketingBadge: order.snapshot.marketingBadge,

        quantity: order.snapshot.quantity,

        entitlements: {
          voiceMinutes: order.snapshot.voiceMinutes ?? 0,

          textTokens: order.snapshot.textTokens ?? 0,

          streakFreezes: order.snapshot.freezeCount ?? 0,

          cvCredits: order.snapshot.cvCreditCount ?? 0,

          cefrCredits: order.snapshot.cefrCreditCount ?? 0,

          cilsCredits: order.snapshot.cilsCreditCount ?? 0,

          streakProtectionMode: order.snapshot.streakProtectionMode,

          protectionDurationDays: order.snapshot.protectionDurationDays,
        },
      },

      storeProduct: {
        providerProductId: order.providerSnapshot.providerProductId,
        provider: order.providerSnapshot.provider,
        productId: order.providerSnapshot.productId,
        productType: order.providerSnapshot.productType,
        basePlanId: order.providerSnapshot.basePlanId,
        offerId: order.providerSnapshot.offerId,
        offerType: order.providerSnapshot.offerType,
      },

      verification: {
        environment: order.providerTransaction.environment,
        status: order.providerTransaction.verificationStatus,
        providerTransactionId: order.providerTransaction.providerTransactionId,
        verifiedAt: order.providerTransaction.verifiedAt,
      },

      pricing: {
        currency: order.pricing.paymentCurrency,

        packagePriceEur: order.pricing.basePriceEur,

        couponCode: order.pricing.couponCode,

        discountPercentage: order.pricing.discountPercentage,

        discountAmountEur: order.pricing.discountAmountEur,

        totalAmountEur: order.pricing.totalAmountEur,

        paymentAmount: order.pricing.paymentAmount,

        formattedPaymentAmount: this.formatCurrencyAmount(
          order.pricing.paymentAmount,

          order.pricing.paymentCurrency,
        ),

        forexRate: order.pricing.forexRate,
      },

      payment: {
        provider: order.payment.provider,

        providerReference: order.payment.providerReference,

        failureCode: order.payment.failureCode,

        failureMessage: order.payment.failureMessage,

        paidAt: order.payment.paidAt,

        refundedAt: order.payment.refundedAt,

        refundReason: order.payment.refundReason,
      },

      reversal: {
        voiceMinutes: order.reversal.reversedVoiceMinutes,

        textTokens: order.reversal.reversedTextTokens,

        freezeCount: order.reversal.reversedFreezeCount,

        cvCredits: order.reversal.reversedCvCredits,

        unlimitedProtectionGrantedUntil:
          order.reversal.unlimitedProtectionGrantedUntil,
      },

      timeline: timeline.map((item) => ({
        id: item.id,

        eventType: item.eventType,

        title: item.title,

        description: item.description,

        metadata: item.metadata,

        occurredAt: item.occurredAt,
      })),

      checkoutExpiresAt: order.checkoutExpiresAt,
      cancelledAt: order.cancelledAt,
      expiredAt: order.expiredAt,

      createdAt: order.createdAt,

      updatedAt: order.updatedAt,
    };
  }

  private buildCompletionResponse(
    order: StoreOrder,
    balances: Awaited<ReturnType<StoreWalletService['getBalances']>>,
  ) {
    return {
      message: 'Package purchase completed successfully.',

      order: {
        id: order.id,

        orderNumber: order.orderNumber,

        status: order.status,

        package: {
          id: order.packageId,

          type: order.snapshot.packageType,

          name: order.snapshot.packageName,

          billingModel: order.snapshot.billingModel,
        },

        storeProduct: {
          provider: order.providerSnapshot.provider,
          productId: order.providerSnapshot.productId,
          productType: order.providerSnapshot.productType,
          basePlanId: order.providerSnapshot.basePlanId,
          offerId: order.providerSnapshot.offerId,
        },

        payment: {
          provider: order.payment.provider,

          currency: order.pricing.paymentCurrency,

          amount: order.pricing.paymentAmount,

          amountEur: order.pricing.totalAmountEur,

          providerReference: order.payment.providerReference,
        },

        completedAt: order.payment.paidAt,
      },

      credited: {
        voiceMinutes: order.snapshot.voiceMinutes ?? 0,

        textTokens: order.snapshot.textTokens ?? 0,

        streakFreezes: order.snapshot.freezeCount ?? 0,

        cvCredits: order.snapshot.cvCreditCount ?? 0,

        streakProtectionMode: order.snapshot.streakProtectionMode,

        unlimitedProtectionUntil:
          order.reversal.unlimitedProtectionGrantedUntil,
      },

      balances,
    };
  }

  // =========================================================
  // Entity loading
  // =========================================================

  private async getPackageById(packageId: string) {
    const storePackage = await this.packageRepository.findOne({
      where: {
        id: packageId,
      },
      relations: ['commerce', 'entitlement', 'providerProducts'],
    });

    if (!storePackage || !storePackage.commerce || !storePackage.entitlement) {
      throw new NotFoundException('Package not found.');
    }

    return storePackage;
  }

  private async getPublishedPackage(packageId: string) {
    const storePackage = await this.packageRepository.findOne({
      where: {
        id: packageId,

        status: StorePackageStatus.PUBLISHED,
      },
      relations: ['commerce', 'entitlement', 'providerProducts'],
    });

    if (!storePackage || !storePackage.commerce || !storePackage.entitlement) {
      throw new NotFoundException('Published package not found.');
    }

    return storePackage;
  }

  private async getOwnedOrderGraph(userId: string, orderId: string) {
    const order = await this.orderRepository.findOne({
      where: {
        id: orderId,
        userId,
      },
      relations: [
        'snapshot',
        'providerSnapshot',
        'providerTransaction',
        'pricing',
        'payment',
        'reversal',
        'timeline',
        'package',
        'user',
      ],
    });

    if (!order) {
      throw new NotFoundException('Store order not found.');
    }

    this.assertOrderRelations(order);

    return order;
  }

  private async getOrderGraph(orderId: string) {
    const order = await this.orderRepository.findOne({
      where: {
        id: orderId,
      },
      relations: [
        'snapshot',
        'providerSnapshot',
        'providerTransaction',
        'pricing',
        'payment',
        'reversal',
        'timeline',
        'package',
        'user',
      ],
    });

    if (!order) {
      throw new NotFoundException('Store order not found.');
    }

    this.assertOrderRelations(order);

    return order;
  }

  private async getOrderGraphWithManager(
    manager: EntityManager,
    orderId: string,
    userId?: string,
  ) {
    const orderRepository = manager.getRepository(StoreOrder);

    const lockedOrderQuery = orderRepository
      .createQueryBuilder('storeOrder')
      .setLock('pessimistic_write')
      .where('storeOrder.id = :orderId', {
        orderId,
      });

    if (userId) {
      lockedOrderQuery.andWhere('storeOrder.userId = :userId', {
        userId,
      });
    }

    const lockedOrder = await lockedOrderQuery.getOne();

    if (!lockedOrder) {
      throw new NotFoundException('Store order not found.');
    }

    /*
     * Important:
     * The main store_orders row is already locked above.
     * Do not load nullable relations with FOR UPDATE, because
     * PostgreSQL rejects FOR UPDATE on nullable outer joins.
     */
    const order = await orderRepository.findOne({
      where: {
        id: lockedOrder.id,
      },

      relations: [
        'snapshot',
        'providerSnapshot',
        'providerTransaction',
        'pricing',
        'payment',
        'reversal',
        'timeline',
        'package',
        'user',
      ],
    });

    if (!order) {
      throw new NotFoundException('Store order not found.');
    }

    this.assertOrderRelations(order);

    return order;
  }

  private assertOrderRelations(order: StoreOrder): void {
    if (
      !order.snapshot ||
      !order.providerSnapshot ||
      !order.providerTransaction ||
      !order.pricing ||
      !order.payment ||
      !order.reversal
    ) {
      throw new ConflictException(
        'The store order is missing required related records.',
      );
    }
  }

  // =========================================================
  // Timeline
  // =========================================================

  private async addTimelineEvent(
    manager: EntityManager,
    orderId: string,
    eventType: StoreTimelineEventType,
    title: string,
    description: string | null,
    metadata?: Record<string, unknown>,
  ) {
    const repository = manager.getRepository(StoreOrderTimelineEvent);

    return repository.save(
      repository.create({
        orderId,
        eventType,
        title,
        description,

        metadata: metadata ?? null,

        occurredAt: new Date(),
      }),
    );
  }

  // =========================================================
  // Small helpers
  // =========================================================

  private getPackageHistoryCategory(packageType: StorePackageType) {
    if (packageType === StorePackageType.AI_BUNDLE) {
      return PurchaseHistoryCategory.AI_REFILL;
    }

    if (packageType === StorePackageType.STREAK_FREEZE) {
      return PurchaseHistoryCategory.STREAK_FREEZE;
    }

    if (packageType === StorePackageType.AD_FREE) {
      return PurchaseHistoryCategory.AD_FREE;
    }

    if (packageType === StorePackageType.CEFR_CREDIT) {
      return PurchaseHistoryCategory.CEFR_CREDIT;
    }

    if (packageType === StorePackageType.CILS_CREDIT) {
      return PurchaseHistoryCategory.CILS_CREDIT;
    }

    return PurchaseHistoryCategory.CV_CREDIT;
  }

  private mapExternalOrderStatus(status: string): StoreOrderStatus {
    const normalized = status.toLowerCase();

    if (normalized === 'paid' || normalized === 'completed') {
      return StoreOrderStatus.COMPLETED;
    }

    if (normalized === 'refunded') {
      return StoreOrderStatus.REFUNDED;
    }

    if (normalized === 'failed') {
      return StoreOrderStatus.FAILED;
    }

    return StoreOrderStatus.PENDING;
  }

  private generateOrderNumber() {
    const timePart = Date.now().toString(36).toUpperCase();

    const randomPart = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();

    return `IT-SHK-${timePart}-${randomPart}`;
  }

  private isDevelopmentPaymentMode() {
    return this.configService.get<string>('PAYMENTS_DEMO_MODE') === 'true';
  }

  private assertDevelopmentPaymentMode() {
    if (
      !this.isDevelopmentPaymentMode() ||
      this.configService.get<string>('NODE_ENV') === 'production'
    ) {
      throw new ServiceUnavailableException(
        'Development store verification is disabled.',
      );
    }
  }

  // Kept only for the existing admin demo-refund endpoint.
  private assertDemoMode() {
    this.assertDevelopmentPaymentMode();
  }

  private parseMoney(value: string, fieldName: string): number {
    const normalized = value.trim();

    if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(normalized)) {
      throw new BadRequestException(
        `${fieldName} must be a valid monetary amount.`,
      );
    }

    const [whole, fraction = ''] = normalized.split('.');

    const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));

    if (!Number.isSafeInteger(minor) || minor < 0) {
      throw new BadRequestException(
        `${fieldName} is outside the supported range.`,
      );
    }

    return minor;
  }

  private formatMoney(minorUnits: number): string {
    return (minorUnits / 100).toFixed(2);
  }

  private percentageAmount(baseMinorUnits: number, percentage: number) {
    return Math.round((baseMinorUnits * percentage) / 100);
  }

  private formatCurrencyAmount(amount: string, currency: CommerceCurrency) {
    if (currency === CommerceCurrency.BDT) {
      return `৳${Number(amount).toFixed(0)}`;
    }

    return `€${Number(amount).toFixed(2)}`;
  }

  private formatMoneyFromNumber(amount: number) {
    return amount.toFixed(2);
  }

  private calculatePercentageChange(
    previousValue: number,
    currentValue: number,
  ) {
    if (previousValue === 0) {
      return currentValue === 0 ? 0 : 100;
    }

    return Number(
      (((currentValue - previousValue) / previousValue) * 100).toFixed(2),
    );
  }

  private escapeHtml(value: string) {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  private async lockProviderProductIdentity(
    manager: EntityManager,
    provider: StorePaymentProvider,
    productId: string,
  ): Promise<void> {
    const lockKey = `billing-product:${provider}:${productId}`;

    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1)::bigint)', [
      lockKey,
    ]);
  }

  private async lockProviderTransactionIdentity(
    manager: EntityManager,
    provider: StorePaymentProvider,
    providerTransactionId: string,
    tokenHash: string | null,
  ): Promise<void> {
    const lockKeys = [
      `billing-transaction:${provider}:reference:${providerTransactionId}`,
    ];

    if (tokenHash) {
      lockKeys.push(`billing-transaction:${provider}:token:${tokenHash}`);
    }

    lockKeys.sort();

    for (const lockKey of lockKeys) {
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtext($1)::bigint)',
        [lockKey],
      );
    }
  }

  private async assertProductNotMappedToCourse(
    provider: StorePaymentProvider,
    productId: string,
    manager?: EntityManager,
  ): Promise<void> {
    const repository = manager
      ? manager.getRepository(CourseProviderProduct)
      : this.courseProviderProductRepository;

    const conflictingCourseProduct = await repository
      .createQueryBuilder('courseProviderProduct')
      .where('courseProviderProduct.provider = :provider', {
        provider,
      })
      .andWhere('courseProviderProduct.productId = :productId', {
        productId,
      })
      .getOne();

    if (conflictingCourseProduct) {
      throw new ConflictException(
        'This store product ID is already mapped to a course and cannot be used for an AI, CV, or streak package.',
      );
    }
  }

  private async assertTransactionNotUsedByCourse(
    provider: StorePaymentProvider,
    providerTransactionId: string,
    tokenHash: string | null,
    manager: EntityManager,
  ): Promise<void> {
    const repository = manager.getRepository(CourseOrderProviderTransaction);

    const queryBuilder = repository
      .createQueryBuilder('courseTransaction')
      .where('courseTransaction.provider = :provider', {
        provider,
      })
      .andWhere(
        `(
        courseTransaction.providerTransactionId = :providerTransactionId
        ${tokenHash ? 'OR courseTransaction.tokenHash = :tokenHash' : ''}
      )`,
        {
          providerTransactionId,
          ...(tokenHash ? { tokenHash } : {}),
        },
      );

    const duplicate = await queryBuilder.getOne();

    if (duplicate) {
      throw new ConflictException(
        'This store purchase token or transaction ID has already been used for a course purchase.',
      );
    }
  }
}
