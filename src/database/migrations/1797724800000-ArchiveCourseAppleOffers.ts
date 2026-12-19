import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ArchiveCourseAppleOffers1797724800000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE course_apple_offer_history (
        "providerProductId" uuid NOT NULL,
        "courseId" uuid NOT NULL,
        "productId" varchar(255) NOT NULL,
        "offerId" varchar(255) NOT NULL,
        "accessType" varchar(30) NOT NULL,
        "durationDays" smallint,
        "couponCode" varchar(80) NOT NULL,
        "basePriceEur" numeric(10,2) NOT NULL,
        "recordedAt" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("productId", "offerId", "providerProductId")
      )
    `);

    // Only product-owned order snapshots establish pre-migration history.
    await queryRunner.query(`
      INSERT INTO course_apple_offer_history
        ("providerProductId", "courseId", "productId", "offerId", "accessType",
         "durationDays", "couponCode", "basePriceEur")
      SELECT s."providerProductId", o."courseId", s."productId", s."offerId",
             s."accessType", s."durationDays", o."couponCodeSnapshot", o."basePriceEur"
      FROM course_order_provider_snapshots s
      JOIN course_purchase_orders o ON o.id = s."orderId"
      JOIN influencer_order_attributions a ON a."orderId" = o.id
        AND a."orderDomain" = 'course' AND a."ownerType" = 'product'
      WHERE s.provider = 'app_store' AND s."offerId" IS NOT NULL
        AND o."courseId" IS NOT NULL AND o."couponCodeSnapshot" IS NOT NULL
      ORDER BY o."createdAt"
      ON CONFLICT DO NOTHING
    `);

    // Capture the outgoing pair, regardless of which admin form is saved first.
    // BEFORE triggers still see the previous row in the joined tables.
    await queryRunner.query(`
      CREATE FUNCTION archive_course_apple_offer() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO course_apple_offer_history
          ("providerProductId", "courseId", "productId", "offerId", "accessType",
           "durationDays", "couponCode", "basePriceEur")
        SELECT p.id, c.id, p."productId", p."offerId", p."accessType",
               p."durationDays", upper(trim(code.value)), c.price
        FROM course_provider_products p
        JOIN courses c ON c.id = p."courseId"
        CROSS JOIN LATERAL (SELECT CASE WHEN p."accessType" = 'lifetime'
          THEN c."couponCode" ELSE c."timeLimitedCouponCode" END AS value) code
        WHERE ((TG_TABLE_NAME = 'courses' AND c.id = OLD.id)
            OR (TG_TABLE_NAME = 'course_provider_products' AND p.id = OLD.id))
          AND p.provider = 'app_store' AND p."isActive"
          AND p."offerId" IS NOT NULL AND trim(p."offerId") <> ''
          AND c.price > 0 AND trim(code.value) <> ''
          AND left(lower(p."productId"), 7) <> 'coupon_'
        ON CONFLICT DO NOTHING;
        RETURN NEW;
      END;
      $$
    `);
    await queryRunner.query(`
      CREATE TRIGGER archive_apple_offer_before_product_change
      BEFORE UPDATE OF "offerId", "isActive" ON course_provider_products
      FOR EACH ROW WHEN (OLD.provider = 'app_store' AND OLD."isActive"
        AND (OLD."offerId" IS DISTINCT FROM NEW."offerId" OR NOT NEW."isActive"))
      EXECUTE FUNCTION archive_course_apple_offer()
    `);
    await queryRunner.query(`
      CREATE TRIGGER archive_apple_offer_before_coupon_change
      BEFORE UPDATE OF "couponCode", "timeLimitedCouponCode" ON courses
      FOR EACH ROW WHEN (OLD."couponCode" IS DISTINCT FROM NEW."couponCode"
        OR OLD."timeLimitedCouponCode" IS DISTINCT FROM NEW."timeLimitedCouponCode")
      EXECUTE FUNCTION archive_course_apple_offer()
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER archive_apple_offer_before_coupon_change ON courses');
    await queryRunner.query('DROP TRIGGER archive_apple_offer_before_product_change ON course_provider_products');
    await queryRunner.query('DROP FUNCTION archive_course_apple_offer()');
    await queryRunner.query('DROP TABLE course_apple_offer_history');
  }
}
