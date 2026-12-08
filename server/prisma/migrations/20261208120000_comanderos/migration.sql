-- CreateTable
CREATE TABLE "Handheld" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "deviceKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" DATETIME
);

-- CreateIndex
CREATE UNIQUE INDEX "Handheld_deviceKey_key" ON "Handheld"("deviceKey");
