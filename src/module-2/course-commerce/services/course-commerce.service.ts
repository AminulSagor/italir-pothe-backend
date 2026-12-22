import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomUUID } from 'crypto';
import { DataSource, EntityManager, Repository } from 'typeorm';

import { Course, CourseStatus } from '../../courses/entities/course.entity';
import {
  VerifyCourseAppStorePurchaseDto,
  VerifyCourseGooglePlayPurchaseDto,
  CourseQuoteQueryDto,
  CreateCoursePurchaseOrderDto,
  MyEnrollmentQueryDto,
  PurchaseHistoryQueryDto,
  RedeemCourseAppStoreOfferCodeDto,
} from '../dto/course-commerce.dto';
import { CourseEnrollment } from '../entities/course-enrollment.entity';
import { CourseOrderProviderSnapshot } from '../entities/course-order-provider-snapshot.entity';
import { CourseOrderProviderTransaction } from '../entities/course-order-provider-transaction.entity';
import { CoursePaymentAttempt } from '../entities/course-payment-attempt.entity';
import { CoursePurchaseOrder } from '../entities/course-purchase-order.entity';
import { CourseProviderProduct } from '../entities/course-provider-product.entity';
import { DemoPaymentGatewayService } from '../providers/demo-payment-gateway.service';
import { FOREX_RATE_PROVIDER } from '../providers/forex-rate-provider';
import type { ForexRateProvider } from '../providers/forex-rate-provider';
import {
  CommerceCurrency,
  type ArchivedCourseAppleOffer,
  CourseAccessType,
  CourseEnrollmentStatus,
  CoursePaymentAttemptStatus,
  CoursePaymentProvider,
  CourseProviderEnvironment,
  CourseProviderProductType,
  CourseProviderVerificationStatus,
  CoursePurchaseStatus,
} from '../types/course-commerce.type';
import {
  calculatePercentageDiscount,
  convertEurToBdt,
  isPositiveMoney,
  normalizeMoney,
  subtractMoney,
  zeroMoney,
} from 'src/common/utils/commerce-money.util';
import { StorePackageProviderProduct } from 'src/package-store/entities/store-package-provider-product.entity';
import { StoreOrderProviderTransaction } from 'src/package-store/entities/store-order-provider-transaction.entity';
import { GooglePlayBillingService } from 'src/billing/google-play/google-play-billing.service';
import type { GooglePlaySubscriptionPurchaseV2 } from 'src/billing/types/google-play-billing.type';
import { GooglePlaySubscriptionNotificationType } from 'src/billing/types/google-play-rtdn.type';
import { AppStoreBillingService } from 'src/billing/app-store/services/app-store-billing.service';
import { Environment, OfferType, Type } from '@apple/app-store-server-library';
import { InfluencerHubService } from 'src/influencer-hub/services/influencer-hub.service';
import { CourseDeviceAuthorization } from 'src/course-device-access/entities/course-device-authorization.entity';
import { CourseDeviceRequest } from 'src/course-device-access/entities/course-device-request.entity';
import {
  CourseDeviceAuthorizationStatus,
  CourseDeviceRequestStatus,
} from 'src/course-device-access/enums/course-device-access.enums';
import {
  InfluencerBillingProvider,
  InfluencerCouponAccessType,
  InfluencerCouponOwnerType,
  InfluencerCouponProductDomain,
  InfluencerOrderDomain,
  AppStoreCouponOfferType,
  type InfluencerCheckoutCouponResolution,
} from 'src/influencer-hub/types/influencer-hub.type';
import { ProEntitlementRealtimeService } from 'src/pro-entitlements/services/pro-entitlement-realtime.service';

type CalculatedCourseQuote = {
  basePriceEur: string;
  couponCode: string | null;
  discountPercentage: number;
  discountAmountEur: string;
  payableAmountEur: string;
  selectedCurrency: CommerceCurrency;
  forexRate: string | null;
  originalAmount: string;
  discountAmount: string;
  payableAmount: string;
};

@Injectable()
export class CourseCommerceService {
  private readonly logger = new Logger(CourseCommerceService.name);
  constructor(
    @InjectRepository(Course)
    private readonly courseRepository: Repository<Course>,

    @InjectRepository(CoursePurchaseOrder)
    private readonly purchaseOrderRepository: Repository<CoursePurchaseOrder>,

    @InjectRepository(CourseEnrollment)
    private readonly enrollmentRepository: Repository<CourseEnrollment>,

    @InjectRepository(StorePackageProviderProduct)
    private readonly storePackageProviderProductRepository: Repository<StorePackageProviderProduct>,

    @InjectRepository(StoreOrderProviderTransaction)
    private readonly storeOrderProviderTransactionRepository: Repository<StoreOrderProviderTransaction>,

    private readonly appStoreBillingService: AppStoreBillingService,

    private readonly dataSource: DataSource,

    private readonly demoPaymentGateway: DemoPaymentGatewayService,

    private readonly googlePlayBillingService: GooglePlayBillingService,

    private readonly influencerHubService: InfluencerHubService,

    @Inject(FOREX_RATE_PROVIDER)
    private readonly forexRateProvider: ForexRateProvider,

    @Optional()
    private readonly configService?: ConfigService,

    @Optional()
    private readonly proEntitlementRealtime?: ProEntitlementRealtimeService,
  ) {}

  async synchronizeGooglePlaySubscriptionFromRtdn(params: {
    orderId: string;
    purchaseToken: string;
    purchase: GooglePlaySubscriptionPurchaseV2;
    notificationType: GooglePlaySubscriptionNotificationType;
    eventTime: Date;
  }): Promise<{
    userId: string;
    changed: boolean;
    ignored: boolean;
    expiresAt: Date;
  }> {
    const lineItems = params.purchase.lineItems ?? [];
    if (lineItems.length !== 1) {
      throw new BadRequestException(
        'Google Play course subscription must contain exactly one line item.',
      );
    }
    const lineItem = lineItems[0];
    const expiresAt = lineItem.expiryTime
      ? new Date(lineItem.expiryTime)
      : new Date(Number.NaN);
    if (Number.isNaN(expiresAt.getTime())) {
      throw new BadRequestException(
        'Google Play course subscription expiry is invalid.',
      );
    }
    const tokenHash = this.googlePlayBillingService.hashPurchaseToken(
      params.purchaseToken,
    );
    const linkedTokenHash = params.purchase.linkedPurchaseToken
      ? this.googlePlayBillingService.hashPurchaseToken(
          params.purchase.linkedPurchaseToken,
        )
      : null;

    const result = await this.dataSource.transaction(async (manager) => {
      const order = await manager
        .getRepository(CoursePurchaseOrder)
        .createQueryBuilder('purchaseOrder')
        .setLock('pessimistic_write')
        .where('purchaseOrder.id = :orderId', { orderId: params.orderId })
        .getOne();
      if (!order) throw new NotFoundException('Purchase order not found.');
      if (!order.courseId) {
        throw new ConflictException('Course purchase is detached from a course.');
      }

      const [snapshot, transaction] = await Promise.all([
        manager.getRepository(CourseOrderProviderSnapshot).findOneBy({
          orderId: order.id,
        }),
        manager.getRepository(CourseOrderProviderTransaction).findOneBy({
          orderId: order.id,
        }),
      ]);
      if (!snapshot || !transaction) {
        throw new ConflictException(
          'Course subscription is missing provider verification records.',
        );
      }
      const rawPreviousTokenHashes =
        transaction.verificationPayload?.previousPurchaseTokenHashes;
      const previousTokenHashes = Array.isArray(rawPreviousTokenHashes)
        ? rawPreviousTokenHashes.filter(
            (value): value is string => typeof value === 'string',
          )
        : [];
      if (previousTokenHashes.includes(tokenHash)) {
        return {
          userId: order.userId,
          changed: false,
          ignored: true,
          expiresAt: order.entitlementExpiresAt ?? expiresAt,
        };
      }
      if (
        order.paymentProvider !== CoursePaymentProvider.GOOGLE_PLAY ||
        snapshot.accessType !== CourseAccessType.TIME_LIMITED ||
        transaction.verificationStatus !==
          CourseProviderVerificationStatus.VERIFIED ||
        transaction.verifiedAt == null ||
        transaction.providerTransactionId == null ||
        (transaction.tokenHash !== tokenHash &&
          transaction.tokenHash !== linkedTokenHash)
      ) {
        throw new ConflictException(
          'Course subscription lacks matching verified transaction evidence.',
        );
      }
      const expectedAccountId = createHash('sha256')
        .update(order.userId)
        .digest('hex');
      const accountId =
        params.purchase.externalAccountIdentifiers?.obfuscatedExternalAccountId
          ?.trim()
          .toLowerCase() ?? '';
      if (
        lineItem.productId !== snapshot.productId ||
        (snapshot.basePlanId &&
          lineItem.offerDetails?.basePlanId !== snapshot.basePlanId) ||
        accountId !== expectedAccountId
      ) {
        throw new BadRequestException(
          'Google Play course subscription does not match the verified order.',
        );
      }

      const state = params.purchase.subscriptionState;
      const evaluatedAt = new Date();
      const revoked =
        params.notificationType ===
        GooglePlaySubscriptionNotificationType.REVOKED;
      const suspended =
        state === 'SUBSCRIPTION_STATE_ON_HOLD' ||
        state === 'SUBSCRIPTION_STATE_PAUSED' ||
        state === 'SUBSCRIPTION_STATE_PENDING' ||
        state === 'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED';
      const providerActive =
        !revoked &&
        !suspended &&
        (
          state === 'SUBSCRIPTION_STATE_ACTIVE' ||
          state === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' ||
          state === 'SUBSCRIPTION_STATE_CANCELED'
        ) &&
        expiresAt.getTime() > evaluatedAt.getTime();
      const effectiveExpiry = providerActive
        ? expiresAt
        : new Date(Math.min(expiresAt.getTime(), params.eventTime.getTime()));
      const previousExpiry = order.entitlementExpiresAt?.getTime() ?? 0;
      order.entitlementExpiresAt = effectiveExpiry;
      await manager.getRepository(CoursePurchaseOrder).save(order);

      transaction.verificationPayload = {
        ...(transaction.verificationPayload ?? {}),
        previousPurchaseTokenHashes:
          transaction.tokenHash && transaction.tokenHash !== tokenHash
            ? [...new Set([...previousTokenHashes, transaction.tokenHash])]
            : previousTokenHashes,
        source: 'google_play_developer_api_subscription_rtdn',
        subscriptionState: state ?? null,
        notificationType: params.notificationType,
        expiryTime: expiresAt.toISOString(),
        synchronizedAt: params.eventTime.toISOString(),
      };
      transaction.tokenHash = tokenHash;
      if (lineItem.latestSuccessfulOrderId) {
        transaction.providerTransactionId = lineItem.latestSuccessfulOrderId;
      }
      await manager.getRepository(CourseOrderProviderTransaction).save(
        transaction,
      );
      await this.reconcileCourseEnrollmentFromAuthoritativeSources(manager, {
        userId: order.userId,
        courseId: order.courseId,
        evaluatedAt,
      });
      return {
        userId: order.userId,
        changed: previousExpiry !== effectiveExpiry.getTime(),
        ignored: false,
        expiresAt: effectiveExpiry,
      };
    });

    if (result.changed && !result.ignored) {
      this.proEntitlementRealtime?.notifyUser(
        result.userId,
        'google_play_course_subscription_changed',
      );
    }
    return result;
  }

