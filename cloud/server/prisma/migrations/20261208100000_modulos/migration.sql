-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "handhelds" JSONB;

-- CreateTable
CREATE TABLE "TenantModule" (
    "tenantId" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "since" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TenantModule_pkey" PRIMARY KEY ("tenantId","module")
);

-- CreateTable
CREATE TABLE "Operator" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Operator_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OperatorAudit" (
    "id" TEXT NOT NULL,
    "operatorId" TEXT,
    "tenantId" TEXT,
    "action" TEXT NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OperatorAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Operator_username_key" ON "Operator"("username");

-- CreateIndex
CREATE INDEX "OperatorAudit_tenantId_createdAt_idx" ON "OperatorAudit"("tenantId", "createdAt");

-- AddForeignKey
ALTER TABLE "TenantModule" ADD CONSTRAINT "TenantModule_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperatorAudit" ADD CONSTRAINT "OperatorAudit_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperatorAudit" ADD CONSTRAINT "OperatorAudit_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Restaurantes ya dados de alta: conservan lo que ya usaban
INSERT INTO "TenantModule" ("tenantId", "module", "quantity", "updatedAt")
SELECT t."id", 'tpv', GREATEST(1, (SELECT COUNT(*) FROM "Device" d WHERE d."tenantId" = t."id" AND d."revokedAt" IS NULL)), CURRENT_TIMESTAMP
FROM "Tenant" t;
INSERT INTO "TenantModule" ("tenantId", "module", "quantity", "updatedAt")
SELECT t."id", 'comandero', 5, CURRENT_TIMESTAMP FROM "Tenant" t;
INSERT INTO "TenantModule" ("tenantId", "module", "quantity", "updatedAt")
SELECT s."tenantId", 'pedidos_online', 1, CURRENT_TIMESTAMP FROM "TenantSettings" s WHERE s."onlineOrdersEnabled";
INSERT INTO "TenantModule" ("tenantId", "module", "quantity", "updatedAt")
SELECT s."tenantId", 'pago_mesa', 1, CURRENT_TIMESTAMP FROM "TenantSettings" s WHERE s."onlinePaymentsEnabled";
