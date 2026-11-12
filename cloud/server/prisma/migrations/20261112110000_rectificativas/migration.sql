-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "rectifiesLocalUuid" TEXT,
ADD COLUMN     "type" TEXT NOT NULL DEFAULT 'F2';