  async getQuote(userId: string, courseId: string, query: CourseQuoteQueryDto) {
    const course = await this.getPublishedCourse(courseId);

    let providerProduct: CourseProviderProduct | null = null;
    let selectedProviderProductId: string | null = null;

    if (!course.isFree) {
      if (!query.provider) {
        throw new BadRequestException(
          'Payment provider is required for a paid course. ' +
            'Use provider=google_play on Android or provider=app_store on iOS.',
        );
      }

      providerProduct = this.requireRegularProviderProduct(
        course,
        query.provider,
        undefined,
        query.providerProductId,
      );
      selectedProviderProductId = providerProduct.id;
    }

    const currency = query.currency ?? CommerceCurrency.EUR;

    let couponResolution: InfluencerCheckoutCouponResolution | null = null;
    let quote: CalculatedCourseQuote;

    if (query.couponCode?.trim()) {
      if (!providerProduct) {
        throw new BadRequestException(
          'Payment provider is required before applying a coupon.',
        );
      }
      couponResolution =
        await this.influencerHubService.resolveCouponForCheckout({
          couponCode: query.couponCode,
          productDomain: InfluencerCouponProductDomain.COURSE,
          productId: course.id,
          provider: query.provider as unknown as InfluencerBillingProvider,
          accessType:
            providerProduct.accessType as unknown as InfluencerCouponAccessType,
          durationDays: providerProduct.durationDays,
          regularProviderProductId: providerProduct.productId,
          regularProviderBasePlanId: providerProduct.basePlanId,
          providerOfferId: providerProduct.offerId,
          appStoreOfferType: AppStoreCouponOfferType.OFFER_CODE,
          basePriceEur: course.price ?? '0.00',
        });

      providerProduct = this.requireCouponProviderProduct(
        course,
        query.provider,
        couponResolution,
      );

      quote = await this.buildCourseQuoteFromInfluencerResolution(
        couponResolution,
        query.currency ?? CommerceCurrency.EUR,
      );
    } else {
      quote = await this.calculateQuote(course, currency);
    }

    const enrollment = await this.enrollmentRepository.findOne({
      where: {
        userId,
        courseId,
        status: CourseEnrollmentStatus.ACTIVE,
      },
    });

    return {
      course: {
        id: course.id,
        title: course.title,
        subtitle: course.subtitle,
        isFree: course.isFree,
      },

      storeProduct: providerProduct
        ? {
            ...this.mapProviderProduct(providerProduct),
            productId:
              couponResolution?.discountedProviderProductId ??
              providerProduct.productId,
            basePlanId:
              couponResolution?.providerBasePlanId ??
              providerProduct.basePlanId,
            offerId:
              couponResolution?.providerOfferId ??
              (providerProduct.provider === CoursePaymentProvider.APP_STORE
                ? null
                : providerProduct.offerId),
            offerType: couponResolution?.appStoreOfferType ?? null,
          }
        : null,
      selectedProviderProductId,

      baseCurrency: CommerceCurrency.EUR,
      selectedCurrency: quote.selectedCurrency,
      basePriceEur: quote.basePriceEur,
      originalAmount: quote.originalAmount,
      couponCode: quote.couponCode,
      discountPercentage: quote.discountPercentage,
      discountAmount: quote.discountAmount,
      payableAmount: quote.payableAmount,
      discountAmountEur: quote.discountAmountEur,
      payableAmountEur: quote.payableAmountEur,
      forexRate: quote.forexRate,
      alreadyEnrolled: this.hasEnrollmentAccess(enrollment),

      purchaseOptions: (course.providerProducts ?? [])
        .filter((item) => item.isActive && item.provider === query.provider)
        .filter((item) => !this.isCouponProviderProduct(item))
        .map((item) => this.mapProviderProduct(item)),

      supportedProviders: (course.providerProducts ?? [])
        .filter((item) => item.isActive)
        .filter((item) => !this.isCouponProviderProduct(item))
        .map((item) => this.mapProviderProduct(item)),

      developmentVerification:
        query.provider === CoursePaymentProvider.GOOGLE_PLAY
          ? !this.googlePlayBillingService.isRealVerificationEnabled()
          : query.provider === CoursePaymentProvider.APP_STORE
            ? this.demoPaymentGateway.isDemoModeEnabled()
            : false,

      pricingNote:
        couponResolution?.taxWarning ??
        'Google Play or App Store controls the final localized amount charged.',
    };
  }

  async createOrder(userId: string, dto: CreateCoursePurchaseOrderDto) {
    return this.createCourseOrder(userId, dto);
  }

  // The archive is supplied only by the verified StoreKit recovery path.
  // Keep it outside the client-controlled order DTO.
  private async createCourseOrder(
    userId: string,
    dto: CreateCoursePurchaseOrderDto,
    archivedOffer?: ArchivedCourseAppleOffer,
  ) {
    const course = await this.getPublishedCourse(dto.courseId);

    if (course.isFree) {
      throw new BadRequestException(
        'This course is free and does not require a purchase order.',
      );
    }

    const regularProviderProduct = this.requireRegularProviderProduct(
      course,
      dto.paymentProvider,
      undefined,
      dto.providerProductId,
    );

    let providerProduct = regularProviderProduct;
    let checkoutProductId = dto.productId.trim();
    let checkoutBasePlanId = regularProviderProduct.basePlanId;
    let checkoutOfferId =
      regularProviderProduct.provider === CoursePaymentProvider.APP_STORE
        ? null
        : regularProviderProduct.offerId;
    let couponResolution: InfluencerCheckoutCouponResolution | null = null;

    const existingEnrollment = await this.enrollmentRepository.findOne({
      where: {
        userId,
        courseId: course.id,
      },
    });

    if (
      this.hasEnrollmentAccess(existingEnrollment) &&
      existingEnrollment?.accessType === CourseAccessType.LIFETIME
    ) {
      throw new ConflictException(
        'You already have lifetime access to this course.',
      );
    }

    const existingOrder = await this.purchaseOrderRepository.findOne({
      where: {
        userId,
        idempotencyKey: dto.idempotencyKey,
      },
      relations: {
        course: true,
        providerSnapshot: true,
        providerTransaction: true,
      },
    });

    if (existingOrder) {
      this.assertIdempotentOrderMatches(existingOrder, dto);

      const response = await this.buildOrderResponse(existingOrder);

      const googlePlayObfuscatedAccountId =
        existingOrder.paymentProvider === CoursePaymentProvider.GOOGLE_PLAY
          ? (existingOrder.providerTransaction.obfuscatedAccountId ??
            createHash('sha256').update(existingOrder.userId).digest('hex'))
          : null;

      if (
        existingOrder.status === CoursePurchaseStatus.PENDING ||
        existingOrder.status === CoursePurchaseStatus.PROCESSING
      ) {
        return {
          ...response,
          googlePlayObfuscatedAccountId,
          checkoutAction:
            this.demoPaymentGateway.buildCheckoutAction(existingOrder),
        };
      }

      return {
        ...response,
        googlePlayObfuscatedAccountId,
      };
    }

    const selectedCurrency = dto.currency ?? CommerceCurrency.EUR;
    let quote: CalculatedCourseQuote;

    if (archivedOffer) {
      if (
        dto.paymentProvider !== CoursePaymentProvider.APP_STORE ||
        !dto.couponCode ||
        regularProviderProduct.id !== dto.providerProductId ||
        regularProviderProduct.productId !== checkoutProductId ||
        regularProviderProduct.accessType !== archivedOffer.accessType ||
        regularProviderProduct.durationDays !== archivedOffer.durationDays
      ) {
        throw new ConflictException(
          'The archived Apple offer does not match this course access option.',
        );
      }
      checkoutOfferId = archivedOffer.offerId;
      const percentage = this.parseCouponPercentage(dto.couponCode);
      const amounts = calculatePercentageDiscount({
        baseAmount: normalizeMoney(archivedOffer.basePriceEur),
        percentage,
      });
      quote = {
        couponCode: dto.couponCode,
        basePriceEur: amounts.baseAmount,
        discountPercentage: percentage,
        discountAmountEur: amounts.discountAmount,
        payableAmountEur: amounts.payableAmount,
        selectedCurrency: CommerceCurrency.EUR,
        forexRate: null,
        originalAmount: amounts.baseAmount,
        discountAmount: amounts.discountAmount,
        payableAmount: amounts.payableAmount,
      };
    } else if (dto.couponCode?.trim()) {
      couponResolution =
        await this.influencerHubService.resolveCouponForCheckout({
          couponCode: dto.couponCode,
          productDomain: InfluencerCouponProductDomain.COURSE,
          productId: course.id,
          provider: dto.paymentProvider as unknown as InfluencerBillingProvider,
          accessType:
            regularProviderProduct.accessType as unknown as InfluencerCouponAccessType,
          durationDays: regularProviderProduct.durationDays,
          regularProviderProductId: regularProviderProduct.productId,
          regularProviderBasePlanId: regularProviderProduct.basePlanId,
          providerOfferId: regularProviderProduct.offerId,
          appStoreOfferType: AppStoreCouponOfferType.OFFER_CODE,
          basePriceEur: course.price ?? '0.00',
        });

      checkoutProductId = couponResolution.discountedProviderProductId;

      providerProduct = this.requireCouponProviderProduct(
        course,
        dto.paymentProvider,
        couponResolution,
      );

      checkoutBasePlanId = providerProduct.basePlanId;
      checkoutOfferId = couponResolution.providerOfferId;

      if (dto.productId.trim() !== checkoutProductId) {
        throw new BadRequestException(
          'The selected store product does not match the validated coupon discount product.',
        );
      }

      quote = await this.buildCourseQuoteFromInfluencerResolution(
        couponResolution,
        selectedCurrency,
      );
    } else {
      providerProduct = this.requireActiveProviderProduct(
        course,
        dto.paymentProvider,
        dto.productId,
        dto.providerProductId,
      );

      checkoutProductId = providerProduct.productId;
      checkoutBasePlanId = providerProduct.basePlanId;
      checkoutOfferId =
        providerProduct.provider === CoursePaymentProvider.APP_STORE
          ? null
          : providerProduct.offerId;

      quote = await this.calculateQuote(course, selectedCurrency);
    }

    await this.assertProductNotMappedToPackage(
      dto.paymentProvider,
      checkoutProductId,
    );

    const googlePlayObfuscatedAccountId =
      providerProduct.provider === CoursePaymentProvider.GOOGLE_PLAY
        ? createHash('sha256').update(userId).digest('hex')
        : null;

    const orderId = await this.dataSource.transaction(async (manager) => {
      const orderRepository = manager.getRepository(CoursePurchaseOrder);
      const providerSnapshotRepository = manager.getRepository(
        CourseOrderProviderSnapshot,
      );
      const providerTransactionRepository = manager.getRepository(
        CourseOrderProviderTransaction,
      );

      const order = await orderRepository.save(
        orderRepository.create({
          orderNumber: this.generateOrderNumber(),
          userId,
          courseId: course.id,
          basePriceEur: quote.basePriceEur,
          couponCodeSnapshot: quote.couponCode,
          discountPercentage: quote.discountPercentage,
          discountAmountEur: quote.discountAmountEur,
          payableAmountEur: quote.payableAmountEur,
          paymentCurrency: quote.selectedCurrency,
          forexRateSnapshot: quote.forexRate,
          paymentAmount: quote.payableAmount,
          paymentProvider: providerProduct.provider,
          status: CoursePurchaseStatus.PENDING,
          idempotencyKey: dto.idempotencyKey,
          paidAt: null,
          refundedAt: null,
          entitlementExpiresAt: null,
        }),
      );

      await providerSnapshotRepository.save(
        providerSnapshotRepository.create({
          orderId: order.id,
          providerProductId: providerProduct.id,
          provider: providerProduct.provider,
          productId: checkoutProductId,
          productType: providerProduct.productType,
          accessType: providerProduct.accessType,
          durationDays: providerProduct.durationDays,
          basePlanId: checkoutBasePlanId,
          offerId: checkoutOfferId,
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
          environment: CourseProviderEnvironment.DEVELOPMENT,
          verificationStatus: CourseProviderVerificationStatus.PENDING,
          verifiedAt: null,
          verificationPayload: null,
        }),
      );

      if (couponResolution) {
        await this.influencerHubService.recordPendingOrderAttribution(manager, {
          userId,
          orderDomain: InfluencerOrderDomain.COURSE,
          orderId: order.id,
          productId: course.id,
          resolution: couponResolution,
        });
      }

      return order.id;
    });

    const savedOrder = await this.getOwnedOrder(userId, orderId);

    return {
      ...(await this.buildOrderResponse(savedOrder)),
      googlePlayObfuscatedAccountId,
      checkoutAction: this.demoPaymentGateway.buildCheckoutAction(savedOrder),
    };
  }

