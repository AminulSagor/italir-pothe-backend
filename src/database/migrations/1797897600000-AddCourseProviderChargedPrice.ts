import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCourseProviderChargedPrice1797897600000 implements MigrationInterface {
  name = 'AddCourseProviderChargedPrice1797897600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "course_order_provider_transactions" ADD "providerPriceMilliunits" numeric(20,0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_order_provider_transactions" ADD "providerCurrency" varchar(3)`,
    );
    await queryRunner.query(`
      ALTER TABLE "course_order_provider_transactions"
      ADD CONSTRAINT "CHK_course_provider_currency"
      CHECK (
        "providerCurrency" IS NULL OR
        "providerCurrency" ~ '^[A-Z]{3}$'
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "course_order_provider_transactions"
      ADD CONSTRAINT "CHK_course_provider_price_milliunits"
      CHECK (
        "providerPriceMilliunits" IS NULL OR
        "providerPriceMilliunits" >= 0
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "course_order_provider_transactions" DROP CONSTRAINT "CHK_course_provider_price_milliunits"`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_order_provider_transactions" DROP CONSTRAINT "CHK_course_provider_currency"`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_order_provider_transactions" DROP COLUMN "providerCurrency"`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_order_provider_transactions" DROP COLUMN "providerPriceMilliunits"`,
    );
  }
}
