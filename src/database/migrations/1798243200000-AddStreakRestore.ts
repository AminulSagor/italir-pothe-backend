import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddStreakRestore1798243200000 implements MigrationInterface {
  name = 'AddStreakRestore1798243200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "user_streaks" ADD COLUMN "lostStreakDays" integer NOT NULL DEFAULT 0, ADD COLUMN "lostStreakLastDate" date',
    );
    await queryRunner.query(
      'ALTER TABLE "store_order_package_snapshots" ADD COLUMN "quantity" integer NOT NULL DEFAULT 1',
    );
    await queryRunner.query(
      'ALTER TABLE "store_order_reversals" ADD COLUMN "refundedQuantity" integer NOT NULL DEFAULT 0',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "store_order_reversals" DROP COLUMN "refundedQuantity"',
    );
    await queryRunner.query(
      'ALTER TABLE "store_order_package_snapshots" DROP COLUMN "quantity"',
    );
    await queryRunner.query(
      'ALTER TABLE "user_streaks" DROP COLUMN "lostStreakLastDate", DROP COLUMN "lostStreakDays"',
    );
  }
}
