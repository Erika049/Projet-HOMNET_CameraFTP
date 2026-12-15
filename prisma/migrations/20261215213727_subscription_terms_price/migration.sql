-- AlterTable
ALTER TABLE "public"."subscription_changes" ADD COLUMN     "period_ends_at" TIMESTAMPTZ(6),
ADD COLUMN     "price_amount" INTEGER;

-- AlterTable
ALTER TABLE "public"."subscriptions" ADD COLUMN     "currency" VARCHAR(3) NOT NULL DEFAULT 'XAF',
ADD COLUMN     "price_amount" INTEGER;