  async verifyGooglePlayPurchase(params: {
    userId: string;
    orderId: string;
    dto: VerifyCourseGooglePlayPurchaseDto;
    source?: 'APP_VERIFY' | 'RTDN';
  }) {
    const source = params.source ?? 'APP_VERIFY';
    const productId = params.dto.productId.trim();
    const purchaseToken = params.dto.purchaseToken.trim();

    // Never log the actual purchase token.
    const tokenRef = createHash('sha256')
      .update(purchaseToken)
      .digest('hex')
      .slice(0, 12);

    let currentStep = 'LOAD_ORDER';

    try {
      const order = await this.getOwnedOrder(params.userId, params.orderId);

      this.logger.log({
        source,
        step: 'START',
        orderId: order.id,
        userId: order.userId,
        orderStatus: order.status,
        productId,
        tokenRef,
        timestamp: new Date().toISOString(),
      });

      currentStep = 'VALIDATE_PROVIDER';

      this.assertConfirmableProvider(order, CoursePaymentProvider.GOOGLE_PLAY);

      if (productId !== order.providerSnapshot.productId) {
        throw new BadRequestException(
          'Google Play product ID does not match the ordered course.',
        );
      }

      /*
       * Development/demo verification flow
       */
      if (!this.googlePlayBillingService.isRealVerificationEnabled()) {
        currentStep = 'DEMO_MODE_VALIDATION';

        this.demoPaymentGateway.assertDemoModeEnabled();

        const tokenHash = createHash('sha256')
          .update(purchaseToken)
          .digest('hex');

        const providerReference =
          params.dto.transactionId?.trim() || `google-play:${tokenHash}`;

        this.logger.log({
          source,
          step: 'MARK_PROVIDER_TRANSACTION_START',
          mode: 'DEVELOPMENT',
          orderId: order.id,
          tokenRef,
          providerReference,
        });

        currentStep = 'MARK_PROVIDER_TRANSACTION';

        await this.markProviderTransactionVerified({
          order,
          tokenHash,
          providerTransactionId: providerReference,
          environment: CourseProviderEnvironment.DEVELOPMENT,
          payload: {
            source: 'development_google_play_verifier',
          },
        });

        this.logger.log({
          source,
          step: 'MARK_PROVIDER_TRANSACTION_SUCCESS',
          mode: 'DEVELOPMENT',
          orderId: order.id,
          tokenRef,
        });

        this.logger.log({
          source,
          step: 'COMPLETE_PAYMENT_START',
          mode: 'DEVELOPMENT',
          orderId: order.id,
          tokenRef,
        });

        currentStep = 'COMPLETE_PAYMENT';

        const completion = await this.completePayment({
          orderId: order.id,
          provider: CoursePaymentProvider.GOOGLE_PLAY,
          providerReference,
        });

        this.logger.log({
          source,
          step: 'COMPLETE_PAYMENT_SUCCESS',
          mode: 'DEVELOPMENT',
          orderId: order.id,
          tokenRef,
          orderStatus: completion.order.status,
          enrollmentStatus: completion.enrollment.status,
          timestamp: new Date().toISOString(),
        });

        return completion;
      }

      /*
       * Real Google Play verification flow
       */
      const expectedObfuscatedAccountId = createHash('sha256')
        .update(order.userId)
        .digest('hex');

      if (order.providerSnapshot.accessType === CourseAccessType.TIME_LIMITED) {
        currentStep = 'GOOGLE_SUBSCRIPTION_VERIFY';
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
        const verifiedExpiresAt = new Date(verifiedSubscription.expiresAt);
        const payload = {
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
        };

        const restoredCompletion =
          await this.restoreExistingGooglePlayCoursePurchase({
            currentOrder: order,
            tokenHash: verifiedSubscription.purchaseTokenHash,
            providerReference,
            environment: verifiedSubscription.isTestPurchase
              ? CourseProviderEnvironment.SANDBOX
              : CourseProviderEnvironment.PRODUCTION,
            payload,
            verifiedExpiresAt,
          });

        const completion =
          restoredCompletion ??
          (await (async () => {
            await this.markProviderTransactionVerified({
              order,
              tokenHash: verifiedSubscription.purchaseTokenHash,
              providerTransactionId: providerReference,
              environment: verifiedSubscription.isTestPurchase
                ? CourseProviderEnvironment.SANDBOX
                : CourseProviderEnvironment.PRODUCTION,
              payload,
            });
            return this.completePayment({
              orderId: order.id,
              provider: CoursePaymentProvider.GOOGLE_PLAY,
              providerReference,
              verifiedExpiresAt,
            });
          })());

        const acknowledgement =
          await this.googlePlayBillingService.acknowledgeSubscription({
            subscriptionId: order.providerSnapshot.productId,
            purchaseToken,
          });

        return {
          ...completion,
          googlePlayProcessing: {
            type: 'subscription',
            acknowledged: acknowledgement.acknowledged,
            alreadyAcknowledged: acknowledgement.alreadyAcknowledged,
          },
        };
      }

      if (
        order.providerSnapshot.productType !==
        CourseProviderProductType.NON_CONSUMABLE
      ) {
        throw new BadRequestException(
          'A lifetime course must use a non-consumable Google Play product.',
        );
      }

      this.logger.log({
        source,
        step: 'GOOGLE_VERIFY_START',
        orderId: order.id,
        productId,
        tokenRef,
        timestamp: new Date().toISOString(),
      });

      currentStep = 'GOOGLE_VERIFY';

      const verifiedPurchase =
        await this.googlePlayBillingService.verifyOneTimeProduct({
          purchaseToken,
          expectedProductId: order.providerSnapshot.productId,
          expectedOfferId: order.providerSnapshot.offerId,
          expectedObfuscatedAccountId,
        });

      this.logger.log({
        source,
        step: 'GOOGLE_VERIFY_SUCCESS',
        orderId: order.id,
        productId: verifiedPurchase.productId,
        tokenRef,
        googleOrderId: verifiedPurchase.orderId,
        purchaseState: verifiedPurchase.purchaseState,
        acknowledgementState: verifiedPurchase.acknowledgementState,
        consumptionState: verifiedPurchase.consumptionState,
        quantity: verifiedPurchase.quantity,
        isTestPurchase: verifiedPurchase.isTestPurchase,
        timestamp: new Date().toISOString(),
      });

      currentStep = 'VALIDATE_VERIFIED_PURCHASE';

      if (verifiedPurchase.quantity !== 1) {
        throw new BadRequestException(
          'Course purchases must have a quantity of exactly one.',
        );
      }

      const providerReference =
        verifiedPurchase.orderId ||
        `google-play:${verifiedPurchase.purchaseTokenHash}`;

      currentStep = 'RESTORE_EXISTING_PURCHASE';

      const restoredCompletion =
        await this.restoreExistingGooglePlayCoursePurchase({
          currentOrder: order,
          tokenHash: verifiedPurchase.purchaseTokenHash,
          providerReference,
          environment: verifiedPurchase.isTestPurchase
            ? CourseProviderEnvironment.SANDBOX
            : CourseProviderEnvironment.PRODUCTION,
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
            restoredFromExistingOrder: true,
          },
        });

      if (restoredCompletion) {
        this.logger.log({
          source,
          step: 'RESTORE_EXISTING_PURCHASE_SUCCESS',
          requestedOrderId: order.id,
          restoredOrderId: restoredCompletion.order.id,
          tokenRef,
          timestamp: new Date().toISOString(),
        });

        currentStep = 'ACKNOWLEDGE_RESTORED_PURCHASE';

        const acknowledgement =
          await this.googlePlayBillingService.acknowledgeOneTimeProduct({
            productId: order.providerSnapshot.productId,
            purchaseToken,
          });

        return {
          ...restoredCompletion,
          googlePlayProcessing: {
            acknowledged: acknowledgement.acknowledged,
            alreadyAcknowledged: acknowledgement.alreadyAcknowledged,
          },
        };
      }

      this.logger.log({
        source,
        step: 'MARK_PROVIDER_TRANSACTION_START',
        orderId: order.id,
        tokenRef,
        providerReference,
        timestamp: new Date().toISOString(),
      });

      currentStep = 'MARK_PROVIDER_TRANSACTION';

      await this.markProviderTransactionVerified({
        order,
        tokenHash: verifiedPurchase.purchaseTokenHash,
        providerTransactionId: providerReference,
        environment: verifiedPurchase.isTestPurchase
          ? CourseProviderEnvironment.SANDBOX
          : CourseProviderEnvironment.PRODUCTION,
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
        },
      });

      this.logger.log({
        source,
        step: 'MARK_PROVIDER_TRANSACTION_SUCCESS',
        orderId: order.id,
        tokenRef,
        providerReference,
        timestamp: new Date().toISOString(),
      });

      this.logger.log({
        source,
        step: 'COMPLETE_PAYMENT_START',
        orderId: order.id,
        tokenRef,
        timestamp: new Date().toISOString(),
      });

      currentStep = 'COMPLETE_PAYMENT';

      const completion = await this.completePayment({
        orderId: order.id,
        provider: CoursePaymentProvider.GOOGLE_PLAY,
        providerReference,
      });

      this.logger.log({
        source,
        step: 'COMPLETE_PAYMENT_SUCCESS',
        orderId: order.id,
        tokenRef,
        orderStatus: completion.order.status,
        enrollmentStatus: completion.enrollment.status,
        timestamp: new Date().toISOString(),
      });

      this.logger.log({
        source,
        step: 'ACKNOWLEDGE_START',
        orderId: order.id,
        productId: order.providerSnapshot.productId,
        tokenRef,
        timestamp: new Date().toISOString(),
      });

      currentStep = 'ACKNOWLEDGE';

      const acknowledgement =
        await this.googlePlayBillingService.acknowledgeOneTimeProduct({
          productId: order.providerSnapshot.productId,
          purchaseToken,
        });

      this.logger.log({
        source,
        step: 'ACKNOWLEDGE_SUCCESS',
        orderId: order.id,
        tokenRef,
        acknowledged: acknowledgement.acknowledged,
        alreadyAcknowledged: acknowledgement.alreadyAcknowledged,
        timestamp: new Date().toISOString(),
      });

      this.logger.log({
        source,
        step: 'PURCHASE_PROCESSING_SUCCESS',
        orderId: order.id,
        tokenRef,
        finalOrderStatus: completion.order.status,
        finalEnrollmentStatus: completion.enrollment.status,
        timestamp: new Date().toISOString(),
      });

