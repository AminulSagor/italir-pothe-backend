import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';

import { StorePackageCommerce } from '../../package-store/entities/store-package-commerce.entity';
import { StorePackageEntitlement } from '../../package-store/entities/store-package-entitlement.entity';
import { StorePackageProviderProduct } from '../../package-store/entities/store-package-provider-product.entity';
import { StorePackage } from '../../package-store/entities/store-package.entity';
import { PackageStoreService } from '../../package-store/services/package-store.service';
import {
  StoreBillingModel,
  StoreMarketingBadge,
  StorePackageStatus,
  StorePackageType,
  StorePaymentProvider,
  StoreProviderProductType,
} from '../../package-store/types/package-store.type';
import { UpdateCefrPricingDto } from '../dto/cefr-credits.dto';
import { CefrCreditPack } from '../entities/cefr-credit-pack.entity';
import { CefrSettings } from '../entities/cefr-settings.entity';
import { CefrAccessService } from './cefr-access.service';

const SINGLE_CREDITS = 1;

interface PackInput {
  id?: string;
  credits: number;
  discount: number;
  enabled: boolean;
  googleProductId: string | null;
  appleProductId: string | null;
}

interface ProductTarget {
  packageId: string;
  provider: StorePaymentProvider;
  productId: string;
}

interface PackWithPackage {
  pack: CefrCreditPack;
  storePackage: StorePackage;
}

/** Discounted price of a pack, calculated in cents. */
export const getCefrPackPrice = (
  basePrice: number,
  credits: number,
  discount: number,
): string => {
  const fullCents = Math.round(basePrice * 100) * credits;
  const paidShare = 10000 - Math.round(discount * 100);
  return (Math.round((fullCents * paidShare) / 10000) / 100).toFixed(2);
};

