-- AlterTable
ALTER TABLE "refresh_tokens" ADD COLUMN "family_id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
ADD COLUMN "revoked_at" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_family_id_idx" ON "refresh_tokens"("family_id");
