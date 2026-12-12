-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "public"."client_status" AS ENUM ('actif', 'suspendu', 'resilie');

-- CreateEnum
CREATE TYPE "public"."camera_status" AS ENUM ('en_attente', 'active', 'hors_ligne', 'desactivee');

-- CreateEnum
CREATE TYPE "public"."image_status" AS ENUM ('disponible', 'rejetee', 'supprimee');

-- CreateEnum
CREATE TYPE "public"."subscription_status" AS ENUM ('actif', 'grace', 'expire', 'suspendu', 'resilie');

-- CreateEnum
CREATE TYPE "public"."video_request_status" AS ENUM ('en_attente', 'en_cours', 'terminee', 'terminee_avec_avertissement', 'echec', 'annulee');

-- CreateTable
CREATE TABLE "public"."clients" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" "public"."client_status" NOT NULL DEFAULT 'actif',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."offers" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "max_concurrent_generations" INTEGER,
    "max_videos" INTEGER,
    "retention_days" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."subscriptions" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "status" "public"."subscription_status" NOT NULL DEFAULT 'actif',
    "started_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."cameras" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "serial_number" TEXT NOT NULL,
    "status" "public"."camera_status" NOT NULL DEFAULT 'en_attente',
    "capture_interval_seconds" INTEGER NOT NULL DEFAULT 3,
    "last_received_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cameras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."images" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "camera_id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "captured_at" TIMESTAMP(3) NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL,
    "format" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "status" "public"."image_status" NOT NULL DEFAULT 'disponible',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "images_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."video_requests" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "camera_id" UUID NOT NULL,
    "name" TEXT,
    "period_start" TIMESTAMP(3) NOT NULL,
    "period_end" TIMESTAMP(3) NOT NULL,
    "cadence" INTEGER NOT NULL,
    "status" "public"."video_request_status" NOT NULL DEFAULT 'en_attente',
    "progress_percent" INTEGER NOT NULL DEFAULT 0,
    "image_count" INTEGER NOT NULL DEFAULT 0,
    "missing_image_count" INTEGER NOT NULL DEFAULT 0,
    "error_code" TEXT,
    "error_message" TEXT,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "video_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."videos" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "camera_id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "duration_seconds" INTEGER,
    "size_bytes" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "videos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "offers_code_key" ON "public"."offers"("code");

-- CreateIndex
CREATE INDEX "subscriptions_client_id_status_idx" ON "public"."subscriptions"("client_id", "status");

-- CreateIndex
CREATE INDEX "subscriptions_offer_id_idx" ON "public"."subscriptions"("offer_id");

-- CreateIndex
CREATE UNIQUE INDEX "cameras_serial_number_key" ON "public"."cameras"("serial_number");

-- CreateIndex
CREATE INDEX "cameras_client_id_idx" ON "public"."cameras"("client_id");

-- CreateIndex
CREATE INDEX "cameras_status_idx" ON "public"."cameras"("status");

-- CreateIndex
CREATE UNIQUE INDEX "images_storage_key_key" ON "public"."images"("storage_key");

-- CreateIndex
CREATE INDEX "images_client_id_received_at_idx" ON "public"."images"("client_id", "received_at");

-- CreateIndex
CREATE INDEX "images_camera_id_received_at_idx" ON "public"."images"("camera_id", "received_at");

-- CreateIndex
CREATE INDEX "images_status_idx" ON "public"."images"("status");

-- CreateIndex
CREATE INDEX "video_requests_client_id_created_at_idx" ON "public"."video_requests"("client_id", "created_at");

-- CreateIndex
CREATE INDEX "video_requests_camera_id_period_start_period_end_idx" ON "public"."video_requests"("camera_id", "period_start", "period_end");

-- CreateIndex
CREATE INDEX "video_requests_status_idx" ON "public"."video_requests"("status");

-- CreateIndex
CREATE UNIQUE INDEX "videos_request_id_key" ON "public"."videos"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "videos_storage_key_key" ON "public"."videos"("storage_key");

-- CreateIndex
CREATE INDEX "videos_client_id_created_at_idx" ON "public"."videos"("client_id", "created_at");

-- CreateIndex
CREATE INDEX "videos_camera_id_created_at_idx" ON "public"."videos"("camera_id", "created_at");

-- AddForeignKey
ALTER TABLE "public"."subscriptions" ADD CONSTRAINT "subscriptions_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."subscriptions" ADD CONSTRAINT "subscriptions_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "public"."offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."cameras" ADD CONSTRAINT "cameras_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."images" ADD CONSTRAINT "images_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."images" ADD CONSTRAINT "images_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "public"."cameras"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."video_requests" ADD CONSTRAINT "video_requests_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."video_requests" ADD CONSTRAINT "video_requests_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "public"."cameras"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."videos" ADD CONSTRAINT "videos_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "public"."video_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."videos" ADD CONSTRAINT "videos_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."videos" ADD CONSTRAINT "videos_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "public"."cameras"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

