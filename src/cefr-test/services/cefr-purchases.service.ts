import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository, SelectQueryBuilder } from 'typeorm';

import { StoreOrder } from '../../package-store/entities/store-order.entity';
import {
  StoreOrderStatus,
  StorePackageType,
  StorePaymentProvider,
} from '../../package-store/types/package-store.type';
import {
  CefrCreditGrant,
  getUsedCefrCredits,
} from '../entities/cefr-credit-grant.entity';
import { CefrUserState } from '../entities/cefr-user-state.entity';

const STATS_WINDOW_DAYS = 30;
const PAID_STATUSES = [StoreOrderStatus.COMPLETED, StoreOrderStatus.REFUNDED];

type PurchaseStatus = 'active' | 'refunded' | 'refund_requested';

@Injectable()
export class CefrPurchasesService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(StoreOrder)
    private readonly orderRepository: Repository<StoreOrder>,
    @InjectRepository(CefrCreditGrant)
    private readonly grantRepository: Repository<CefrCreditGrant>,
    @InjectRepository(CefrUserState)
    private readonly stateRepository: Repository<CefrUserState>,
  ) {}

  async getAdminPurchases(params: {
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const page = params.page ?? 1;
    const limit = params.limit ?? 20;
    const query = this.paidOrders()
      // Open refund requests come first.
      .leftJoin(CefrCreditGrant, 'creditGrant', 'creditGrant.orderId = o.id')
      .orderBy('creditGrant.refundRequestedAt', 'ASC', 'NULLS LAST')
      .addOrderBy('o.createdAt', 'DESC')
      .addOrderBy('o.id', 'ASC')
      .offset((page - 1) * limit)
      .limit(limit);
    const search = params.search?.trim();
    if (search) {
      query.andWhere(
        '(o.orderNumber ILIKE :search OR student.fullName ILIKE :search OR student.email ILIKE :search)',
        { search: `%${search}%` },
      );
    }

    const [[orders, total], stats] = await Promise.all([
      query.getManyAndCount(),
      this.getStats(),
    ]);
    const userIds = [...new Set(orders.map((order) => order.userId))];
    const [states, history] = userIds.length
      ? await Promise.all([
          this.stateRepository.findBy({ userId: In(userIds) }),
          this.paidOrders()
            .andWhere('o.userId IN (:...userIds)', { userIds })
            .orderBy('o.createdAt', 'DESC')
            .getMany(),
        ])
      : [[], []];
    const grants = await this.loadGrants(history);
    const levels = new Map(
      states.map((state) => [state.userId, state.finalLevel]),
    );

    return {
      items: orders.map((order) => ({
        ...this.mapPurchase(order, grants.get(order.id)),
        student: {
          id: order.userId,
          name: order.user?.fullName ?? null,
          email: order.user?.email ?? null,
          level: levels.get(order.userId) ?? null,
        },
        otherPurchases: history
          .filter(
            (item) => item.userId === order.userId && item.id !== order.id,
          )
          .map((item) => this.mapPurchase(item, grants.get(item.id))),
      })),
      stats,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async getUserPurchases(userId: string) {
    const orders = await this.paidOrders()
      .andWhere('o.userId = :userId', { userId })
      .orderBy('o.createdAt', 'DESC')
      .getMany();
    const grants = await this.loadGrants(orders);
    return {
      items: orders.map((order) =>
        this.mapPurchase(order, grants.get(order.id)),
      ),
    };
  }

  /** The admin decides. Apple purchases can only be refunded by Apple. */
  async requestRefund(userId: string, orderId: string, reason?: string) {
    const order = await this.orderRepository.findOne({
      where: { id: orderId, userId },
      relations: { payment: true, snapshot: true },
    });
    if (order?.snapshot.packageType !== StorePackageType.CEFR_CREDIT) {
      throw new NotFoundException('Purchase not found.');
    }
    if (order.payment.provider === StorePaymentProvider.APP_STORE) {
      throw new BadRequestException(
        'Apple handles refunds for App Store purchases. Request it from Apple.',
      );
    }

    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(CefrCreditGrant);
      const grant = await repository.findOne({
        where: { orderId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!grant || grant.revokedAt) {
        throw new ConflictException('This purchase was already refunded.');
      }
      if (getUsedCefrCredits(grant) > 0) {
        throw new ConflictException(
          'This purchase cannot be refunded because a test credit was already used.',
        );
      }
      grant.refundRequestedAt = grant.refundRequestedAt ?? new Date();
      grant.refundRequestReason = reason?.trim() || grant.refundRequestReason;
      await repository.save(grant);
    });

    return this.getUserPurchases(userId);
  }

  private paidOrders(): SelectQueryBuilder<StoreOrder> {
    return this.orderRepository
      .createQueryBuilder('o')
      .innerJoinAndSelect('o.snapshot', 'snapshot')
      .innerJoinAndSelect('o.pricing', 'pricing')
      .innerJoinAndSelect('o.payment', 'payment')
      .leftJoinAndSelect('o.user', 'student')
      .where('snapshot.packageType = :packageType', {
        packageType: StorePackageType.CEFR_CREDIT,
      })
      .andWhere('o.status IN (:...statuses)', { statuses: PAID_STATUSES });
  }

  private async loadGrants(
    orders: StoreOrder[],
  ): Promise<Map<string, CefrCreditGrant>> {
    if (!orders.length) return new Map();
    const grants = await this.grantRepository.findBy({
      orderId: In(orders.map((order) => order.id)),
    });
    return new Map(grants.map((grant) => [grant.orderId, grant]));
  }

  private mapPurchase(order: StoreOrder, grant?: CefrCreditGrant) {
    const usedCredits = grant ? getUsedCefrCredits(grant) : 0;
    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      purchasedAt: order.payment.paidAt ?? order.createdAt,
      credits: order.snapshot.cefrCreditCount ?? 0,
      usedCredits,
      remainingCredits: grant?.remainingCredits ?? 0,
      amountEur: order.pricing.totalAmountEur,
      provider: order.payment.provider,
      status: this.getStatus(order, grant),
      refundRequestReason: grant?.refundRequestReason ?? null,
      /** Only unused Google Play purchases can be refunded by us. */
      canRefund:
        order.status === StoreOrderStatus.COMPLETED &&
        order.payment.provider === StorePaymentProvider.GOOGLE_PLAY &&
        usedCredits === 0,
    };
  }

  private getStatus(
    order: StoreOrder,
    grant?: CefrCreditGrant,
  ): PurchaseStatus {
    if (order.status === StoreOrderStatus.REFUNDED) return 'refunded';
    return grant?.refundRequestedAt ? 'refund_requested' : 'active';
  }

  private async getStats() {
    const since = new Date(Date.now() - STATS_WINDOW_DAYS * 86_400_000);
    const [students, totals, recent] = await Promise.all([
      this.stateRepository.count(),
      this.sumOrders('COUNT(*)', 'COUNT(DISTINCT o.userId)').getRawOne<{
        first: string;
        second: string;
      }>(),
      this.sumOrders('COALESCE(SUM(pricing.totalAmountEur), 0)', 'COUNT(*)')
        .andWhere('payment.paidAt >= :since', { since })
        .getRawOne<{ first: string; second: string }>(),
    ]);
    const buyers = Number(totals?.second ?? 0);
    return {
      students,
      activePurchases: Number(totals?.first ?? 0),
      revenueLast30DaysEur: Number(recent?.first ?? 0),
      conversionPercentage: students
        ? Math.min(100, Math.round((buyers / students) * 1000) / 10)
        : 0,
    };
  }

  private sumOrders(first: string, second: string) {
    return this.orderRepository
      .createQueryBuilder('o')
      .innerJoin('o.snapshot', 'snapshot')
      .innerJoin('o.pricing', 'pricing')
      .innerJoin('o.payment', 'payment')
      .select(first, 'first')
      .addSelect(second, 'second')
      .where('snapshot.packageType = :packageType', {
        packageType: StorePackageType.CEFR_CREDIT,
      })
      .andWhere('o.status = :status', { status: StoreOrderStatus.COMPLETED });
  }
}
