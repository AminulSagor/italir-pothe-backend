import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPackageAppleCouponOffer1797811200000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE store_package_provider_products ADD COLUMN "appleCouponOfferId" varchar(255)',
    );
    await queryRunner.query(
      'ALTER TABLE store_order_provider_snapshots ADD COLUMN "applePackageCoupon" boolean NOT NULL DEFAULT false',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE store_order_provider_snapshots DROP COLUMN "applePackageCoupon"',
    );
    await queryRunner.query(
      'ALTER TABLE store_package_provider_products DROP COLUMN "appleCouponOfferId"',
    );
  }
}
