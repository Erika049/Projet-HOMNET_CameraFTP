-- CreateEnum
CREATE TYPE "camera_protocol" AS ENUM ('ftp', 'ftps', 'sftp');

-- AlterTable
ALTER TABLE "cameras"
  ADD COLUMN "manufacturer" TEXT,
  ADD COLUMN "model" TEXT,
  ADD COLUMN "location" TEXT,
  ADD COLUMN "resolution" TEXT,
  ADD COLUMN "transfer_protocol" "camera_protocol" NOT NULL DEFAULT 'ftp';
