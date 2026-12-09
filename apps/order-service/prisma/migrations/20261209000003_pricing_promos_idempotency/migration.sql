-- AlterTable
ALTER TABLE "orders"
ADD COLUMN "subtotal_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "fee_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "tax_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "discount_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "promo_code" TEXT;

-- AlterTable
ALTER TABLE "checkout_jobs"
ADD COLUMN "promo_code" TEXT,
ADD COLUMN "idempotency_key" TEXT;

-- CreateTable
CREATE TABLE "promo_codes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "event_id" TEXT,
    "percent_off" INTEGER NOT NULL,
    "max_uses" INTEGER,
    "used_count" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promo_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "checkout_jobs_idempotency_key_key" ON "checkout_jobs"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "promo_codes_code_key" ON "promo_codes"("code");
