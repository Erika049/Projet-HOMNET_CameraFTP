-- CreateEnum
CREATE TYPE "public"."camera_transfer_account_status" AS ENUM ('actif', 'suspendu');

-- CreateTable
CREATE TABLE "public"."camera_transfer_accounts" (
    "id" UUID NOT NULL,
    "camera_id" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "home_dir" TEXT NOT NULL,
    "status" "public"."camera_transfer_account_status" NOT NULL DEFAULT 'actif',
    "last_password_reset_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "camera_transfer_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "camera_transfer_accounts_camera_id_key" ON "public"."camera_transfer_accounts"("camera_id");

-- CreateIndex
CREATE UNIQUE INDEX "camera_transfer_accounts_username_key" ON "public"."camera_transfer_accounts"("username");

-- CreateIndex
CREATE INDEX "camera_transfer_accounts_status_idx" ON "public"."camera_transfer_accounts"("status");

-- AddForeignKey
ALTER TABLE "public"."camera_transfer_accounts" ADD CONSTRAINT "camera_transfer_accounts_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "public"."cameras"("id") ON DELETE CASCADE ON UPDATE CASCADE;
