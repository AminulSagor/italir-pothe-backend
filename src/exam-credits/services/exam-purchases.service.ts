import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, In, Repository, SelectQueryBuilder } from 'typeorm';

import { StoreOrder } from '../../package-store/entities/store-order.entity';
import {
  StoreOrderStatus,
  StorePaymentProvider,
} from '../../package-store/types/package-store.type';
import { EXAM_CREDITS } from '../constants/exam-credits.constant';
import {
  type ExamCreditGrant,
  getUsedCredits,
} from '../entities/exam-credit-grant.base';
import type { ExamCreditPackageType } from '../types/exam-credits.type';

const STATS_WINDOW_DAYS = 30;
const PAID_STATUSES = [StoreOrderStatus.COMPLETED, StoreOrderStatus.REFUNDED];

type PurchaseStatus = 'active' | 'refunded' | 'refund_requested';

/** Bought test credits of one exam. */
export abstract class ExamPurchasesService {
  private readonly orderRepository: Repository<StoreOrder>;

  protected constructor(
    private readonly packageType: ExamCreditPackageType,
    private readonly dataSource: DataSource,
  ) {
    this.orderRepository = dataSource.getRepository(StoreOrder);
  }

  /** Students who took this exam. */
  protected abstract countStudents(): Promise<number>;

  /** The level shown next to a student. */
  protected abstract getLevels(
    userIds: string[],
  ): Promise<Map<string, string | null>>;

  private get exam() {
    return EXAM_CREDITS[this.packageType];
  }

  async getAdminPurchases(params: {
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const page = params.page ?? 1;
    const limit = params.limit ?? 20;
    const query = this.paidOrders()
      // Open refund requests come first.
      .leftJoin(this.exam.grant, 'creditGrant', 'creditGrant.orderId = o.id')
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
    const [levels, history] = userIds.length
      ? await Promise.all([
          this.getLevels(userIds),
          this.paidOrders()
            .andWhere('o.userId IN (:...userIds)', { userIds })
            .orderBy('o.createdAt', 'DESC')
            .getMany(),
        ])
      : [new Map<string, string | null>(), []];
    const grants = await this.loadGrants(history);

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
    if (order?.snapshot.packageType !== this.packageType) {
      throw new NotFoundException('Purchase not found.');
    }
    if (order.payment.provider === StorePaymentProvider.APP_STORE) {
      throw new BadRequestException(
        'Apple handles refunds for App Store purchases. Request it from Apple.',
      );
    }

    await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(this.exam.grant);
      const grant = await repository.findOne({
        where: { orderId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!grant || grant.revokedAt) {
        throw new ConflictException('This purchase was already refunded.');
      }
      if (getUsedCredits(grant) > 0) {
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
        packageType: this.packageType,
      })
      .andWhere('o.status IN (:...statuses)', { statuses: PAID_STATUSES });
  }

  private async loadGrants(
    orders: StoreOrder[],
  ): Promise<Map<string, ExamCreditGrant>> {
    if (!orders.length) return new Map();
    const grants = await this.dataSource.getRepository(this.exam.grant).findBy({
      orderId: In(orders.map((order) => order.id)),
    });
    return new Map(grants.map((grant) => [grant.orderId, grant]));
  }

  private mapPurchase(order: StoreOrder, grant?: ExamCreditGrant) {
    const usedCredits = grant ? getUsedCredits(grant) : 0;
    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      purchasedAt: order.payment.paidAt ?? order.createdAt,
      credits: order.snapshot[this.exam.countColumn] ?? 0,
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
    grant?: ExamCreditGrant,
  ): PurchaseStatus {
    if (order.status === StoreOrderStatus.REFUNDED) return 'refunded';
    return grant?.refundRequestedAt ? 'refund_requested' : 'active';
  }

  private async getStats() {
    const since = new Date(Date.now() - STATS_WINDOW_DAYS * 86_400_000);
    const [students, totals, recent] = await Promise.all([
      this.countStudents(),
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
        packageType: this.packageType,
      })
      .andWhere('o.status = :status', { status: StoreOrderStatus.COMPLETED });
  }
}
