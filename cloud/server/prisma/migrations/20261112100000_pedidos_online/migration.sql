-- AlterTable
ALTER TABLE "EmailMessage" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'RECEIPT',
ADD COLUMN     "onlineOrderId" TEXT,
ALTER COLUMN "invoiceId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "OnlinePayment" ADD COLUMN     "onlineOrderId" TEXT,
ADD COLUMN     "refundRef" TEXT,
ADD COLUMN     "refundedAt" TIMESTAMP(3),
ALTER COLUMN "tableId" DROP NOT NULL,
ALTER COLUMN "orderLocalUuid" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "allergens" JSONB,
ADD COLUMN     "description" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "imageId" TEXT,
ADD COLUMN     "onlineAvailable" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "slug" TEXT;

-- AlterTable
ALTER TABLE "TenantSettings" ADD COLUMN     "onlineOrderHours" JSONB,
ADD COLUMN     "onlineOrderSeq" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "onlineOrdersEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "onlineOrdersPaused" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "phone" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "pickupNote" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "pickupPrepMinutes" INTEGER NOT NULL DEFAULT 20;

-- CreateTable
CREATE TABLE "ProductImage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductImage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineOrder" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "token" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "customerEmail" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "pickupAt" TIMESTAMP(3) NOT NULL,
    "items" JSONB NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
    "claimedByDeviceId" TEXT,
    "localOrderUuid" TEXT,
    "paidAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "readyAt" TIMESTAMP(3),
    "pickedUpAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "refundStatus" TEXT,
    "refundError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlineOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnlineOrder_token_key" ON "OnlineOrder"("token");

-- CreateIndex
CREATE INDEX "OnlineOrder_tenantId_status_idx" ON "OnlineOrder"("tenantId", "status");

-- CreateIndex
CREATE INDEX "OnlineOrder_status_paidAt_idx" ON "OnlineOrder"("status", "paidAt");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineOrder_tenantId_number_key" ON "OnlineOrder"("tenantId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "EmailMessage_onlineOrderId_kind_key" ON "EmailMessage"("onlineOrderId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "OnlinePayment_onlineOrderId_key" ON "OnlinePayment"("onlineOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "Product_imageId_key" ON "Product"("imageId");

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_slug_key" ON "Tenant"("slug");

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "ProductImage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductImage" ADD CONSTRAINT "ProductImage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlinePayment" ADD CONSTRAINT "OnlinePayment_onlineOrderId_fkey" FOREIGN KEY ("onlineOrderId") REFERENCES "OnlineOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineOrder" ADD CONSTRAINT "OnlineOrder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_onlineOrderId_fkey" FOREIGN KEY ("onlineOrderId") REFERENCES "OnlineOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Dirección de la página de pedidos de los restaurantes ya dados de alta,
-- a partir de su usuario (con sufijo si dos coinciden)
UPDATE "Tenant" t SET "slug" = s."slug"
FROM (
  SELECT "id", "base" || CASE WHEN "rn" > 1 THEN '-' || "rn" ELSE '' END AS "slug"
  FROM (
    SELECT "id",
           trim(both '-' from lower(regexp_replace("username", '[^a-zA-Z0-9]+', '-', 'g'))) AS "base",
           ROW_NUMBER() OVER (
             PARTITION BY trim(both '-' from lower(regexp_replace("username", '[^a-zA-Z0-9]+', '-', 'g')))
             ORDER BY "createdAt"
           ) AS "rn"
    FROM "Tenant"
  ) x
) s
WHERE t."id" = s."id" AND t."slug" IS NULL;
