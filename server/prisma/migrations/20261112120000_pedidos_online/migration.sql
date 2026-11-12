-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Invoice" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "uuid" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'F2',
    "orderId" INTEGER,
    "rectifiesId" INTEGER,
    "series" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "numSerie" TEXT NOT NULL,
    "issuedAt" DATETIME NOT NULL,
    "issueDate" TEXT NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "taxCents" INTEGER NOT NULL,
    "breakdown" TEXT NOT NULL,
    "chainSeq" INTEGER,
    "issuerNif" TEXT,
    "hash" TEXT,
    "recordXml" TEXT,
    "qrUrl" TEXT,
    "environment" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Invoice_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Invoice_rectifiesId_fkey" FOREIGN KEY ("rectifiesId") REFERENCES "Invoice" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Invoice" ("breakdown", "chainSeq", "createdAt", "environment", "hash", "id", "issueDate", "issuedAt", "issuerNif", "numSerie", "number", "orderId", "qrUrl", "recordXml", "series", "taxCents", "totalCents", "uuid") SELECT "breakdown", "chainSeq", "createdAt", "environment", "hash", "id", "issueDate", "issuedAt", "issuerNif", "numSerie", "number", "orderId", "qrUrl", "recordXml", "series", "taxCents", "totalCents", "uuid" FROM "Invoice";
DROP TABLE "Invoice";
ALTER TABLE "new_Invoice" RENAME TO "Invoice";
CREATE UNIQUE INDEX "Invoice_uuid_key" ON "Invoice"("uuid");
CREATE UNIQUE INDEX "Invoice_orderId_key" ON "Invoice"("orderId");
CREATE UNIQUE INDEX "Invoice_rectifiesId_key" ON "Invoice"("rectifiesId");
CREATE UNIQUE INDEX "Invoice_numSerie_key" ON "Invoice"("numSerie");
CREATE UNIQUE INDEX "Invoice_chainSeq_key" ON "Invoice"("chainSeq");
CREATE UNIQUE INDEX "Invoice_series_number_key" ON "Invoice"("series", "number");
CREATE TABLE "new_Order" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "uuid" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "channel" TEXT NOT NULL DEFAULT 'TABLE',
    "tableId" INTEGER,
    "waiterId" INTEGER NOT NULL,
    "paymentMethod" TEXT,
    "onlineOrderId" TEXT,
    "onlineNumber" INTEGER,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "customerEmail" TEXT,
    "pickupAt" DATETIME,
    "notes" TEXT,
    "fulfillment" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" DATETIME,
    CONSTRAINT "Order_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "Table" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Order_waiterId_fkey" FOREIGN KEY ("waiterId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Order" ("closedAt", "createdAt", "id", "paymentMethod", "status", "tableId", "updatedAt", "uuid", "waiterId") SELECT "closedAt", "createdAt", "id", "paymentMethod", "status", "tableId", "updatedAt", "uuid", "waiterId" FROM "Order";
DROP TABLE "Order";
ALTER TABLE "new_Order" RENAME TO "Order";
CREATE UNIQUE INDEX "Order_uuid_key" ON "Order"("uuid");
CREATE UNIQUE INDEX "Order_onlineOrderId_key" ON "Order"("onlineOrderId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

