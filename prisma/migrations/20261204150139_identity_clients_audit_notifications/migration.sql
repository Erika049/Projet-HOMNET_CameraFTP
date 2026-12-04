-- CreateEnum
CREATE TYPE "public"."user_role" AS ENUM ('SUPER_ADMIN', 'ADMIN', 'SUPPORT', 'CLIENT');

-- CreateEnum
CREATE TYPE "public"."user_status" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "public"."client_status" AS ENUM ('ACTIVE', 'DISABLED', 'TERMINATING', 'TERMINATED');

-- CreateEnum
CREATE TYPE "public"."otp_channel" AS ENUM ('WHATSAPP', 'SMS');

-- CreateEnum
CREATE TYPE "public"."password_reset_kind" AS ENUM ('ACTIVATION', 'ADMIN_LINK', 'SELF_SERVICE');

-- CreateEnum
CREATE TYPE "public"."audit_category" AS ENUM ('SECURITY', 'DATA', 'CONFIGURATION');

-- CreateEnum
CREATE TYPE "public"."audit_result" AS ENUM ('SUCCESS', 'FAILURE');

-- CreateEnum
CREATE TYPE "public"."notification_channel" AS ENUM ('EMAIL', 'WHATSAPP', 'SMS', 'PORTAL', 'CONSOLE');

-- CreateEnum
CREATE TYPE "public"."notification_status" AS ENUM ('PENDING', 'SENT', 'FAILED', 'READ');

-- CreateTable
CREATE TABLE "public"."clients" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "login" TEXT NOT NULL,
    "company_name" TEXT NOT NULL,
    "contact_name" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "address" TEXT,
    "status" "public"."client_status" NOT NULL DEFAULT 'ACTIVE',
    "storage_prefix" TEXT NOT NULL,
    "admin_comment" TEXT,
    "disabled_at" TIMESTAMP(3),
    "disabled_reason" TEXT,
    "termination_requested_at" TIMESTAMP(3),
    "termination_reason" TEXT,
    "access_ends_at" TIMESTAMP(3),
    "export_ends_at" TIMESTAMP(3),
    "terminated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."users" (
    "id" UUID NOT NULL,
    "login" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "public"."user_role" NOT NULL,
    "status" "public"."user_status" NOT NULL DEFAULT 'ACTIVE',
    "display_name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "client_id" UUID,
    "must_change_password" BOOLEAN NOT NULL DEFAULT false,
    "password_changed_at" TIMESTAMP(3),
    "last_login_at" TIMESTAMP(3),
    "last_otp_channel" "public"."otp_channel",
    "session_version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."refresh_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "remember_me" BOOLEAN NOT NULL DEFAULT false,
    "user_agent" TEXT,
    "ip" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "rotated_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."password_reset_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" "public"."password_reset_kind" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."audit_logs" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_user_id" UUID,
    "actor_role" "public"."user_role",
    "actor_label" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "category" "public"."audit_category" NOT NULL,
    "result" "public"."audit_result" NOT NULL,
    "target_type" TEXT,
    "target_id" TEXT,
    "target_label" TEXT,
    "client_id" UUID,
    "reason" TEXT,
    "ip" TEXT,
    "user_agent" TEXT,
    "request_id" TEXT,
    "metadata" JSONB,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."notifications" (
    "id" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "channel" "public"."notification_channel" NOT NULL,
    "status" "public"."notification_status" NOT NULL DEFAULT 'PENDING',
    "recipient" TEXT,
    "user_id" UUID,
    "client_id" UUID,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "provider" TEXT,
    "provider_message_id" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMP(3),
    "read_at" TIMESTAMP(3),

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "clients_code_key" ON "public"."clients"("code");

-- CreateIndex
CREATE UNIQUE INDEX "clients_login_key" ON "public"."clients"("login");

-- CreateIndex
CREATE UNIQUE INDEX "clients_storage_prefix_key" ON "public"."clients"("storage_prefix");

-- CreateIndex
CREATE INDEX "clients_status_idx" ON "public"."clients"("status");

-- CreateIndex
CREATE INDEX "clients_access_ends_at_idx" ON "public"."clients"("access_ends_at");

-- CreateIndex
CREATE UNIQUE INDEX "users_login_key" ON "public"."users"("login");

-- CreateIndex
CREATE INDEX "users_client_id_idx" ON "public"."users"("client_id");

-- CreateIndex
CREATE INDEX "users_role_status_idx" ON "public"."users"("role", "status");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "public"."refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_revoked_at_idx" ON "public"."refresh_tokens"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "refresh_tokens_family_id_idx" ON "public"."refresh_tokens"("family_id");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_token_hash_key" ON "public"."password_reset_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_tokens_user_id_idx" ON "public"."password_reset_tokens"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "audit_logs_reference_key" ON "public"."audit_logs"("reference");

-- CreateIndex
CREATE INDEX "audit_logs_occurred_at_idx" ON "public"."audit_logs"("occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_client_id_occurred_at_idx" ON "public"."audit_logs"("client_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_occurred_at_idx" ON "public"."audit_logs"("actor_user_id", "occurred_at");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "public"."audit_logs"("action");

-- CreateIndex
CREATE INDEX "notifications_user_id_channel_read_at_idx" ON "public"."notifications"("user_id", "channel", "read_at");

-- CreateIndex
CREATE INDEX "notifications_client_id_created_at_idx" ON "public"."notifications"("client_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_channel_status_idx" ON "public"."notifications"("channel", "status");

-- CreateIndex
CREATE INDEX "notifications_event_idx" ON "public"."notifications"("event");

-- AddForeignKey
ALTER TABLE "public"."users" ADD CONSTRAINT "users_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."notifications" ADD CONSTRAINT "notifications_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Journal d'audit append-only (§15.3, docs/security.md §9) : aucune action applicative ne peut
-- modifier ni supprimer une entrée. Une purge réglementaire passera par une procédure dédiée.
CREATE OR REPLACE FUNCTION audit_logs_block_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only (% refused)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION audit_logs_block_mutation();

CREATE TRIGGER audit_logs_no_truncate
  BEFORE TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_block_mutation();

-- Référence lisible du journal (AUD-<année>-<numéro>).
CREATE SEQUENCE IF NOT EXISTS audit_log_reference_seq START 1;

-- Numérotation des codes clients (CLI-0001, CLI-0002...).
CREATE SEQUENCE IF NOT EXISTS client_code_seq START 1;
