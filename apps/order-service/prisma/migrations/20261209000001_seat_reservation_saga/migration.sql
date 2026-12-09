-- AlterEnum
ALTER TYPE "SeatStatus" ADD VALUE 'reserved';

-- AlterTable
ALTER TABLE "orders" ADD COLUMN "expires_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "seat_inventory" ADD COLUMN "reserved_order_id" TEXT;

-- CreateIndex
CREATE INDEX "orders_status_expires_at_idx" ON "orders"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "orders_stripe_payment_intent_id_key" ON "orders"("stripe_payment_intent_id");

-- CreateIndex
CREATE INDEX "seat_inventory_status_held_until_idx" ON "seat_inventory"("status", "held_until");

-- CreateIndex
CREATE INDEX "seat_inventory_reserved_order_id_idx" ON "seat_inventory"("reserved_order_id");