      return {
        ...completion,
        googlePlayProcessing: {
          acknowledged: acknowledgement.acknowledged,
          alreadyAcknowledged: acknowledgement.alreadyAcknowledged,
        },
      };
    } catch (error: unknown) {
      const failure = this.extractHttpFailure(error);

      if (this.isPermanentGooglePlayVerificationFailure(failure.code)) {
        try {
          await this.markGooglePlayOrderFailed({
            orderId: params.orderId,
            tokenRef,
            failureCode: failure.code as string,
            failureMessage: failure.message,
          });
        } catch (markFailureError) {
          this.logger.error({
            source,
            step: 'MARK_GOOGLE_PLAY_ORDER_FAILED_ERROR',
            orderId: params.orderId,
            tokenRef,
            message:
              markFailureError instanceof Error
                ? markFailureError.message
                : String(markFailureError),
            stack:
              markFailureError instanceof Error
                ? markFailureError.stack
                : undefined,
          });
        }
      }

      const googleError = error as {
        response?: {
          status?: number;
          data?: unknown;
        };
        status?: number;
        statusCode?: number;
      };

      this.logger.error({
        source,
        step: 'PURCHASE_PROCESSING_FAILED',
        failedAt: currentStep,
        orderId: params.orderId,
        userId: params.userId,
        productId,
        tokenRef,
        transactionId: params.dto.transactionId?.trim(),
        errorName: error instanceof Error ? error.name : 'UnknownError',
        errorCode: failure.code,
        message: failure.message,
        status:
          failure.status ??
          googleError.response?.status ??
          googleError.status ??
          googleError.statusCode,
        googleResponse: googleError.response?.data,
        stack: error instanceof Error ? error.stack : undefined,
        timestamp: new Date().toISOString(),
      });

      throw error;
    }
  }

  async verifyAppStorePurchase(params: {
    userId: string;
    orderId: string;
    dto: VerifyCourseAppStorePurchaseDto;
  }) {
    const order = await this.getOwnedOrder(params.userId, params.orderId);

    this.assertConfirmableProvider(order, CoursePaymentProvider.APP_STORE);

    const productId = params.dto.productId.trim();

    if (productId !== order.providerSnapshot.productId) {
      throw new BadRequestException(
        'App Store product ID does not match the ordered course.',
      );
    }

    if (
      order.providerSnapshot.accessType === CourseAccessType.LIFETIME &&
      order.providerSnapshot.productType !==
        CourseProviderProductType.NON_CONSUMABLE
    ) {
      throw new BadRequestException(
        'A lifetime course must use a non-consumable App Store product.',
      );
    }

    /*
     * Keep the existing development mode until the
     * Apple configuration is ready.
     */
    if (!this.appStoreBillingService.isRealVerificationEnabled()) {
      this.demoPaymentGateway.assertDemoModeEnabled();

      const providerReference = params.dto.transactionId.trim();

      const tokenHash = createHash('sha256')
        .update(params.dto.signedTransactionInfo)
        .digest('hex');

      await this.markProviderTransactionVerified({
        order,

        tokenHash,

        providerTransactionId: providerReference,

        environment: CourseProviderEnvironment.DEVELOPMENT,

        payload: {
          source: 'development_storekit_verifier',

          signedTransactionProvided: true,
        },
      });

      return this.completePayment({
        orderId: order.id,

        provider: CoursePaymentProvider.APP_STORE,

        providerReference,
      });
    }

    const verified = await this.appStoreBillingService.verifyTransaction({
      signedTransactionInfo: params.dto.signedTransactionInfo,

      expectedTransactionId: params.dto.transactionId,

      expectedProductId: order.providerSnapshot.productId,

      /*
       * The Flutter StoreKit purchase must pass
       * appAccountToken = order.id.
       */
      expectedAppAccountToken: order.id,

      expectedType:
        order.providerSnapshot.accessType === CourseAccessType.TIME_LIMITED
          ? Type.NON_RENEWING_SUBSCRIPTION
          : Type.NON_CONSUMABLE,

      expectedOfferId:
        order.couponCodeSnapshot && order.providerSnapshot.offerId
          ? order.providerSnapshot.offerId
          : null,

      expectedOfferType:
        order.couponCodeSnapshot && order.providerSnapshot.offerId
          ? OfferType.OFFER_CODE
          : null,
    });

    const tokenHash = this.appStoreBillingService.hash(
      verified.originalTransactionId,
    );

    await this.markProviderTransactionVerified({
      order,

      tokenHash,

      providerTransactionId: verified.transactionId,

      providerPriceMilliunits: verified.priceMilliunits,

      providerCurrency: verified.currency,

      environment:
        verified.environment === Environment.PRODUCTION
          ? CourseProviderEnvironment.PRODUCTION
          : CourseProviderEnvironment.SANDBOX,

      payload: {
        source: 'app_store_server_api',

        ...verified.sanitizedPayload,
      },
    });

    return this.completePayment({
      orderId: order.id,

      provider: CoursePaymentProvider.APP_STORE,

      providerReference: verified.transactionId,

      verifiedExpiresAt:
        order.providerSnapshot.accessType === CourseAccessType.TIME_LIMITED
          ? verified.expiresDate
          : null,
    });
  }

  async redeemAppStoreOfferCode(params: {
    userId: string;
    dto: RedeemCourseAppStoreOfferCodeDto;
  }) {
    const dto = params.dto;
    let order: CoursePurchaseOrder;

    if (dto.pendingOrderId) {
      order = await this.getOwnedOrder(params.userId, dto.pendingOrderId);
      this.assertConfirmableProvider(order, CoursePaymentProvider.APP_STORE);
    } else {
      const discovered = await this.appStoreBillingService.verifyTransaction({
        signedTransactionInfo: dto.signedTransactionInfo,
        expectedTransactionId: dto.transactionId,
        expectedProductId: dto.productId,
        expectedAppAccountToken: null,
        expectedType: null,
      });

      if (
        discovered.decoded.offerType !== OfferType.OFFER_CODE ||
        !discovered.decoded.offerIdentifier
      ) {
        throw new BadRequestException(
          'The App Store transaction is not an Offer Code redemption.',
        );
      }

      const existingTransaction = await this.dataSource
        .getRepository(CourseOrderProviderTransaction)
        .findOne({
          where: {
            provider: CoursePaymentProvider.APP_STORE,
            providerTransactionId: discovered.transactionId,
          },
          relations: { order: true },
        });

      if (existingTransaction) {
        if (existingTransaction.order.userId !== params.userId) {
          throw new ConflictException({
            code: 'APP_STORE_PURCHASE_LINKED_TO_ANOTHER_USER',
            message:
              'This App Store Offer Code purchase belongs to another application user.',
          });
        }
        return this.completePayment({
          orderId: existingTransaction.orderId,
          provider: CoursePaymentProvider.APP_STORE,
          providerReference: discovered.transactionId,
        });
      }

      const redemption =
        await this.influencerHubService.resolveCourseAppStoreOfferCodeRedemption(
          {
            productId: discovered.productId,
            offerId: discovered.decoded.offerIdentifier,
          },
        );

      if (redemption.archivedOffer) {
        const expectedType =
          redemption.archivedOffer.accessType === CourseAccessType.TIME_LIMITED
            ? Type.NON_RENEWING_SUBSCRIPTION
            : Type.NON_CONSUMABLE;
        if (discovered.type !== expectedType) {
          throw new BadRequestException('Apple offer product type mismatch.');
        }
      }

      if (redemption.archivedOffer && discovered.appAccountToken) {
        order = await this.getOwnedOrder(
          params.userId,
          discovered.appAccountToken,
        );
        this.assertConfirmableProvider(order, CoursePaymentProvider.APP_STORE);
        if (
          order.courseId !== redemption.courseId ||
          order.providerSnapshot.productId !== discovered.productId ||
          order.providerSnapshot.offerId !== redemption.archivedOffer.offerId ||
          order.providerSnapshot.accessType !== redemption.archivedOffer.accessType ||
          order.providerSnapshot.durationDays !== redemption.archivedOffer.durationDays
        ) {
          throw new ConflictException('Apple offer order binding mismatch.');
        }
      } else {
        const created = await this.createCourseOrder(
          params.userId,
          {
            courseId: redemption.courseId,
            paymentProvider: CoursePaymentProvider.APP_STORE,
            productId: discovered.productId,
            providerProductId: redemption.providerProductId,
            currency: CommerceCurrency.EUR,
            idempotencyKey: randomUUID(),
            couponCode: redemption.couponCode,
          },
          redemption.archivedOffer,
        );
        order = await this.getOwnedOrder(params.userId, created.id);
      }
    }

    if (!order.couponCodeSnapshot || !order.providerSnapshot.offerId) {
      throw new BadRequestException(
        'This course order is not configured for an App Store Offer Code.',
      );
    }

    const expectedType =
      order.providerSnapshot.accessType === CourseAccessType.TIME_LIMITED
        ? Type.NON_RENEWING_SUBSCRIPTION
        : Type.NON_CONSUMABLE;

    const verified = await this.appStoreBillingService.verifyTransaction({
      signedTransactionInfo: dto.signedTransactionInfo,
      expectedTransactionId: dto.transactionId,
      expectedProductId: order.providerSnapshot.productId,
      expectedAppAccountToken: null,
      expectedType,
      expectedOfferId: order.providerSnapshot.offerId,
      expectedOfferType: OfferType.OFFER_CODE,
    });

    await this.markProviderTransactionVerified({
      order,
      tokenHash: this.appStoreBillingService.hash(
        verified.originalTransactionId,
      ),
      providerTransactionId: verified.transactionId,
      providerPriceMilliunits: verified.priceMilliunits,
      providerCurrency: verified.currency,
      environment:
        verified.environment === Environment.PRODUCTION
          ? CourseProviderEnvironment.PRODUCTION
          : CourseProviderEnvironment.SANDBOX,
      payload: {
        source: 'app_store_offer_code_redemption',
        ...verified.sanitizedPayload,
      },
    });

    return this.completePayment({
      orderId: order.id,
      provider: CoursePaymentProvider.APP_STORE,
      providerReference: verified.transactionId,
      verifiedExpiresAt:
        order.providerSnapshot.accessType === CourseAccessType.TIME_LIMITED
          ? verified.expiresDate
          : null,
    });
  }

  async restoreAppStorePurchase(params: {
    userId: string;
    dto: VerifyCourseAppStorePurchaseDto;
  }) {
    /*
     * A restore has no newly-created order. Verify Apple's signed transaction
     * first, then use its original appAccountToken to resolve the order that
     * originally created the StoreKit transaction.
     */
    const verified = await this.appStoreBillingService.verifyTransaction({
      signedTransactionInfo: params.dto.signedTransactionInfo,
      expectedTransactionId: params.dto.transactionId,
      expectedProductId: params.dto.productId,
      expectedAppAccountToken: null,
      expectedType: null,
    });

    const originalOrderId = verified.appAccountToken?.trim().toLowerCase();
    if (
      !originalOrderId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        originalOrderId,
      )
    ) {
      throw new BadRequestException(
        'The App Store transaction is not linked to a valid course order.',
      );
    }

    const order = await this.getOrder(originalOrderId);

    if (order.userId !== params.userId) {
      throw new ConflictException({
        code: 'APP_STORE_PURCHASE_LINKED_TO_ANOTHER_USER',
        message: 'The App Store purchase belongs to another application user.',
      });
    }

    this.assertConfirmableProvider(order, CoursePaymentProvider.APP_STORE);

    if (order.providerSnapshot.productId !== verified.productId) {
      throw new BadRequestException(
        'The App Store transaction does not match the original course order.',
      );
    }

    const expectedType =
      order.providerSnapshot.accessType === CourseAccessType.TIME_LIMITED
        ? Type.NON_RENEWING_SUBSCRIPTION
        : Type.NON_CONSUMABLE;
    if (verified.type !== expectedType) {
      throw new BadRequestException(
        `App Store product type must be ${expectedType}.`,
      );
    }

    const tokenHash = this.appStoreBillingService.hash(
      verified.originalTransactionId,
    );
    await this.markProviderTransactionVerified({
      order,
      tokenHash,
      providerTransactionId: verified.transactionId,
      providerPriceMilliunits: verified.priceMilliunits,
      providerCurrency: verified.currency,
      environment:
        verified.environment === Environment.PRODUCTION
          ? CourseProviderEnvironment.PRODUCTION
          : CourseProviderEnvironment.SANDBOX,
      payload: {
        source: 'app_store_restore',
        ...verified.sanitizedPayload,
      },
    });

    return this.completePayment({
      orderId: order.id,
      provider: CoursePaymentProvider.APP_STORE,
      providerReference: verified.transactionId,
      verifiedExpiresAt:
        order.providerSnapshot.accessType === CourseAccessType.TIME_LIMITED
          ? verified.expiresDate
          : null,
    });
  }

  async findOrderById(userId: string, orderId: string) {
    const order = await this.getOwnedOrder(userId, orderId);

    return this.buildOrderResponse(order);
  }

  async findPurchaseHistory(userId: string, query: PurchaseHistoryQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;

    const queryBuilder = this.purchaseOrderRepository
      .createQueryBuilder('purchaseOrder')
      .leftJoinAndSelect('purchaseOrder.course', 'course')
      .leftJoinAndSelect('purchaseOrder.providerSnapshot', 'providerSnapshot')
      .leftJoinAndSelect(
        'purchaseOrder.providerTransaction',
        'providerTransaction',
      )
      .where('purchaseOrder.userId = :userId', { userId })
      .orderBy('purchaseOrder.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (query.status) {
      queryBuilder.andWhere('purchaseOrder.status = :status', {
        status: query.status,
      });
    }

    if (query.paymentProvider) {
      queryBuilder.andWhere(
        'purchaseOrder.paymentProvider = :paymentProvider',
        {
          paymentProvider: query.paymentProvider,
        },
      );
    }

    const [orders, total] = await queryBuilder.getManyAndCount();

    return {
      items: orders.map((order) => this.mapOrderResponse(order)),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findMyEnrollments(userId: string, query: MyEnrollmentQueryDto) {
    await this.expireDueEnrollments(userId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;

    const queryBuilder = this.enrollmentRepository
      .createQueryBuilder('enrollment')
      .leftJoinAndSelect('enrollment.course', 'course')
      .leftJoinAndSelect('enrollment.order', 'purchaseOrder')
      .where('enrollment.userId = :userId', { userId })
      .orderBy('enrollment.enrolledAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (query.status) {
      queryBuilder.andWhere('enrollment.status = :status', {
        status: query.status,
      });
    }

    const [enrollments, total] = await queryBuilder.getManyAndCount();

    return {
      items: enrollments.map((enrollment) => ({
        id: enrollment.id,
        course: {
          id: enrollment.courseId,
          title: enrollment.course?.title ?? null,
          subtitle: enrollment.course?.subtitle ?? null,
        },
        status: enrollment.status,
        accessType: enrollment.accessType,
        enrolledAt: enrollment.enrolledAt,
        expiresAt: enrollment.expiresAt,
        refundedAt: enrollment.refundedAt,
        lastAccessedAt: enrollment.lastAccessedAt,
        purchase: enrollment.order
          ? {
              orderId: enrollment.order.id,
              orderNumber: enrollment.order.orderNumber,
              amountPaid: enrollment.order.paymentAmount,
              currency: enrollment.order.paymentCurrency,
              amountPaidEur: enrollment.order.payableAmountEur,
              paymentProvider: enrollment.order.paymentProvider,
              status: enrollment.order.status,
            }
          : null,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getCourseAccess(userId: string, courseId: string) {
    await this.getPublishedCourse(courseId);

    await this.expireDueEnrollments(userId, courseId);

    const enrollment = await this.enrollmentRepository.findOne({
      where: {
        userId,
        courseId,
        status: CourseEnrollmentStatus.ACTIVE,
      },
    });

    return {
      courseId,
      hasAccess: this.hasEnrollmentAccess(enrollment),
      enrollment: enrollment
        ? {
            id: enrollment.id,
            status: enrollment.status,
            accessType: enrollment.accessType,
            enrolledAt: enrollment.enrolledAt,
            expiresAt: enrollment.expiresAt,
          }
        : null,
    };
  }

  async recordCourseAccess(userId: string, courseId: string) {
    await this.expireDueEnrollments(userId, courseId);
    const enrollment = await this.enrollmentRepository.findOne({
      where: {
        userId,
        courseId,
        status: CourseEnrollmentStatus.ACTIVE,
      },
    });

    if (!enrollment || !this.hasEnrollmentAccess(enrollment)) {
      throw new BadRequestException(
        'An active enrollment is required to access this course.',
      );
    }

    enrollment.lastAccessedAt = new Date();

    await this.enrollmentRepository.save(enrollment);

    return {
      message: 'Course access recorded successfully.',
      courseId,
      enrollmentId: enrollment.id,
      lastAccessedAt: enrollment.lastAccessedAt,
    };
  }

  private extractHttpFailure(error: unknown): {
    code: string | null;
    message: string;
    status: number | null;
  } {
    let code: string | null = null;
    let message = error instanceof Error ? error.message : String(error);
    let status: number | null = null;

    if (error instanceof HttpException) {
      status = error.getStatus();

      const response = error.getResponse();

      if (typeof response === 'string') {
        message = response;
      } else if (typeof response === 'object' && response !== null) {
        const body = response as Record<string, unknown>;

        if (typeof body.code === 'string') {
          code = body.code.trim() || null;
        }

        if (typeof body.message === 'string') {
          message = body.message;
        } else if (Array.isArray(body.message)) {
          message = body.message.map((item) => String(item)).join(', ');
        }
      }
    }

    return {
      code,
      message,
      status,
    };
  }

  private isPermanentGooglePlayVerificationFailure(
    code: string | null,
  ): boolean {
    return (
      code === 'GOOGLE_PLAY_PURCHASE_LINKED_TO_ANOTHER_USER' ||
      code === 'GOOGLE_PLAY_ACCOUNT_IDENTIFIER_MISSING' ||
      code === 'GOOGLE_PLAY_PURCHASE_LINKED_TO_ANOTHER_COURSE' ||
      code === 'GOOGLE_PLAY_PURCHASE_NOT_RESTORABLE'
    );
  }

  private async restoreExistingGooglePlayCoursePurchase(params: {
    currentOrder: CoursePurchaseOrder;
    tokenHash: string;
    providerReference: string;
    environment: CourseProviderEnvironment;
    payload: Record<string, unknown>;
    verifiedExpiresAt?: Date | null;
  }) {
    const transactionRepository = this.dataSource.getRepository(
      CourseOrderProviderTransaction,
    );

    const existingTransaction = await transactionRepository
      .createQueryBuilder('providerTransaction')
      .leftJoinAndSelect('providerTransaction.order', 'purchaseOrder')
      .leftJoinAndSelect('purchaseOrder.providerSnapshot', 'providerSnapshot')
      .where('providerTransaction.provider = :provider', {
        provider: CoursePaymentProvider.GOOGLE_PLAY,
      })
      .andWhere('providerTransaction.orderId != :currentOrderId', {
        currentOrderId: params.currentOrder.id,
      })
      .andWhere(
        `(
          providerTransaction.tokenHash = :tokenHash
          OR providerTransaction.providerTransactionId = :providerReference
        )`,
        {
          tokenHash: params.tokenHash,
          providerReference: params.providerReference,
        },
      )
      .getOne();

    if (!existingTransaction) {
      return null;
    }

    const existingOrder = existingTransaction.order;

    if (!existingOrder || !existingOrder.providerSnapshot) {
      throw new ConflictException({
        code: 'GOOGLE_PLAY_PURCHASE_NOT_RESTORABLE',
        message:
          'The existing Google Play purchase is missing its course order records.',
      });
    }

    if (existingOrder.userId !== params.currentOrder.userId) {
      throw new ConflictException({
        code: 'GOOGLE_PLAY_PURCHASE_LINKED_TO_ANOTHER_USER',
        message:
          'The Google Play purchase belongs to another application user.',
      });
    }

    const sameCourse = existingOrder.courseId === params.currentOrder.courseId;
    const expectedProductId = params.currentOrder.providerSnapshot.productId;
    const sameProduct =
      existingTransaction.productId === expectedProductId &&
      existingOrder.providerSnapshot.productId === expectedProductId &&
      existingOrder.providerSnapshot.basePlanId ===
        params.currentOrder.providerSnapshot.basePlanId;

    if (!sameCourse || !sameProduct) {
      throw new ConflictException({
        code: 'GOOGLE_PLAY_PURCHASE_LINKED_TO_ANOTHER_COURSE',
        message:
          'The Google Play purchase is already linked to another course.',
      });
    }

    if (
      existingTransaction.verificationStatus !==
      CourseProviderVerificationStatus.VERIFIED
    ) {
      await this.markProviderTransactionVerified({
        order: existingOrder,
        tokenHash: params.tokenHash,
        providerTransactionId: params.providerReference,
        environment: params.environment,
        payload: params.payload,
      });
    }

    await this.reopenGooglePlayOrderForRestore(existingOrder.id);

    const completion = await this.completePayment({
      orderId: existingOrder.id,
      provider: CoursePaymentProvider.GOOGLE_PLAY,
      providerReference: params.providerReference,
      verifiedExpiresAt: params.verifiedExpiresAt,
    });

    await this.markSupersededGooglePlayOrder({
      orderId: params.currentOrder.id,
      restoredOrderId: existingOrder.id,
    });

    return completion;
  }

  private async reopenGooglePlayOrderForRestore(
    orderId: string,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const orderRepository = manager.getRepository(CoursePurchaseOrder);

      const order = await orderRepository
        .createQueryBuilder('purchaseOrder')
        .setLock('pessimistic_write')
        .where('purchaseOrder.id = :orderId', { orderId })
        .getOne();

      if (!order) {
        throw new NotFoundException('Purchase order not found.');
      }

      if (order.status === CoursePurchaseStatus.REFUNDED) {
        throw new ConflictException({
          code: 'GOOGLE_PLAY_PURCHASE_NOT_RESTORABLE',
          message:
            'The Google Play purchase was refunded and cannot be restored.',
        });
      }

      if (
        order.status === CoursePurchaseStatus.FAILED ||
        order.status === CoursePurchaseStatus.CANCELLED
      ) {
        order.status = CoursePurchaseStatus.PROCESSING;
        order.paidAt = null;
        order.refundedAt = null;
        await orderRepository.save(order);
      }
    });
  }

  private async markSupersededGooglePlayOrder(params: {
    orderId: string;
    restoredOrderId: string;
  }): Promise<void> {
    if (params.orderId === params.restoredOrderId) {
      return;
    }

    await this.dataSource.transaction(async (manager) => {
      const orderRepository = manager.getRepository(CoursePurchaseOrder);
      const transactionRepository = manager.getRepository(
        CourseOrderProviderTransaction,
      );

      const order = await orderRepository
        .createQueryBuilder('purchaseOrder')
        .setLock('pessimistic_write')
        .where('purchaseOrder.id = :orderId', {
          orderId: params.orderId,
        })
        .getOne();

      if (
        !order ||
        order.status === CoursePurchaseStatus.PAID ||
        order.status === CoursePurchaseStatus.REFUNDED
      ) {
        return;
      }

      order.status = CoursePurchaseStatus.CANCELLED;
      order.paidAt = null;
      await orderRepository.save(order);

      const providerTransaction = await transactionRepository.findOne({
        where: {
          orderId: order.id,
        },
        lock: {
          mode: 'pessimistic_write',
        },
      });

      if (
        providerTransaction &&
        providerTransaction.verificationStatus !==
          CourseProviderVerificationStatus.VERIFIED
      ) {
        providerTransaction.verificationStatus =
          CourseProviderVerificationStatus.FAILED;
        providerTransaction.verifiedAt = null;
        providerTransaction.verificationPayload = {
          source: 'google_play_existing_purchase_restore',
          restoredOrderId: params.restoredOrderId,
        };

        await transactionRepository.save(providerTransaction);
      }
    });
  }

  private async markGooglePlayOrderFailed(params: {
    orderId: string;
    tokenRef: string;
    failureCode: string;
    failureMessage: string;
  }): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const orderRepository = manager.getRepository(CoursePurchaseOrder);
      const transactionRepository = manager.getRepository(
        CourseOrderProviderTransaction,
      );
      const attemptRepository = manager.getRepository(CoursePaymentAttempt);

      const order = await orderRepository
        .createQueryBuilder('purchaseOrder')
        .setLock('pessimistic_write')
        .where('purchaseOrder.id = :orderId', {
          orderId: params.orderId,
        })
        .getOne();

      if (
        !order ||
        order.status === CoursePurchaseStatus.PAID ||
        order.status === CoursePurchaseStatus.REFUNDED ||
        order.status === CoursePurchaseStatus.CANCELLED
      ) {
        return;
      }

      order.status = CoursePurchaseStatus.FAILED;
      order.paidAt = null;
      await orderRepository.save(order);

      const providerTransaction = await transactionRepository.findOne({
        where: {
          orderId: order.id,
        },
        lock: {
          mode: 'pessimistic_write',
        },
      });

      if (
        providerTransaction &&
        providerTransaction.verificationStatus !==
          CourseProviderVerificationStatus.VERIFIED
      ) {
        providerTransaction.verificationStatus =
          CourseProviderVerificationStatus.FAILED;
        providerTransaction.verifiedAt = null;
        providerTransaction.verificationPayload = {
          source: 'google_play_verification_failure',
          failureCode: params.failureCode,
          failureMessage: params.failureMessage.slice(0, 500),
          tokenRef: params.tokenRef,
        };

        await transactionRepository.save(providerTransaction);
      }

      const providerReference =
        `google-play-failure:${order.id}:` +
        `${params.failureCode}:${params.tokenRef}`;

      let attempt = await attemptRepository.findOne({
        where: {
          paymentProvider: CoursePaymentProvider.GOOGLE_PLAY,
          providerReference,
        },
        lock: {
          mode: 'pessimistic_write',
        },
      });

      const now = new Date();

      if (!attempt) {
        attempt = attemptRepository.create({
          orderId: order.id,
          paymentProvider: CoursePaymentProvider.GOOGLE_PLAY,
          status: CoursePaymentAttemptStatus.FAILED,
          providerReference,
          amount: order.paymentAmount,
          currency: order.paymentCurrency,
          failureCode: params.failureCode.slice(0, 80),
          failureMessage: params.failureMessage.slice(0, 500),
          completedAt: now,
        });
      } else {
        attempt.status = CoursePaymentAttemptStatus.FAILED;
        attempt.failureCode = params.failureCode.slice(0, 80);
        attempt.failureMessage = params.failureMessage.slice(0, 500);
        attempt.completedAt = now;
      }

      await attemptRepository.save(attempt);
    });
  }

  private async markProviderTransactionVerified(params: {
    order: CoursePurchaseOrder;
    tokenHash: string | null;
    providerTransactionId: string;
    environment: CourseProviderEnvironment;
    payload: Record<string, unknown>;
    providerPriceMilliunits?: number | null;
    providerCurrency?: string | null;
  }) {
    const providerPriceMilliunits = params.providerPriceMilliunits;
    if (
      providerPriceMilliunits != null &&
      (!Number.isSafeInteger(providerPriceMilliunits) ||
        providerPriceMilliunits < 0)
    ) {
      throw new BadRequestException(
        'Verified provider price must be non-negative integer milliunits.',
      );
    }
    const providerCurrency =
      params.providerCurrency?.trim().toUpperCase() || null;
    if (providerCurrency && !/^[A-Z]{3}$/.test(providerCurrency)) {
      throw new BadRequestException(
        'Verified provider currency must be a three-letter ISO code.',
      );
    }

    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(CourseOrderProviderTransaction);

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
          'The course order is missing its provider transaction record.',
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

      await this.assertTransactionNotUsedByPackage(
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
          'This store transaction has already been assigned to another course order.',
        );
      }

      if (
        transaction.verificationStatus ===
        CourseProviderVerificationStatus.VERIFIED
      ) {
        const sameTransaction =
          transaction.providerTransactionId === params.providerTransactionId &&
          transaction.tokenHash === params.tokenHash;

        if (!sameTransaction) {
          throw new ConflictException(
            'This course order was already verified using another store transaction.',
          );
        }

        let updated = false;
        if (
          providerPriceMilliunits != null &&
          transaction.providerPriceMilliunits !==
            String(providerPriceMilliunits)
        ) {
          transaction.providerPriceMilliunits = String(providerPriceMilliunits);
          updated = true;
        }
        if (
          providerCurrency &&
          transaction.providerCurrency !== providerCurrency
        ) {
          transaction.providerCurrency = providerCurrency;
          updated = true;
        }
        if (updated) {
          await repository.save(transaction);
        }

        return;
      }

      transaction.tokenHash = params.tokenHash;
      transaction.providerTransactionId = params.providerTransactionId;
      transaction.environment = params.environment;
      transaction.verificationStatus =
        CourseProviderVerificationStatus.VERIFIED;
      transaction.verifiedAt = new Date();
      transaction.verificationPayload = params.payload;
      transaction.providerPriceMilliunits =
        providerPriceMilliunits == null
          ? null
          : String(providerPriceMilliunits);
      transaction.providerCurrency = providerCurrency;

      await repository.save(transaction);
    });
  }

  private async completePayment(params: {
    orderId: string;
    provider: CoursePaymentProvider;
    providerReference: string;
    verifiedExpiresAt?: Date | null;
  }) {
    const result = await this.dataSource.transaction(async (manager) => {
      const orderRepository = manager.getRepository(CoursePurchaseOrder);

      const attemptRepository = manager.getRepository(CoursePaymentAttempt);

      const enrollmentRepository = manager.getRepository(CourseEnrollment);

      const order = await orderRepository
        .createQueryBuilder('purchaseOrder')
        .setLock('pessimistic_write')
        .where('purchaseOrder.id = :orderId', {
          orderId: params.orderId,
        })
        .getOne();

      if (!order) {
        throw new NotFoundException('Purchase order not found.');
      }

      if (!order.courseId) {
        throw new ConflictException(
          'This course order is detached from its course because the course was permanently deleted. It cannot be completed.',
        );
      }

      const courseId = order.courseId;

      const [course, providerSnapshot, providerTransaction] = await Promise.all(
        [
          manager.getRepository(Course).findOne({
            where: {
              id: courseId,
            },
          }),

          manager.getRepository(CourseOrderProviderSnapshot).findOne({
            where: {
              orderId: order.id,
            },
          }),

          manager.getRepository(CourseOrderProviderTransaction).findOne({
            where: {
              orderId: order.id,
            },
          }),
        ],
      );

      if (!providerSnapshot || !providerTransaction) {
        throw new ConflictException(
          'The course order is missing provider verification records.',
        );
      }

      if (course) {
        order.course = course;
      }

      order.providerSnapshot = providerSnapshot;
      order.providerTransaction = providerTransaction;

      if (
        order.paymentProvider !== params.provider ||
        providerSnapshot.provider !== params.provider ||
        providerTransaction.provider !== params.provider
      ) {
        throw new BadRequestException(
          'Payment provider does not match the course order.',
        );
      }

      if (
        providerTransaction.verificationStatus !==
        CourseProviderVerificationStatus.VERIFIED
      ) {
        throw new BadRequestException(
          'The store transaction has not been verified.',
        );
      }

      if (
        providerTransaction.providerTransactionId !== params.providerReference
      ) {
        throw new BadRequestException(
          'Verified transaction reference does not match the purchase.',
        );
      }

      if (order.status === CoursePurchaseStatus.PAID) {
        const existingEnrollment = await enrollmentRepository.findOne({
          where: {
            userId: order.userId,
            courseId,
          },
          lock: { mode: 'pessimistic_write' },
        });

        if (!existingEnrollment) {
          throw new ConflictException(
            'The paid course order is missing its active enrollment.',
          );
        }

        if (
          providerSnapshot.accessType === CourseAccessType.TIME_LIMITED &&
          params.verifiedExpiresAt &&
          (!existingEnrollment.expiresAt ||
            existingEnrollment.expiresAt < params.verifiedExpiresAt)
        ) {
          existingEnrollment.status = CourseEnrollmentStatus.ACTIVE;
          existingEnrollment.accessType = CourseAccessType.TIME_LIMITED;
          existingEnrollment.expiresAt = params.verifiedExpiresAt;
          order.entitlementExpiresAt = params.verifiedExpiresAt;
          await orderRepository.save(order);
          await enrollmentRepository.save(existingEnrollment);
        }

        return {
          message: 'Course purchase completed successfully.',
          order: await this.buildOrderResponse(order),
          enrollment: {
            id: existingEnrollment.id,
            courseId: existingEnrollment.courseId,
            status: existingEnrollment.status,
            accessType: existingEnrollment.accessType,
            enrolledAt: existingEnrollment.enrolledAt,
            expiresAt: existingEnrollment.expiresAt,
          },
        };
      }

      if (
        order.status !== CoursePurchaseStatus.PENDING &&
        order.status !== CoursePurchaseStatus.PROCESSING
      ) {
        throw new BadRequestException(
          `Order cannot be completed from status ${order.status}.`,
        );
      }

      const existingReference = await attemptRepository.findOne({
        where: {
          paymentProvider: order.paymentProvider,
          providerReference: params.providerReference,
        },
      });

      if (existingReference && existingReference.orderId !== order.id) {
        throw new ConflictException(
          'This payment reference has already been used.',
        );
      }

      const now = new Date();
      const accessType = providerSnapshot.accessType;
      const durationDays = providerSnapshot.durationDays;

      if (!existingReference) {
        await attemptRepository.save(
          attemptRepository.create({
            orderId: order.id,
            paymentProvider: order.paymentProvider,
            status: CoursePaymentAttemptStatus.SUCCEEDED,
            providerReference: params.providerReference,
            amount: order.paymentAmount,
            currency: order.paymentCurrency,
            failureCode: null,
            failureMessage: null,
            completedAt: now,
          }),
        );
      }

      order.status = CoursePurchaseStatus.PAID;
      order.paidAt = now;
      order.refundedAt = null;

      let enrollment = await enrollmentRepository.findOne({
        where: {
          userId: order.userId,
          courseId,
        },
      });
      const hadActiveAccess = this.hasEnrollmentAccess(enrollment);

      const calculatedExpiresAt =
        accessType === CourseAccessType.TIME_LIMITED
          ? (params.verifiedExpiresAt ??
            this.addDays(
              new Date(
                Math.max(now.getTime(), enrollment?.expiresAt?.getTime() ?? 0),
              ),
              this.requireDurationDays(durationDays),
            ))
          : null;

      order.entitlementExpiresAt = calculatedExpiresAt;
      await orderRepository.save(order);

      const strictAccessTypeEnabled =
        this.configService?.get<string>(
          'STRICT_COURSE_ENTITLEMENT_ACCESS_TYPE_ENABLED',
        ) === 'true';
      const hasAuthoritativeLifetimeAccess = strictAccessTypeEnabled
        ? await this.hasAuthoritativeLifetimeAccess(manager, {
            userId: order.userId,
            courseId,
          })
        : enrollment?.accessType === CourseAccessType.LIFETIME ||
          accessType === CourseAccessType.LIFETIME;

      if (!enrollment) {
        enrollment = enrollmentRepository.create({
          userId: order.userId,
          courseId,
          orderId: order.id,
          status: CourseEnrollmentStatus.ACTIVE,
          accessType: hasAuthoritativeLifetimeAccess
            ? CourseAccessType.LIFETIME
            : accessType,
          enrolledAt: now,
          expiresAt: hasAuthoritativeLifetimeAccess
            ? null
            : calculatedExpiresAt,
          refundedAt: null,
          lastAccessedAt: null,
        });
      } else {
        enrollment.orderId = order.id;
        enrollment.status = CourseEnrollmentStatus.ACTIVE;
        if (!hasAuthoritativeLifetimeAccess) {
          enrollment.accessType = accessType;
          enrollment.expiresAt = calculatedExpiresAt;
        }
        if (hasAuthoritativeLifetimeAccess) {
          enrollment.accessType = CourseAccessType.LIFETIME;
          enrollment.expiresAt = null;
        }
        enrollment.enrolledAt = enrollment.enrolledAt ?? now;
        enrollment.refundedAt = null;
      }

      enrollment = await enrollmentRepository.save(enrollment);

      if (!hadActiveAccess) {
        await this.resetDeviceBindingsForFreshPurchase(manager, {
          userId: order.userId,
          courseId,
          revokedAt: now,
        });
      }

      await this.influencerHubService.convertOrderAttribution(manager, {
        orderDomain: InfluencerOrderDomain.COURSE,
        orderId: order.id,
        paidAt: now,
      });

      return {
        message: 'Course purchase completed successfully.',
        order: await this.buildOrderResponse(order),
        enrollment: {
          id: enrollment.id,
          courseId: enrollment.courseId,
          status: enrollment.status,
          accessType: enrollment.accessType,
          enrolledAt: enrollment.enrolledAt,
          expiresAt: enrollment.expiresAt,
        },
      };
    });
    if (this.proEntitlementRealtime?.isEnabled()) {
      try {
        const changedOrder = await this.purchaseOrderRepository.findOne({
          where: { id: params.orderId },
          select: { userId: true },
        });
        if (changedOrder) {
          this.proEntitlementRealtime.notifyUser(
            changedOrder.userId,
            'course_purchase_changed',
          );
        }
      } catch (error) {
        this.logger.debug(
          `Could not resolve course entitlement notification recipient: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
    return result;
  }

  private async resetDeviceBindingsForFreshPurchase(
    manager: EntityManager,
    params: {
      userId: string;
      courseId: string;
      revokedAt: Date;
    },
  ): Promise<void> {
    await manager.getRepository(CourseDeviceRequest).delete({
      userId: params.userId,
      courseId: params.courseId,
      status: CourseDeviceRequestStatus.PENDING,
    });

    await manager.getRepository(CourseDeviceAuthorization).update(
      {
        userId: params.userId,
        courseId: params.courseId,
      },
      {
        status: CourseDeviceAuthorizationStatus.REVOKED,
        revokedAt: params.revokedAt,
        accessTokenHash: null,
        accessTokenExpiresAt: null,
      },
    );
  }

  private async hasAuthoritativeLifetimeAccess(
    manager: EntityManager,
    params: { userId: string; courseId: string },
  ): Promise<boolean> {
    const paidLifetimeOrder = await manager
      .getRepository(CoursePurchaseOrder)
      .createQueryBuilder('purchaseOrder')
      .innerJoin('purchaseOrder.providerSnapshot', 'providerSnapshot')
      .innerJoin('purchaseOrder.providerTransaction', 'providerTransaction')
      .where('purchaseOrder.userId = :userId', { userId: params.userId })
      .andWhere('purchaseOrder.courseId = :courseId', {
        courseId: params.courseId,
      })
      .andWhere('purchaseOrder.status = :status', {
        status: CoursePurchaseStatus.PAID,
      })
      .andWhere('purchaseOrder.refundedAt IS NULL')
      .andWhere('providerTransaction.verificationStatus = :verifiedStatus', {
        verifiedStatus: CourseProviderVerificationStatus.VERIFIED,
      })
      .andWhere('providerTransaction.verifiedAt IS NOT NULL')
      .andWhere('providerSnapshot.accessType = :accessType', {
        accessType: CourseAccessType.LIFETIME,
      })
      .andWhere('purchaseOrder.entitlementExpiresAt IS NULL')
      .getExists();
    if (paidLifetimeOrder) return true;

    const rows = await manager.query<Array<{ exists: boolean }>>(
      `SELECT EXISTS (
         SELECT 1
           FROM "admin_course_access_grants" grant
          WHERE grant."userId" = $1
            AND grant."courseId" = $2
            AND grant.status = 'active'
            AND grant."revokedAt" IS NULL
            AND grant."accessType" = $3
            AND grant."expiresAt" IS NULL
       ) AS exists`,
      [params.userId, params.courseId, CourseAccessType.LIFETIME],
    );
    return rows[0]?.exists === true;
  }

  private async reconcileCourseEnrollmentFromAuthoritativeSources(
    manager: EntityManager,
    params: { userId: string; courseId: string; evaluatedAt: Date },
  ): Promise<void> {
    const enrollment = await manager.getRepository(CourseEnrollment).findOne({
      where: { userId: params.userId, courseId: params.courseId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!enrollment) return;

    const rows = await manager.query<
      Array<{ hasLifetime: boolean; validUntil: Date | string | null }>
    >(
      `WITH valid_sources AS (
         SELECT snapshot."accessType" AS "accessType",
                purchase."entitlementExpiresAt" AS "expiresAt"
           FROM "course_purchase_orders" purchase
           JOIN "course_order_provider_snapshots" snapshot
             ON snapshot."orderId" = purchase.id
           JOIN "course_order_provider_transactions" provider_transaction
             ON provider_transaction."orderId" = purchase.id
          WHERE purchase."userId" = $1
            AND purchase."courseId" = $2
            AND purchase.status = $3
            AND purchase."refundedAt" IS NULL
            AND provider_transaction."verificationStatus" = $4
            AND provider_transaction."verifiedAt" IS NOT NULL
            AND (
              (snapshot."accessType" = $5 AND purchase."entitlementExpiresAt" IS NULL)
              OR
              (snapshot."accessType" = $6 AND purchase."entitlementExpiresAt" > $7)
            )
         UNION ALL
         SELECT grant."accessType", grant."expiresAt"
           FROM "admin_course_access_grants" grant
          WHERE grant."userId" = $1
            AND grant."courseId" = $2
            AND grant.status = 'active'
            AND grant."revokedAt" IS NULL
            AND (
              (grant."accessType" = $5 AND grant."expiresAt" IS NULL)
              OR
              (grant."accessType" = $6 AND grant."expiresAt" > $7)
            )
       )
       SELECT COALESCE(BOOL_OR("accessType" = $5), false) AS "hasLifetime",
              MAX("expiresAt") AS "validUntil"
         FROM valid_sources`,
      [
        params.userId,
        params.courseId,
        CoursePurchaseStatus.PAID,
        CourseProviderVerificationStatus.VERIFIED,
        CourseAccessType.LIFETIME,
        CourseAccessType.TIME_LIMITED,
        params.evaluatedAt,
      ],
    );
    const source = rows[0];
    if (source?.hasLifetime) {
      enrollment.status = CourseEnrollmentStatus.ACTIVE;
      enrollment.accessType = CourseAccessType.LIFETIME;
      enrollment.expiresAt = null;
    } else if (source?.validUntil) {
      enrollment.status = CourseEnrollmentStatus.ACTIVE;
      enrollment.accessType = CourseAccessType.TIME_LIMITED;
      enrollment.expiresAt = new Date(source.validUntil);
    } else {
      enrollment.status = CourseEnrollmentStatus.EXPIRED;
      enrollment.accessType = CourseAccessType.TIME_LIMITED;
      enrollment.expiresAt = params.evaluatedAt;
    }
    await manager.getRepository(CourseEnrollment).save(enrollment);
  }

  private async buildCourseQuoteFromInfluencerResolution(
    resolution: InfluencerCheckoutCouponResolution,
    currency: CommerceCurrency,
  ): Promise<CalculatedCourseQuote> {
    if (currency === CommerceCurrency.EUR) {
      return {
        basePriceEur: resolution.basePriceEur,
        couponCode: resolution.couponCode,
        discountPercentage: resolution.discountPercentage,
        discountAmountEur: resolution.discountAmountEur,
        payableAmountEur: resolution.payableAmountEur,
        selectedCurrency: CommerceCurrency.EUR,
        forexRate: null,
        originalAmount: resolution.basePriceEur,
        discountAmount: resolution.discountAmountEur,
        payableAmount: resolution.payableAmountEur,
      };
    }

    const forexRate = await this.forexRateProvider.getEurToBdtRate();

    const originalAmountBdt = convertEurToBdt({
      amountEur: resolution.basePriceEur,
      forexRate,
    });

    const payableAmountBdt = convertEurToBdt({
      amountEur: resolution.payableAmountEur,
      forexRate,
    });

    return {
      basePriceEur: resolution.basePriceEur,
      couponCode: resolution.couponCode,
      discountPercentage: resolution.discountPercentage,
      discountAmountEur: resolution.discountAmountEur,
      payableAmountEur: resolution.payableAmountEur,
      selectedCurrency: CommerceCurrency.BDT,
      forexRate,
      originalAmount: originalAmountBdt,
      discountAmount: subtractMoney(originalAmountBdt, payableAmountBdt),
      payableAmount: payableAmountBdt,
    };
  }

  private async calculateQuote(
    course: Course,
    currency: CommerceCurrency,
    couponCode?: string,
  ): Promise<CalculatedCourseQuote> {
    if (course.isFree) {
      return {
        basePriceEur: zeroMoney(),
        couponCode: null,
        discountPercentage: 0,
        discountAmountEur: zeroMoney(),
        payableAmountEur: zeroMoney(),
        selectedCurrency: currency,
        forexRate: null,
        originalAmount: zeroMoney(),
        discountAmount: zeroMoney(),
        payableAmount: zeroMoney(),
      };
    }

    if (!course.price || !isPositiveMoney(course.price)) {
      throw new BadRequestException(
        'The course EUR price is not configured correctly.',
      );
    }

    const basePriceEur = normalizeMoney(course.price);

    const appliedCoupon = this.resolveCoupon(course, couponCode);

    const calculated = calculatePercentageDiscount({
      baseAmount: basePriceEur,
      percentage: appliedCoupon.percentage,
    });

    if (currency === CommerceCurrency.EUR) {
      return {
        basePriceEur,
        couponCode: appliedCoupon.code,
        discountPercentage: appliedCoupon.percentage,
        discountAmountEur: calculated.discountAmount,
        payableAmountEur: calculated.payableAmount,
        selectedCurrency: CommerceCurrency.EUR,
        forexRate: null,
        originalAmount: calculated.baseAmount,
        discountAmount: calculated.discountAmount,
        payableAmount: calculated.payableAmount,
      };
    }

    const forexRate = await this.forexRateProvider.getEurToBdtRate();

    const originalAmountBdt = convertEurToBdt({
      amountEur: calculated.baseAmount,
      forexRate,
    });

    const payableAmountBdt = convertEurToBdt({
      amountEur: calculated.payableAmount,
      forexRate,
    });

    const discountAmountBdt = subtractMoney(
      originalAmountBdt,
      payableAmountBdt,
    );

    return {
      basePriceEur,
      couponCode: appliedCoupon.code,
      discountPercentage: appliedCoupon.percentage,
      discountAmountEur: calculated.discountAmount,
      payableAmountEur: calculated.payableAmount,
      selectedCurrency: CommerceCurrency.BDT,
      forexRate,
      originalAmount: originalAmountBdt,
      discountAmount: discountAmountBdt,
      payableAmount: payableAmountBdt,
    };
  }

  private resolveCoupon(course: Course, suppliedCouponCode?: string) {
    if (!suppliedCouponCode?.trim()) {
      return {
        code: null,
        percentage: 0,
      };
    }

    const configuredCode = course.couponCode?.trim().toUpperCase();

    const suppliedCode = suppliedCouponCode.trim().toUpperCase();

    if (!configuredCode || suppliedCode !== configuredCode) {
      throw new BadRequestException('Coupon code is invalid for this course.');
    }

    return {
      code: configuredCode,
      percentage: this.parseCouponPercentage(configuredCode),
    };
  }

  private parseCouponPercentage(couponCode: string): number {
    const match = couponCode
      .trim()
      .toUpperCase()
      .match(/(\d{2})$/);

    if (!match) {
      throw new BadRequestException(
        'Configured coupon code must end with a two-digit percentage.',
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

  private assertStoreCouponNotUsed(couponCode?: string) {
    if (couponCode?.trim()) {
      throw new BadRequestException(
        'Backend coupon codes cannot change Google Play or App Store prices. Configure and map a store offer instead.',
      );
    }
  }

  private isCouponProviderProductId(productId: string): boolean {
    return productId.trim().toLowerCase().startsWith('coupon_');
  }

  private isCouponProviderBasePlanId(basePlanId: string): boolean {
    return /^coupon[-_]/i.test(basePlanId.trim());
  }

  private isCouponProviderProduct(providerProduct: CourseProviderProduct) {
    return (
      this.isCouponProviderProductId(providerProduct.productId) ||
      this.isCouponProviderBasePlanId(providerProduct.basePlanId ?? '')
    );
  }

  private getActiveProviderProduct(
    course: Course,
    provider: CoursePaymentProvider,
    productId?: string,
    providerProductId?: string,
  ) {
    const activeProducts = (course.providerProducts ?? []).filter(
      (item) => item.provider === provider && item.isActive,
    );

    if (providerProductId?.trim()) {
      return activeProducts.find(
        (item) => item.id === providerProductId.trim(),
      );
    }

    if (productId?.trim()) {
      const requestedProductId = productId.trim();

      return activeProducts.find(
        (item) => item.productId === requestedProductId,
      );
    }

    return (
      activeProducts.find(
        (item) =>
          item.accessType === CourseAccessType.LIFETIME &&
          !this.isCouponProviderProduct(item),
      ) ?? activeProducts[0]
    );
  }

  private requireCouponProviderProduct(
    course: Course,
    provider: CoursePaymentProvider,
    resolution: InfluencerCheckoutCouponResolution,
  ) {
    const providerProduct = (course.providerProducts ?? []).find(
      (item) =>
        item.isActive &&
        item.provider === provider &&
        item.productId === resolution.discountedProviderProductId &&
        (item.basePlanId ?? null) === resolution.providerBasePlanId &&
        item.accessType ===
          (resolution.accessType as unknown as CourseAccessType) &&
        (item.durationDays ?? null) === resolution.durationDays,
    );

    if (!providerProduct) {
      throw new BadRequestException(
        'The configured discounted store mapping is unavailable for this purchase option.',
      );
    }

    // A previously resolved course coupon can retain a cleared Apple offer.
    // Only the current regular product can authorize it for a new checkout.
    if (
      provider === CoursePaymentProvider.APP_STORE &&
      resolution.ownerType === InfluencerCouponOwnerType.PRODUCT &&
      resolution.providerOfferId &&
      resolution.providerOfferId !== providerProduct.offerId
    ) {
      throw new BadRequestException(
        'This Apple offer is no longer configured for the course product.',
      );
    }

    return this.requireActiveProviderProduct(
      course,
      provider,
      undefined,
      providerProduct.id,
    );
  }

  private requireRegularProviderProduct(
    course: Course,
    provider: CoursePaymentProvider,
    productId?: string,
    providerProductId?: string,
  ) {
    const selected = this.requireActiveProviderProduct(
      course,
      provider,
      productId,
      providerProductId,
    );
    if (!this.isCouponProviderProduct(selected)) return selected;

    const regular = (course.providerProducts ?? []).find((item) => {
      if (
        !item.isActive ||
        item.provider !== provider ||
        this.isCouponProviderProduct(item) ||
        item.accessType !== selected.accessType ||
        item.durationDays !== selected.durationDays
      ) {
        return false;
      }

      if (
        provider === CoursePaymentProvider.GOOGLE_PLAY &&
        selected.accessType === CourseAccessType.TIME_LIMITED
      ) {
        return (
          item.productId === selected.productId &&
          (selected.basePlanId === `coupon-${item.basePlanId ?? ''}` ||
            selected.basePlanId === `coupon_${item.basePlanId ?? ''}`)
        );
      }

      return selected.productId === `coupon_${item.productId}`;
    });

    if (!regular) {
      throw new BadRequestException(
        'The discounted store mapping has no matching regular purchase option.',
      );
    }
    return regular;
  }

  private requireActiveProviderProduct(
    course: Course,
    provider: CoursePaymentProvider,
    productId?: string,
    providerProductId?: string,
  ) {
    const providerProduct = this.getActiveProviderProduct(
      course,
      provider,
      productId,
      providerProductId,
    );

    if (!providerProduct) {
      throw new BadRequestException(
        productId
          ? 'This course has no active mapping for the supplied store product ID.'
          : 'This course has no active regular product mapping for the selected provider.',
      );
    }

    if (providerProduct.accessType === CourseAccessType.LIFETIME) {
      if (
        providerProduct.productType !==
          CourseProviderProductType.NON_CONSUMABLE ||
        providerProduct.durationDays !== null ||
        providerProduct.basePlanId
      ) {
        throw new BadRequestException(
          'The lifetime course mapping is invalid.',
        );
      }
    } else if (
      providerProduct.productType !== CourseProviderProductType.SUBSCRIPTION ||
      !providerProduct.durationDays ||
      (provider === CoursePaymentProvider.GOOGLE_PLAY &&
        !providerProduct.basePlanId)
    ) {
      throw new BadRequestException(
        'The time-limited course mapping is invalid.',
      );
    }

    return providerProduct;
  }

  private mapProviderProduct(providerProduct: CourseProviderProduct) {
    return {
      id: providerProduct.id,
      provider: providerProduct.provider,
      productId: providerProduct.productId,
      productType: providerProduct.productType,
      accessType: providerProduct.accessType,
      durationDays: providerProduct.durationDays,
      basePlanId: providerProduct.basePlanId,
      offerId: providerProduct.offerId,
      isActive: providerProduct.isActive,
    };
  }

  private hasEnrollmentAccess(enrollment: CourseEnrollment | null): boolean {
    if (!enrollment || enrollment.status !== CourseEnrollmentStatus.ACTIVE) {
      return false;
    }
    return (
      enrollment.accessType === CourseAccessType.LIFETIME ||
      Boolean(
        enrollment.expiresAt && enrollment.expiresAt.getTime() > Date.now(),
      )
    );
  }

  private requireDurationDays(durationDays: number | null): number {
    if (!durationDays || durationDays < 1 || durationDays > 3650) {
      throw new ConflictException(
        'The time-limited course order has an invalid duration snapshot.',
      );
    }
    return durationDays;
  }

  private addDays(date: Date, days: number): Date {
    return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
  }

  private async expireDueEnrollments(
    userId: string,
    courseId?: string,
  ): Promise<void> {
    const query = this.enrollmentRepository
      .createQueryBuilder()
      .update(CourseEnrollment)
      .set({ status: CourseEnrollmentStatus.EXPIRED })
      .where('"userId" = :userId', { userId })
      .andWhere('"status" = :status', {
        status: CourseEnrollmentStatus.ACTIVE,
      })
      .andWhere('"accessType" = :accessType', {
        accessType: CourseAccessType.TIME_LIMITED,
      })
      .andWhere('"expiresAt" IS NOT NULL AND "expiresAt" <= :now', {
        now: new Date(),
      });
    if (courseId) query.andWhere('"courseId" = :courseId', { courseId });
    await query.execute();
  }

  private async getPublishedCourse(courseId: string): Promise<Course> {
    const course = await this.courseRepository.findOne({
      where: {
        id: courseId,
        status: CourseStatus.PUBLISHED,
      },
      relations: {
        providerProducts: true,
      },
    });

    if (!course) {
      throw new NotFoundException('Published course not found.');
    }

    return course;
  }

  private async getOwnedOrder(
    userId: string,
    orderId: string,
  ): Promise<CoursePurchaseOrder> {
    const order = await this.getOrder(orderId);

    if (order.userId !== userId) {
      throw new NotFoundException('Purchase order not found.');
    }

    return order;
  }

  private async getOrder(orderId: string): Promise<CoursePurchaseOrder> {
    const order = await this.purchaseOrderRepository.findOne({
      where: {
        id: orderId,
      },
      relations: {
        course: true,
        providerSnapshot: true,
        providerTransaction: true,
      },
    });

    if (!order) {
      throw new NotFoundException('Purchase order not found.');
    }

    return order;
  }

  private assertConfirmableProvider(
    order: CoursePurchaseOrder,
    provider: CoursePaymentProvider,
  ) {
    if (!order.providerSnapshot || !order.providerTransaction) {
      throw new ConflictException(
        'This legacy course order does not contain provider records. Create a new order.',
      );
    }

    if (
      order.paymentProvider !== provider ||
      order.providerSnapshot.provider !== provider ||
      order.providerTransaction.provider !== provider
    ) {
      throw new BadRequestException(
        `This order was created for ${order.paymentProvider}.`,
      );
    }
  }

  private assertIdempotentOrderMatches(
    order: CoursePurchaseOrder,
    dto: CreateCoursePurchaseOrderDto,
  ) {
    if (!order.providerSnapshot) {
      throw new ConflictException(
        'The idempotency key belongs to a legacy order without a provider snapshot. Use a new idempotency key.',
      );
    }

    if (
      order.courseId !== dto.courseId ||
      order.paymentCurrency !== (dto.currency ?? CommerceCurrency.EUR) ||
      order.paymentProvider !== dto.paymentProvider ||
      order.providerSnapshot.productId !== dto.productId.trim()
    ) {
      throw new ConflictException(
        'The idempotency key is already assigned to a different order request.',
      );
    }

    const requestedCoupon = dto.couponCode?.trim().toUpperCase() ?? null;

    if (order.couponCodeSnapshot !== requestedCoupon) {
      throw new ConflictException(
        'The idempotency key is already assigned to a different coupon selection.',
      );
    }
  }

  private async buildOrderResponse(order: CoursePurchaseOrder) {
    const course =
      order.course ??
      (order.courseId
        ? await this.courseRepository.findOne({
            where: {
              id: order.courseId,
            },
          })
        : null);

    return {
      ...this.mapOrderResponse(order),
      course: {
        id: order.courseId,
        title: course?.title ?? null,
        subtitle: course?.subtitle ?? null,
        isFree: course?.isFree ?? null,
      },
    };
  }

  private mapOrderResponse(order: CoursePurchaseOrder) {
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      course: {
        id: order.courseId,
        title: order.course?.title ?? null,
        subtitle: order.course?.subtitle ?? null,
      },
      pricing: {
        baseCurrency: CommerceCurrency.EUR,
        basePriceEur: order.basePriceEur,
        couponCode: order.couponCodeSnapshot,
        discountPercentage: order.discountPercentage,
        discountAmountEur: order.discountAmountEur,
        payableAmountEur: order.payableAmountEur,
        paymentCurrency: order.paymentCurrency,
        forexRate: order.forexRateSnapshot,
        paymentAmount: order.paymentAmount,
      },
      paymentProvider: order.paymentProvider,
      storeProduct: order.providerSnapshot
        ? {
            providerProductId: order.providerSnapshot.providerProductId,
            provider: order.providerSnapshot.provider,
            productId: order.providerSnapshot.productId,
            productType: order.providerSnapshot.productType,
            accessType: order.providerSnapshot.accessType,
            durationDays: order.providerSnapshot.durationDays,
            basePlanId: order.providerSnapshot.basePlanId,
            offerId: order.providerSnapshot.offerId,
          }
        : null,
      verification: order.providerTransaction
        ? {
            environment: order.providerTransaction.environment,
            status: order.providerTransaction.verificationStatus,
            providerTransactionId:
              order.providerTransaction.providerTransactionId,
            verifiedAt: order.providerTransaction.verifiedAt,
          }
        : null,
      status: order.status,
      paidAt: order.paidAt,
      refundedAt: order.refundedAt,
      entitlementExpiresAt: order.entitlementExpiresAt,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
  }

  private generateOrderNumber(): string {
    const date = new Date();

    const datePart = [
      date.getUTCFullYear(),
      String(date.getUTCMonth() + 1).padStart(2, '0'),
      String(date.getUTCDate()).padStart(2, '0'),
    ].join('');

    const randomPart = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();

    return `IT-SHK-${datePart}-${randomPart}`;
  }

  private async assertProductNotMappedToPackage(
    provider: CoursePaymentProvider,
    productId: string,
  ): Promise<void> {
    const packageProduct = await this.storePackageProviderProductRepository
      .createQueryBuilder('packageProviderProduct')
      .where('packageProviderProduct.provider = :provider', {
        provider,
      })
      .andWhere('packageProviderProduct.productId = :productId', {
        productId,
      })
      .getOne();

    if (packageProduct) {
      throw new ConflictException(
        'This store product belongs to an AI, CV, or streak package and cannot be used to purchase a course.',
      );
    }
  }

  private async lockProviderTransactionIdentity(
    manager: EntityManager,
    provider: CoursePaymentProvider,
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

  private async assertTransactionNotUsedByPackage(
    provider: CoursePaymentProvider,
    providerTransactionId: string,
    tokenHash: string | null,
    manager: EntityManager,
  ): Promise<void> {
    const repository = manager.getRepository(StoreOrderProviderTransaction);

    const queryBuilder = repository
      .createQueryBuilder('packageTransaction')
      .where('packageTransaction.provider = :provider', {
        provider,
      })
      .andWhere(
        `(
        packageTransaction.providerTransactionId = :providerTransactionId
        ${tokenHash ? 'OR packageTransaction.tokenHash = :tokenHash' : ''}
      )`,
        {
          providerTransactionId,
          ...(tokenHash ? { tokenHash } : {}),
        },
      );

    const duplicate = await queryBuilder.getOne();

    if (duplicate) {
      throw new ConflictException(
        'This store purchase token or transaction ID has already been used for a package purchase.',
      );
    }
  }
}