@Injectable()
export class CefrPricingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly accessService: CefrAccessService,
    private readonly packageStoreService: PackageStoreService,
    @InjectRepository(CefrCreditPack)
    private readonly packRepository: Repository<CefrCreditPack>,
    @InjectRepository(StorePackage)
    private readonly packageRepository: Repository<StorePackage>,
  ) {}

  async getPricing() {
    const settings = await this.accessService.getSettings();
    const packs = await this.loadPacks();
    const single = packs.find(({ pack }) => pack.credits === SINGLE_CREDITS);

    return {
      program: 'cefr' as const,
      active: settings.creditSalesEnabled,
      basePrice: Number(settings.baseCreditPriceEur),
      maxDiscountCap: settings.maxDiscountPercentage,
      minCreditsPerPack: settings.minCreditsPerPack,
      maxOrderCap: settings.maxCreditsPerPack,
      freeTrial: {
        active: settings.freeTestsEnabled,
        creditLimit: settings.freeTestLimit,
      },
      ...this.mapProductIds(single?.storePackage),
      tiers: packs
        .filter(({ pack }) => pack.credits > SINGLE_CREDITS)
        .map(({ pack, storePackage }) => ({
          id: pack.id,
          minCredits: pack.credits,
          discount: Number(pack.discountPercentage),
          enabled: pack.enabled,
          ...this.mapProductIds(storePackage),
        })),
    };
  }

  async updatePricing(adminId: string, dto: UpdateCefrPricingDto) {
    const inputs = this.buildInputs(dto);

    await this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        'cefr-credit-pricing',
      ]);
      const settings = await this.accessService.getSettings(manager);
      await manager.getRepository(CefrSettings).update(settings.id, {
        creditSalesEnabled: dto.active,
        baseCreditPriceEur: dto.basePrice.toFixed(2),
        maxDiscountPercentage: dto.maxDiscountCap,
        minCreditsPerPack: dto.minCreditsPerPack,
        maxCreditsPerPack: dto.maxOrderCap,
        freeTestsEnabled: dto.freeTrial.active,
        freeTestLimit: dto.freeTrial.creditLimit,
        updatedByAdminId: adminId,
      });

      const packRepository = manager.getRepository(CefrCreditPack);
      const existing = await packRepository.find();
      const keptIds = new Set<string>();
      const targets: ProductTarget[] = [];

      for (const input of inputs) {
        const current =
          input.credits === SINGLE_CREDITS
            ? existing.find((pack) => pack.credits === SINGLE_CREDITS)
            : existing.find((pack) => pack.id === input.id);
        if (input.id && !current) {
          throw new NotFoundException(
            'A discount tier no longer exists. Reload the page and try again.',
          );
        }
        const pack = await this.savePack(manager, dto, input, current);
        keptIds.add(pack.id);
        targets.push(...this.getTargets(pack.packageId, input));
      }

      const removed = existing.filter((pack) => !keptIds.has(pack.id));
      if (removed.length) {
        // Old orders still point to the package, so it is only archived.
        await manager
          .getRepository(StorePackage)
          .update(
            { id: In(removed.map((pack) => pack.packageId)) },
            { status: StorePackageStatus.ARCHIVED, archivedAt: new Date() },
          );
        await packRepository.delete({ id: In(removed.map((p) => p.id)) });
      }

      await this.syncProducts(manager, targets);
    });

    return this.getPricing();
  }

  /** What the app can sell in one store. Packs without a product are left out. */
  async getPacks(provider: StorePaymentProvider) {
    const settings = await this.accessService.getSettings();
    const basePrice = Number(settings.baseCreditPriceEur);
    const packs = settings.creditSalesEnabled ? await this.loadPacks() : [];
    const items = packs.flatMap(({ pack, storePackage }) => {
      const productId = this.findProductId(storePackage, provider);
      if (storePackage.status !== StorePackageStatus.PUBLISHED || !productId) {
        return [];
      }
      return [
        {
          packageId: storePackage.id,
          productId,
          credits: pack.credits,
          discountPercentage: Number(pack.discountPercentage),
          priceEur: storePackage.commerce.priceEur,
          fullPriceEur: getCefrPackPrice(basePrice, pack.credits, 0),
        },
      ];
    });

    return {
      active: settings.creditSalesEnabled,
      minCredits: settings.minCreditsPerPack,
      maxCredits: settings.maxCreditsPerPack,
      /** Can be bought several times at once, always without a discount. */
      single: items.find((item) => item.credits === SINGLE_CREDITS) ?? null,
      packs: items.filter((item) => item.credits > SINGLE_CREDITS),
    };
  }

  private buildInputs(dto: UpdateCefrPricingDto): PackInput[] {
    if (dto.maxOrderCap < dto.minCreditsPerPack) {
      throw new BadRequestException(
        'Max order cap must not be lower than the minimum pack size.',
      );
    }
    const clean = (value?: string | null) => value?.trim() || null;
    const inputs: PackInput[] = [
      {
        credits: SINGLE_CREDITS,
        discount: 0,
        enabled: true,
        googleProductId: clean(dto.googleProductId),
        appleProductId: clean(dto.appleProductId),
      },
      ...dto.tiers.map((tier) => ({
        id: tier.id,
        credits: tier.minCredits,
        discount: tier.discount,
        enabled: tier.enabled,
        googleProductId: clean(tier.googleProductId),
        appleProductId: clean(tier.appleProductId),
      })),
    ];

    for (const { credits, discount } of inputs.slice(1)) {
      if (credits < dto.minCreditsPerPack || credits > dto.maxOrderCap) {
        throw new BadRequestException(
          `The ${credits} credit pack is outside the allowed pack size.`,
        );
      }
      if (discount > dto.maxDiscountCap) {
        throw new BadRequestException(
          `The ${credits} credit pack is above the max discount cap.`,
        );
      }
    }
    this.assertUnique(
      inputs.map((input) => input.credits),
      'Two discount tiers use the same number of credits.',
    );
    this.assertUnique(
      inputs.flatMap((input) => input.id ?? []),
      'A discount tier was sent twice.',
    );
    this.assertUnique(
      inputs.flatMap((input) => input.googleProductId ?? []),
      'Every pack needs its own Google Play product ID.',
    );
    this.assertUnique(
      inputs.flatMap((input) => input.appleProductId ?? []),
      'Every pack needs its own App Store product ID.',
    );
    return inputs;
  }

  private assertUnique(values: Array<string | number>, message: string): void {
    if (new Set(values).size !== values.length) {
      throw new BadRequestException(message);
    }
  }

  private async savePack(
    manager: EntityManager,
    dto: UpdateCefrPricingDto,
    input: PackInput,
    current?: CefrCreditPack,
  ): Promise<CefrCreditPack> {
    const packageRepository = manager.getRepository(StorePackage);
    const commerceRepository = manager.getRepository(StorePackageCommerce);
    const entitlementRepository = manager.getRepository(
      StorePackageEntitlement,
    );
    const packRepository = manager.getRepository(CefrCreditPack);
    const published = dto.active && input.enabled;
    const now = new Date();
    const details = {
      name:
        input.credits === SINGLE_CREDITS
          ? 'CEFR Test Credit'
          : `${input.credits} CEFR Test Credits`,
      sortOrder: input.credits,
      status: published
        ? StorePackageStatus.PUBLISHED
        : StorePackageStatus.ARCHIVED,
      archivedAt: published ? null : now,
    };
    const priceEur = getCefrPackPrice(
      dto.basePrice,
      input.credits,
      input.discount,
    );
    const rule = {
      credits: input.credits,
      discountPercentage: input.discount.toFixed(2),
      enabled: input.enabled,
    };

    if (current) {
      const { packageId } = current;
      await packageRepository.update(packageId, details);
      await commerceRepository.update({ packageId }, { priceEur });
      await entitlementRepository.update(
        { packageId },
        { cefrCreditCount: input.credits },
      );
      return packRepository.save({ ...current, ...rule });
    }

    const storePackage = await packageRepository.save(
      packageRepository.create({
        ...details,
        packageType: StorePackageType.CEFR_CREDIT,
        description: null,
        publishedAt: now,
      }),
    );
    await commerceRepository.save(
      commerceRepository.create({
        packageId: storePackage.id,
        priceEur,
        billingModel: StoreBillingModel.ONE_TIME,
        marketingBadge: StoreMarketingBadge.NONE,
        couponsEnabled: false,
        couponCode: null,
      }),
    );
    await entitlementRepository.save(
      entitlementRepository.create({
        packageId: storePackage.id,
        cefrCreditCount: input.credits,
      }),
    );
    return packRepository.save(
      packRepository.create({ ...rule, packageId: storePackage.id }),
    );
  }

  private getTargets(packageId: string, input: PackInput): ProductTarget[] {
    const targets: ProductTarget[] = [];
    if (input.googleProductId) {
      targets.push({
        packageId,
        provider: StorePaymentProvider.GOOGLE_PLAY,
        productId: input.googleProductId,
      });
    }
    if (input.appleProductId) {
      targets.push({
        packageId,
        provider: StorePaymentProvider.APP_STORE,
        productId: input.appleProductId,
      });
    }
    return targets;
  }

  /** Makes exactly these store products active for CEFR packages. */
  private async syncProducts(
    manager: EntityManager,
    targets: ProductTarget[],
  ): Promise<void> {
    const repository = manager.getRepository(StorePackageProviderProduct);
    const packages = await manager.getRepository(StorePackage).find({
      select: { id: true },
      where: { packageType: StorePackageType.CEFR_CREDIT },
    });
    await repository.update(
      { packageId: In(packages.map((item) => item.id)) },
      { isActive: false },
    );

    for (const target of targets) {
      const existing = await this.packageStoreService.claimCefrProviderProduct(
        manager,
        target.provider,
        target.productId,
      );
      if (existing) {
        await repository.update(existing.id, {
          packageId: target.packageId,
          isActive: true,
        });
      } else {
        await repository.save(
          repository.create({
            ...target,
            productType: StoreProviderProductType.CONSUMABLE,
            basePlanId: null,
            offerId: null,
            isActive: true,
          }),
        );
      }
    }
  }

  private async loadPacks(): Promise<PackWithPackage[]> {
    const packs = await this.packRepository.find({ order: { credits: 'ASC' } });
    if (!packs.length) return [];

    const packages = await this.packageRepository.find({
      where: { id: In(packs.map((pack) => pack.packageId)) },
      relations: { commerce: true, providerProducts: true },
    });
    const byId = new Map(packages.map((item) => [item.id, item]));
    return packs.flatMap((pack) => {
      const storePackage = byId.get(pack.packageId);
      return storePackage ? [{ pack, storePackage }] : [];
    });
  }

  private findProductId(
    storePackage: StorePackage | undefined,
    provider: StorePaymentProvider,
  ): string | null {
    const product = storePackage?.providerProducts.find(
      (item) => item.provider === provider && item.isActive,
    );
    return product?.productId ?? null;
  }

  private mapProductIds(storePackage?: StorePackage) {
    return {
      googleProductId: this.findProductId(
        storePackage,
        StorePaymentProvider.GOOGLE_PLAY,
      ),
      appleProductId: this.findProductId(
        storePackage,
        StorePaymentProvider.APP_STORE,
      ),
    };
  }
}
