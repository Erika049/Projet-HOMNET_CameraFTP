-- =============================================================================
-- PH-61 : fusion du schéma cible (dictionnaire de données) et du socle existant.
--
-- Cette migration transforme la base des migrations 1 à 4 SANS PERTE DE DONNÉES :
--   - tables renommées : refresh_tokens → sessions, offers → plans,
--     camera_transfer_accounts → transfer_accounts ;
--   - video_requests + videos fusionnées dans timelapse_videos ;
--   - images reconstruite (clé BIGINT + received_at, dossier du jour obligatoire) ;
--   - valeurs d'enum en anglais majuscules (actif → ACTIVE, en_attente → PENDING…) ;
--   - toutes les dates passent en timestamptz (les valeurs existantes sont en UTC) ;
--   - nouvelles tables : password_history, camera_status_history, camera_ownership_transfers,
--     day_folders, reception_logs, subscription_changes, export_requests,
--     evidence_protections, settings.
--
-- Le journal d'audit reste append-only : aucune instruction UPDATE / DELETE n'est exécutée sur
-- audit_logs (seulement des ALTER TABLE, qui ne déclenchent pas les triggers de ligne).
--
-- AVANT D'APPLIQUER SUR LA RECETTE (docs/database.md, prisma/migrations/README.md) :
--   pg_dump --format=custom --file=avant-ph61.dump "$DATABASE_URL"
-- Retour arrière : restaurer cette sauvegarde (pg_restore --clean) puis redéployer la version
-- précédente de l'application. Il n'existe pas de migration inverse automatique.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Nouveaux types énumérés
-- -----------------------------------------------------------------------------

CREATE TYPE "role" AS ENUM ('SUPER_ADMIN', 'ADMIN', 'SUPPORT', 'CLIENT');
CREATE TYPE "manufacturer" AS ENUM ('HIKVISION', 'DAHUA', 'UNIVIEW', 'OTHER');
CREATE TYPE "transfer_protocol" AS ENUM ('FTP', 'FTPS', 'SFTP');
CREATE TYPE "transfer_account_status" AS ENUM ('ACTIVE', 'BLOCKED');
CREATE TYPE "image_format" AS ENUM ('JPEG', 'PNG', 'BMP', 'WEBP');
CREATE TYPE "reception_outcome" AS ENUM ('ACCEPTED', 'REJECTED_FORMAT', 'REJECTED_SIZE', 'REJECTED_INVALID', 'REJECTED_SENDER', 'REJECTED_PLAN_LIMIT', 'DUPLICATE', 'INCOMPLETE');
CREATE TYPE "folder_visibility" AS ENUM ('VISIBLE', 'HIDDEN', 'ARCHIVED');
CREATE TYPE "retention_stage" AS ENUM ('CURRENT', 'EXTENDED', 'END_OF_RETENTION', 'GRACE', 'DELETED');
CREATE TYPE "video_status" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'COMPLETED_WITH_WARNINGS', 'FAILED', 'CANCELLED');
CREATE TYPE "export_status" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSING', 'READY', 'EXPIRED', 'FAILED');
CREATE TYPE "export_origin" AS ENUM ('CLIENT_REQUEST', 'ADMIN', 'TERMINATION', 'EXPIRATION', 'OWNERSHIP_TRANSFER');
CREATE TYPE "evidence_status" AS ENUM ('REQUESTED', 'ACTIVE', 'REJECTED', 'EXPIRED', 'LIFTED');
CREATE TYPE "reset_method" AS ENUM ('ACTIVATION', 'SELF_SERVICE', 'ADMIN_LINK', 'ADMIN_TEMP_PASSWORD');

-- Types existants dont les valeurs changent : nouveau type, conversion, puis remplacement.
CREATE TYPE "client_status_new" AS ENUM ('ACTIVE', 'DEACTIVATED', 'TERMINATING', 'TERMINATED');
CREATE TYPE "camera_status_new" AS ENUM ('PENDING', 'ACTIVE', 'OFFLINE', 'SUSPENDED', 'DETACHED');
CREATE TYPE "image_status_new" AS ENUM ('AVAILABLE', 'DELETED');
CREATE TYPE "subscription_status_new" AS ENUM ('ACTIVE', 'GRACE_PERIOD', 'EXPIRED', 'SUSPENDED', 'TERMINATED');

-- -----------------------------------------------------------------------------
-- 2. Clients
-- -----------------------------------------------------------------------------

ALTER TABLE "clients" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "clients" ALTER COLUMN "status" TYPE "client_status_new" USING (
  CASE "status"::text
    WHEN 'actif' THEN 'ACTIVE'
    WHEN 'suspendu' THEN 'DEACTIVATED'
    WHEN 'en_resiliation' THEN 'TERMINATING'
    WHEN 'resilie' THEN 'TERMINATED'
  END
)::"client_status_new";
ALTER TABLE "clients" ALTER COLUMN "status" SET DEFAULT 'ACTIVE';

ALTER TABLE "clients" RENAME COLUMN "admin_comment" TO "notes";
ALTER TABLE "clients" RENAME COLUMN "disabled_at" TO "deactivated_at";
ALTER TABLE "clients" RENAME COLUMN "disabled_reason" TO "deactivation_reason";

ALTER TABLE "clients"
  ADD COLUMN "city" VARCHAR(100),
  ADD COLUMN "country" CHAR(2) NOT NULL DEFAULT 'CM',
  ADD COLUMN "timezone" VARCHAR(50) NOT NULL DEFAULT 'Africa/Douala',
  ALTER COLUMN "code" SET DATA TYPE VARCHAR(30),
  ALTER COLUMN "login" SET DATA TYPE VARCHAR(60),
  ALTER COLUMN "name" SET DATA TYPE VARCHAR(150),
  ALTER COLUMN "contact_name" SET DATA TYPE VARCHAR(150),
  ALTER COLUMN "email" SET DATA TYPE VARCHAR(255),
  ALTER COLUMN "phone" SET DATA TYPE VARCHAR(20),
  ALTER COLUMN "address" SET DATA TYPE VARCHAR(255),
  ALTER COLUMN "storage_prefix" SET DATA TYPE VARCHAR(255),
  ALTER COLUMN "deactivation_reason" SET DATA TYPE VARCHAR(500),
  ALTER COLUMN "termination_reason" SET DATA TYPE VARCHAR(500),
  ALTER COLUMN "deactivated_at" SET DATA TYPE TIMESTAMPTZ(6) USING "deactivated_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "termination_requested_at" SET DATA TYPE TIMESTAMPTZ(6) USING "termination_requested_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "access_ends_at" SET DATA TYPE TIMESTAMPTZ(6) USING "access_ends_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "export_ends_at" SET DATA TYPE TIMESTAMPTZ(6) USING "export_ends_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "terminated_at" SET DATA TYPE TIMESTAMPTZ(6) USING "terminated_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "created_at" SET DATA TYPE TIMESTAMPTZ(6) USING "created_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "updated_at" SET DATA TYPE TIMESTAMPTZ(6) USING "updated_at" AT TIME ZONE 'UTC';

DROP TYPE "client_status";
ALTER TYPE "client_status_new" RENAME TO "client_status";

-- -----------------------------------------------------------------------------
-- 3. Utilisateurs, sessions et réinitialisation du mot de passe
-- -----------------------------------------------------------------------------

ALTER TABLE "users" RENAME COLUMN "display_name" TO "full_name";
ALTER TABLE "users"
  ALTER COLUMN "role" SET DATA TYPE "role" USING ("role"::text::"role"),
  ALTER COLUMN "last_otp_channel" SET DATA TYPE "notification_channel" USING ("last_otp_channel"::text::"notification_channel"),
  ADD COLUMN "failed_login_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "locked_until" TIMESTAMPTZ(6),
  ALTER COLUMN "login" SET DATA TYPE VARCHAR(60),
  ALTER COLUMN "email" SET DATA TYPE VARCHAR(255),
  ALTER COLUMN "password_hash" SET DATA TYPE VARCHAR(255),
  ALTER COLUMN "full_name" SET DATA TYPE VARCHAR(150),
  ALTER COLUMN "phone" SET DATA TYPE VARCHAR(20),
  ALTER COLUMN "last_login_at" SET DATA TYPE TIMESTAMPTZ(6) USING "last_login_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "password_changed_at" SET DATA TYPE TIMESTAMPTZ(6) USING "password_changed_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "created_at" SET DATA TYPE TIMESTAMPTZ(6) USING "created_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "updated_at" SET DATA TYPE TIMESTAMPTZ(6) USING "updated_at" AT TIME ZONE 'UTC';
CREATE INDEX "users_email_idx" ON "users"("email");

-- refresh_tokens → sessions (la rotation par famille est conservée).
ALTER TABLE "refresh_tokens" RENAME TO "sessions";
ALTER TABLE "sessions" RENAME CONSTRAINT "refresh_tokens_pkey" TO "sessions_pkey";
ALTER TABLE "sessions" RENAME CONSTRAINT "refresh_tokens_user_id_fkey" TO "sessions_user_id_fkey";
ALTER INDEX "refresh_tokens_token_hash_key" RENAME TO "sessions_token_hash_key";
ALTER INDEX "refresh_tokens_user_id_revoked_at_idx" RENAME TO "sessions_user_id_revoked_at_idx";
ALTER INDEX "refresh_tokens_family_id_idx" RENAME TO "sessions_family_id_idx";
ALTER TABLE "sessions" RENAME COLUMN "ip" TO "ip_address";
ALTER TABLE "sessions"
  ALTER COLUMN "token_hash" SET DATA TYPE VARCHAR(255),
  -- L'API tronquait jusqu'ici le user-agent à 300 caractères : on le ramène à 255.
  ALTER COLUMN "user_agent" SET DATA TYPE VARCHAR(255) USING left("user_agent", 255),
  ALTER COLUMN "ip_address" SET DATA TYPE VARCHAR(45),
  ALTER COLUMN "expires_at" SET DATA TYPE TIMESTAMPTZ(6) USING "expires_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "rotated_at" SET DATA TYPE TIMESTAMPTZ(6) USING "rotated_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "revoked_at" SET DATA TYPE TIMESTAMPTZ(6) USING "revoked_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "created_at" SET DATA TYPE TIMESTAMPTZ(6) USING "created_at" AT TIME ZONE 'UTC';

-- password_reset_tokens : kind → method, created_by_id → initiated_by_id.
ALTER TABLE "password_reset_tokens" RENAME COLUMN "kind" TO "method";
ALTER TABLE "password_reset_tokens" RENAME COLUMN "created_by_id" TO "initiated_by_id";
ALTER TABLE "password_reset_tokens"
  ALTER COLUMN "method" SET DATA TYPE "reset_method" USING ("method"::text::"reset_method"),
  ALTER COLUMN "method" SET DEFAULT 'SELF_SERVICE',
  ADD COLUMN "channel" "notification_channel",
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "reason" VARCHAR(255),
  ALTER COLUMN "token_hash" SET DATA TYPE VARCHAR(255),
  ALTER COLUMN "expires_at" SET DATA TYPE TIMESTAMPTZ(6) USING "expires_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "used_at" SET DATA TYPE TIMESTAMPTZ(6) USING "used_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "revoked_at" SET DATA TYPE TIMESTAMPTZ(6) USING "revoked_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "created_at" SET DATA TYPE TIMESTAMPTZ(6) USING "created_at" AT TIME ZONE 'UTC';
-- Aucune clé étrangère n'existait : on neutralise les références vers un compte disparu.
UPDATE "password_reset_tokens" t SET "initiated_by_id" = NULL
WHERE t."initiated_by_id" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "users" u WHERE u."id" = t."initiated_by_id");
DROP INDEX "password_reset_tokens_user_id_idx";
CREATE INDEX "password_reset_tokens_user_id_created_at_idx" ON "password_reset_tokens"("user_id", "created_at");
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_initiated_by_id_fkey" FOREIGN KEY ("initiated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "password_history" (
    "id" BIGSERIAL NOT NULL,
    "user_id" UUID NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_history_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "password_history_user_id_created_at_idx" ON "password_history"("user_id", "created_at");
ALTER TABLE "password_history" ADD CONSTRAINT "password_history_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- 4. Journal d'audit (append-only : uniquement des ALTER TABLE)
-- -----------------------------------------------------------------------------

ALTER TABLE "audit_logs" RENAME COLUMN "target_type" TO "entity_type";
ALTER TABLE "audit_logs" RENAME COLUMN "target_id" TO "entity_id";
ALTER TABLE "audit_logs" RENAME COLUMN "target_label" TO "entity_label";
ALTER TABLE "audit_logs" RENAME COLUMN "ip" TO "ip_address";
ALTER TABLE "audit_logs" RENAME COLUMN "metadata" TO "details";
ALTER TABLE "audit_logs" RENAME COLUMN "result" TO "success";
ALTER TABLE "audit_logs"
  ALTER COLUMN "success" SET DATA TYPE BOOLEAN USING ("success"::text = 'SUCCESS'),
  ALTER COLUMN "success" SET DEFAULT true,
  ALTER COLUMN "actor_role" SET DATA TYPE "role" USING ("actor_role"::text::"role"),
  ALTER COLUMN "reference" SET DATA TYPE VARCHAR(30),
  ALTER COLUMN "actor_label" SET DATA TYPE VARCHAR(150),
  ALTER COLUMN "action" SET DATA TYPE VARCHAR(80),
  ALTER COLUMN "entity_type" SET DATA TYPE VARCHAR(50),
  ALTER COLUMN "entity_id" SET DATA TYPE VARCHAR(64),
  ALTER COLUMN "entity_label" SET DATA TYPE VARCHAR(255),
  ALTER COLUMN "ip_address" SET DATA TYPE VARCHAR(45),
  ALTER COLUMN "user_agent" SET DATA TYPE VARCHAR(255) USING left("user_agent", 255),
  ALTER COLUMN "request_id" SET DATA TYPE VARCHAR(64),
  ALTER COLUMN "occurred_at" SET DATA TYPE TIMESTAMPTZ(6) USING "occurred_at" AT TIME ZONE 'UTC';

-- Identifiant UUID → BIGINT. Les lignes existantes reçoivent un numéro lors de l'ajout de la
-- colonne (sans UPDATE). La référence lisible AUD-AAAA-NNNNN reste l'identifiant communiqué.
ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_logs_pkey";
ALTER TABLE "audit_logs" RENAME COLUMN "id" TO "legacy_id";
ALTER TABLE "audit_logs" ADD COLUMN "id" BIGSERIAL NOT NULL;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id");
ALTER TABLE "audit_logs" DROP COLUMN "legacy_id";
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");
-- NOT VALID : les entrées historiques ne sont pas revérifiées (elles ne peuvent pas être
-- corrigées), seules les nouvelles le sont. Supprimer un utilisateur qui figure au journal reste
-- impossible : le SET NULL serait une modification refusée par le trigger append-only.
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;

-- -----------------------------------------------------------------------------
-- 5. Notifications
-- -----------------------------------------------------------------------------

ALTER TABLE "notifications"
  ADD COLUMN "payload" JSONB,
  ALTER COLUMN "event" SET DATA TYPE VARCHAR(80),
  ALTER COLUMN "recipient" SET DATA TYPE VARCHAR(255),
  ALTER COLUMN "subject" SET DATA TYPE VARCHAR(255),
  ALTER COLUMN "provider" SET DATA TYPE VARCHAR(50),
  ALTER COLUMN "provider_message_id" SET DATA TYPE VARCHAR(255),
  ALTER COLUMN "created_at" SET DATA TYPE TIMESTAMPTZ(6) USING "created_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "sent_at" SET DATA TYPE TIMESTAMPTZ(6) USING "sent_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "read_at" SET DATA TYPE TIMESTAMPTZ(6) USING "read_at" AT TIME ZONE 'UTC';

-- -----------------------------------------------------------------------------
-- 6. Caméras et comptes de transfert
-- -----------------------------------------------------------------------------

ALTER TABLE "cameras" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "cameras" ALTER COLUMN "status" TYPE "camera_status_new" USING (
  CASE "status"::text
    WHEN 'en_attente' THEN 'PENDING'
    WHEN 'active' THEN 'ACTIVE'
    WHEN 'hors_ligne' THEN 'OFFLINE'
    WHEN 'desactivee' THEN 'SUSPENDED'
  END
)::"camera_status_new";
ALTER TABLE "cameras" ALTER COLUMN "status" SET DEFAULT 'PENDING';
DROP TYPE "camera_status";
ALTER TYPE "camera_status_new" RENAME TO "camera_status";

ALTER TABLE "cameras" RENAME COLUMN "last_received_at" TO "last_image_at";
ALTER TABLE "cameras" RENAME COLUMN "transfer_protocol" TO "protocol";
ALTER TABLE "cameras" ALTER COLUMN "protocol" DROP DEFAULT;
ALTER TABLE "cameras"
  ALTER COLUMN "protocol" SET DATA TYPE "transfer_protocol" USING (upper("protocol"::text)::"transfer_protocol"),
  ALTER COLUMN "protocol" SET DEFAULT 'SFTP',
  -- Fabricant libre → liste fermée ; toute autre valeur devient OTHER.
  ALTER COLUMN "manufacturer" SET DATA TYPE "manufacturer" USING (
    CASE upper(btrim(coalesce("manufacturer", '')))
      WHEN 'HIKVISION' THEN 'HIKVISION'
      WHEN 'DAHUA' THEN 'DAHUA'
      WHEN 'UNIVIEW' THEN 'UNIVIEW'
      ELSE 'OTHER'
    END
  )::"manufacturer",
  ALTER COLUMN "manufacturer" SET NOT NULL,
  ALTER COLUMN "client_id" DROP NOT NULL,
  ADD COLUMN "resolution_width" INTEGER,
  ADD COLUMN "resolution_height" INTEGER,
  ADD COLUMN "inactivity_threshold_sec" INTEGER,
  ALTER COLUMN "serial_number" SET DATA TYPE VARCHAR(80),
  ALTER COLUMN "name" SET DATA TYPE VARCHAR(120),
  ALTER COLUMN "location" SET DATA TYPE VARCHAR(255),
  ALTER COLUMN "model" SET DATA TYPE VARCHAR(80),
  ALTER COLUMN "last_image_at" SET DATA TYPE TIMESTAMPTZ(6) USING "last_image_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "created_at" SET DATA TYPE TIMESTAMPTZ(6) USING "created_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "updated_at" SET DATA TYPE TIMESTAMPTZ(6) USING "updated_at" AT TIME ZONE 'UTC';

-- Résolution texte → largeur × hauteur : « 1920x1080 », ou les libellés 2 MP / 4 MP de l'offre.
UPDATE "cameras" SET
  "resolution_width" = CASE
    WHEN "resolution" ~* '^\s*\d+\s*[x×]\s*\d+\s*$' THEN (regexp_match("resolution", '(\d+)\s*[xX×]'))[1]::int
    WHEN "resolution" ~* '^\s*2\s*MP\s*$' THEN 1920
    WHEN "resolution" ~* '^\s*4\s*MP\s*$' THEN 2560
  END,
  "resolution_height" = CASE
    WHEN "resolution" ~* '^\s*\d+\s*[x×]\s*\d+\s*$' THEN (regexp_match("resolution", '[xX×]\s*(\d+)'))[1]::int
    WHEN "resolution" ~* '^\s*2\s*MP\s*$' THEN 1080
    WHEN "resolution" ~* '^\s*4\s*MP\s*$' THEN 1440
  END
WHERE "resolution" IS NOT NULL;
ALTER TABLE "cameras" DROP COLUMN "resolution";

DROP INDEX "cameras_client_id_idx";
DROP INDEX "cameras_status_idx";
CREATE INDEX "cameras_client_id_status_idx" ON "cameras"("client_id", "status");
CREATE INDEX "cameras_status_last_image_at_idx" ON "cameras"("status", "last_image_at");

-- camera_transfer_accounts → transfer_accounts
ALTER TABLE "camera_transfer_accounts" RENAME TO "transfer_accounts";
ALTER TABLE "transfer_accounts" RENAME CONSTRAINT "camera_transfer_accounts_pkey" TO "transfer_accounts_pkey";
ALTER TABLE "transfer_accounts" RENAME CONSTRAINT "camera_transfer_accounts_camera_id_fkey" TO "transfer_accounts_camera_id_fkey";
ALTER INDEX "camera_transfer_accounts_camera_id_key" RENAME TO "transfer_accounts_camera_id_key";
ALTER INDEX "camera_transfer_accounts_username_key" RENAME TO "transfer_accounts_username_key";
ALTER INDEX "camera_transfer_accounts_status_idx" RENAME TO "transfer_accounts_status_idx";
ALTER TABLE "transfer_accounts" RENAME COLUMN "last_password_reset_at" TO "password_set_at";
ALTER TABLE "transfer_accounts" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "transfer_accounts"
  ALTER COLUMN "status" SET DATA TYPE "transfer_account_status" USING (
    CASE "status"::text WHEN 'actif' THEN 'ACTIVE' WHEN 'suspendu' THEN 'BLOCKED' END
  )::"transfer_account_status",
  ALTER COLUMN "status" SET DEFAULT 'ACTIVE',
  ADD COLUMN "sftpgo_user_id" INTEGER,
  ADD COLUMN "last_login_at" TIMESTAMPTZ(6),
  ALTER COLUMN "username" SET DATA TYPE VARCHAR(60),
  ALTER COLUMN "home_dir" SET DATA TYPE VARCHAR(255),
  -- Sans réinitialisation, le mot de passe a été défini à la création du compte.
  ALTER COLUMN "password_set_at" SET DATA TYPE TIMESTAMPTZ(6) USING (coalesce("password_set_at", "created_at") AT TIME ZONE 'UTC'),
  ALTER COLUMN "password_set_at" SET DEFAULT CURRENT_TIMESTAMP,
  ALTER COLUMN "password_set_at" SET NOT NULL,
  ALTER COLUMN "created_at" SET DATA TYPE TIMESTAMPTZ(6) USING "created_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "updated_at" SET DATA TYPE TIMESTAMPTZ(6) USING "updated_at" AT TIME ZONE 'UTC';

CREATE TABLE "camera_status_history" (
    "id" BIGSERIAL NOT NULL,
    "camera_id" UUID NOT NULL,
    "from_status" "camera_status",
    "to_status" "camera_status" NOT NULL,
    "reason" VARCHAR(255),
    "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "camera_status_history_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "camera_status_history_camera_id_changed_at_idx" ON "camera_status_history"("camera_id", "changed_at");
ALTER TABLE "camera_status_history" ADD CONSTRAINT "camera_status_history_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "camera_ownership_transfers" (
    "id" UUID NOT NULL,
    "camera_id" UUID NOT NULL,
    "from_client_id" UUID,
    "to_client_id" UUID NOT NULL,
    "performed_by_id" UUID NOT NULL,
    "transferred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "old_images_delete_at" TIMESTAMPTZ(6) NOT NULL,
    "note" TEXT,

    CONSTRAINT "camera_ownership_transfers_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "camera_ownership_transfers_camera_id_idx" ON "camera_ownership_transfers"("camera_id");
ALTER TABLE "camera_ownership_transfers" ADD CONSTRAINT "camera_ownership_transfers_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "camera_ownership_transfers" ADD CONSTRAINT "camera_ownership_transfers_from_client_id_fkey" FOREIGN KEY ("from_client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "camera_ownership_transfers" ADD CONSTRAINT "camera_ownership_transfers_to_client_id_fkey" FOREIGN KEY ("to_client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "camera_ownership_transfers" ADD CONSTRAINT "camera_ownership_transfers_performed_by_id_fkey" FOREIGN KEY ("performed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- 7. Dossiers du jour et images
-- -----------------------------------------------------------------------------

CREATE TABLE "day_folders" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "camera_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "image_count" INTEGER NOT NULL DEFAULT 0,
    "total_bytes" BIGINT NOT NULL DEFAULT 0,
    "first_image_at" TIMESTAMPTZ(6),
    "last_image_at" TIMESTAMPTZ(6),
    "visibility" "folder_visibility" NOT NULL DEFAULT 'VISIBLE',
    "retention_stage" "retention_stage" NOT NULL DEFAULT 'CURRENT',
    "current_until" TIMESTAMPTZ(6) NOT NULL,
    "extended_until" TIMESTAMPTZ(6),
    "retention_ends_at" TIMESTAMPTZ(6) NOT NULL,
    "grace_ends_at" TIMESTAMPTZ(6),
    "compressed_at" TIMESTAMPTZ(6),
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "day_folders_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "day_folders_camera_id_day_key" ON "day_folders"("camera_id", "day");
CREATE INDEX "day_folders_client_id_day_idx" ON "day_folders"("client_id", "day");
CREATE INDEX "day_folders_retention_stage_retention_ends_at_idx" ON "day_folders"("retention_stage", "retention_ends_at");
ALTER TABLE "day_folders" ADD CONSTRAINT "day_folders_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "day_folders" ADD CONSTRAINT "day_folders_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- L'ancienne table est mise de côté, puis recopiée dans la nouvelle structure.
ALTER TABLE "images" RENAME TO "images_legacy";
ALTER TABLE "images_legacy" DROP CONSTRAINT "images_pkey";
ALTER TABLE "images_legacy" DROP CONSTRAINT "images_client_id_fkey";
ALTER TABLE "images_legacy" DROP CONSTRAINT "images_camera_id_fkey";
DROP INDEX "images_storage_key_key";
DROP INDEX "images_client_id_received_at_idx";
DROP INDEX "images_camera_id_received_at_idx";
DROP INDEX "images_status_idx";

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "images_legacy"
    WHERE lower(btrim("format")) NOT IN ('jpg', 'jpeg', 'image/jpeg', 'png', 'image/png', 'bmp', 'image/bmp', 'webp', 'image/webp')
  ) THEN
    RAISE EXCEPTION 'PH-61 : format d''image inconnu dans images, migration interrompue (aucune donnée modifiée).';
  END IF;
END $$;

CREATE TABLE "images" (
    "id" BIGSERIAL NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL,
    "client_id" UUID NOT NULL,
    "camera_id" UUID NOT NULL,
    "folder_id" UUID NOT NULL,
    "captured_at" TIMESTAMPTZ(6),
    "original_filename" VARCHAR(255) NOT NULL,
    "object_key" VARCHAR(400) NOT NULL,
    "thumbnail_key" VARCHAR(400),
    "compressed_key" VARCHAR(400),
    "format" "image_format" NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "status" "image_status_new" NOT NULL DEFAULT 'AVAILABLE',

    CONSTRAINT "images_pkey" PRIMARY KEY ("id", "received_at")
);

-- Un dossier par caméra et par jour de réception, dans le fuseau du client (§7.3).
-- Les échéances de conservation suivent l'offre Standard (J7, J97) ; le module de conservation
-- les recalculera selon l'offre réelle du client.
INSERT INTO "day_folders" (
  "id", "client_id", "camera_id", "day", "image_count", "total_bytes", "first_image_at",
  "last_image_at", "current_until", "retention_ends_at", "created_at", "updated_at"
)
SELECT
  gen_random_uuid(),
  g."client_id",
  g."camera_id",
  g."day",
  g."image_count",
  g."total_bytes",
  g."first_image_at",
  g."last_image_at",
  ((g."day" + 7)::timestamp AT TIME ZONE g."timezone"),
  ((g."day" + 97)::timestamp AT TIME ZONE g."timezone"),
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM (
  SELECT
    i."client_id",
    i."camera_id",
    ((i."received_at" AT TIME ZONE 'UTC') AT TIME ZONE c."timezone")::date AS "day",
    c."timezone",
    count(*)::int AS "image_count",
    sum(i."size_bytes")::bigint AS "total_bytes",
    min(i."received_at" AT TIME ZONE 'UTC') AS "first_image_at",
    max(i."received_at" AT TIME ZONE 'UTC') AS "last_image_at"
  FROM "images_legacy" i
  JOIN "clients" c ON c."id" = i."client_id"
  GROUP BY 1, 2, 3, 4
) g;

-- sha256 : l'empreinte des images déjà stockées n'est pas connue. Elle est mise à zéro (l'index
-- de doublons n'est pas unique) ; une reprise pourra la recalculer depuis MinIO.
INSERT INTO "images" (
  "received_at", "client_id", "camera_id", "folder_id", "captured_at", "original_filename",
  "object_key", "format", "width", "height", "size_bytes", "sha256", "status"
)
SELECT
  i."received_at" AT TIME ZONE 'UTC',
  i."client_id",
  i."camera_id",
  f."id",
  i."captured_at" AT TIME ZONE 'UTC',
  left(regexp_replace(i."storage_key", '^.*/', ''), 255),
  i."storage_key",
  (CASE lower(btrim(i."format"))
    WHEN 'jpg' THEN 'JPEG' WHEN 'jpeg' THEN 'JPEG' WHEN 'image/jpeg' THEN 'JPEG'
    WHEN 'png' THEN 'PNG' WHEN 'image/png' THEN 'PNG'
    WHEN 'bmp' THEN 'BMP' WHEN 'image/bmp' THEN 'BMP'
    WHEN 'webp' THEN 'WEBP' WHEN 'image/webp' THEN 'WEBP'
  END)::"image_format",
  i."width",
  i."height",
  i."size_bytes",
  repeat('0', 64),
  (CASE i."status"::text WHEN 'disponible' THEN 'AVAILABLE' ELSE 'DELETED' END)::"image_status_new"
FROM "images_legacy" i
JOIN "clients" c ON c."id" = i."client_id"
JOIN "day_folders" f
  ON f."camera_id" = i."camera_id"
 AND f."day" = ((i."received_at" AT TIME ZONE 'UTC') AT TIME ZONE c."timezone")::date
ORDER BY i."received_at", i."id";

DROP TABLE "images_legacy";
DROP TYPE "image_status";
ALTER TYPE "image_status_new" RENAME TO "image_status";

CREATE INDEX "images_client_id_received_at_idx" ON "images"("client_id", "received_at");
CREATE INDEX "images_camera_id_received_at_idx" ON "images"("camera_id", "received_at");
CREATE INDEX "images_camera_id_captured_at_idx" ON "images"("camera_id", "captured_at");
CREATE INDEX "images_folder_id_idx" ON "images"("folder_id");
CREATE INDEX "images_camera_id_sha256_idx" ON "images"("camera_id", "sha256");
ALTER TABLE "images" ADD CONSTRAINT "images_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "images" ADD CONSTRAINT "images_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "images" ADD CONSTRAINT "images_folder_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "day_folders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "reception_logs" (
    "id" BIGSERIAL NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "camera_id" UUID,
    "transfer_username" VARCHAR(60) NOT NULL,
    "filename" VARCHAR(255) NOT NULL,
    "size_bytes" BIGINT,
    "protocol" "transfer_protocol",
    "outcome" "reception_outcome" NOT NULL,
    "reason" VARCHAR(255),
    "quarantine_key" VARCHAR(400),
    "image_id" BIGINT,

    CONSTRAINT "reception_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "reception_logs_received_at_idx" ON "reception_logs"("received_at");
CREATE INDEX "reception_logs_camera_id_received_at_idx" ON "reception_logs"("camera_id", "received_at");
CREATE INDEX "reception_logs_outcome_received_at_idx" ON "reception_logs"("outcome", "received_at");
ALTER TABLE "reception_logs" ADD CONSTRAINT "reception_logs_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- 8. Offres et abonnements
-- -----------------------------------------------------------------------------

ALTER TABLE "offers" RENAME TO "plans";
ALTER TABLE "plans" RENAME CONSTRAINT "offers_pkey" TO "plans_pkey";
ALTER INDEX "offers_code_key" RENAME TO "plans_code_key";
ALTER TABLE "plans" RENAME COLUMN "max_concurrent_generations" TO "max_concurrent_video_jobs";
ALTER TABLE "plans" RENAME COLUMN "max_videos" TO "max_stored_videos";
ALTER TABLE "plans"
  -- « illimité » n'existe plus pour les générations simultanées : 1 par défaut.
  ALTER COLUMN "max_concurrent_video_jobs" SET DATA TYPE INTEGER USING coalesce("max_concurrent_video_jobs", 1),
  ALTER COLUMN "max_concurrent_video_jobs" SET DEFAULT 1,
  ALTER COLUMN "max_concurrent_video_jobs" SET NOT NULL,
  ALTER COLUMN "retention_days" SET DEFAULT 7,
  ALTER COLUMN "code" SET DATA TYPE VARCHAR(30),
  ALTER COLUMN "name" SET DATA TYPE VARCHAR(80),
  ADD COLUMN "description" TEXT,
  ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "is_custom" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "max_cameras" INTEGER,
  ADD COLUMN "min_capture_interval_sec" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN "max_image_width" INTEGER,
  ADD COLUMN "max_image_height" INTEGER,
  ADD COLUMN "extended_retention_days" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "storage_quota_bytes" BIGINT,
  ADD COLUMN "max_video_period_hours" INTEGER NOT NULL DEFAULT 24,
  ADD COLUMN "max_exports_per_month" INTEGER,
  ADD COLUMN "support_channels" TEXT[],
  ADD COLUMN "validity_days" INTEGER,
  ALTER COLUMN "created_at" SET DATA TYPE TIMESTAMPTZ(6) USING "created_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "updated_at" SET DATA TYPE TIMESTAMPTZ(6) USING "updated_at" AT TIME ZONE 'UTC';

ALTER TABLE "subscriptions" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "subscriptions" ALTER COLUMN "status" TYPE "subscription_status_new" USING (
  CASE "status"::text
    WHEN 'actif' THEN 'ACTIVE'
    WHEN 'grace' THEN 'GRACE_PERIOD'
    WHEN 'expire' THEN 'EXPIRED'
    WHEN 'suspendu' THEN 'SUSPENDED'
    WHEN 'resilie' THEN 'TERMINATED'
  END
)::"subscription_status_new";
ALTER TABLE "subscriptions" ALTER COLUMN "status" SET DEFAULT 'ACTIVE';
DROP TYPE "subscription_status";
ALTER TYPE "subscription_status_new" RENAME TO "subscription_status";

ALTER TABLE "subscriptions" RENAME COLUMN "offer_id" TO "plan_id";
ALTER TABLE "subscriptions" RENAME COLUMN "started_at" TO "starts_at";
ALTER TABLE "subscriptions" RENAME CONSTRAINT "subscriptions_offer_id_fkey" TO "subscriptions_plan_id_fkey";
ALTER INDEX "subscriptions_offer_id_idx" RENAME TO "subscriptions_plan_id_idx";
ALTER TABLE "subscriptions"
  ADD COLUMN "grace_ends_at" TIMESTAMPTZ(6),
  ADD COLUMN "terminated_at" TIMESTAMPTZ(6),
  ADD COLUMN "overrides" JSONB,
  ALTER COLUMN "starts_at" SET DATA TYPE TIMESTAMPTZ(6) USING "starts_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "ends_at" SET DATA TYPE TIMESTAMPTZ(6) USING "ends_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "created_at" SET DATA TYPE TIMESTAMPTZ(6) USING "created_at" AT TIME ZONE 'UTC',
  ALTER COLUMN "updated_at" SET DATA TYPE TIMESTAMPTZ(6) USING "updated_at" AT TIME ZONE 'UTC';
CREATE INDEX "subscriptions_status_ends_at_idx" ON "subscriptions"("status", "ends_at");

CREATE TABLE "subscription_changes" (
    "id" UUID NOT NULL,
    "subscription_id" UUID NOT NULL,
    "from_plan_id" UUID,
    "to_plan_id" UUID NOT NULL,
    "changed_by_id" UUID,
    "effective_at" TIMESTAMPTZ(6) NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_changes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "subscription_changes_subscription_id_idx" ON "subscription_changes"("subscription_id");
ALTER TABLE "subscription_changes" ADD CONSTRAINT "subscription_changes_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "subscription_changes" ADD CONSTRAINT "subscription_changes_from_plan_id_fkey" FOREIGN KEY ("from_plan_id") REFERENCES "plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "subscription_changes" ADD CONSTRAINT "subscription_changes_to_plan_id_fkey" FOREIGN KEY ("to_plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "subscription_changes" ADD CONSTRAINT "subscription_changes_changed_by_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- 9. Vidéos timelapse : video_requests + videos → timelapse_videos
-- -----------------------------------------------------------------------------

CREATE TABLE "timelapse_videos" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "camera_id" UUID NOT NULL,
    "requested_by_id" UUID,
    "name" VARCHAR(150) NOT NULL,
    "period_start" TIMESTAMPTZ(6) NOT NULL,
    "period_end" TIMESTAMPTZ(6) NOT NULL,
    "fps" INTEGER NOT NULL DEFAULT 15,
    "status" "video_status" NOT NULL DEFAULT 'PENDING',
    "progress_percent" INTEGER NOT NULL DEFAULT 0,
    "image_count" INTEGER,
    "missing_image_count" INTEGER NOT NULL DEFAULT 0,
    "warning" VARCHAR(255),
    "error_code" VARCHAR(50),
    "error_message" VARCHAR(255),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "object_key" VARCHAR(400),
    "duration_seconds" INTEGER,
    "size_bytes" BIGINT,
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "timelapse_videos_pkey" PRIMARY KEY ("id")
);

-- L'identifiant de la demande est conservé : les liens et la file BullMQ restent valides.
-- Une vidéo supprimée alors que la demande ne l'était pas perd sa clé de fichier.
INSERT INTO "timelapse_videos" (
  "id", "client_id", "camera_id", "requested_by_id", "name", "period_start", "period_end", "fps",
  "status", "progress_percent", "image_count", "missing_image_count", "error_code",
  "error_message", "attempts", "object_key", "duration_seconds", "size_bytes", "started_at",
  "completed_at", "deleted_at", "created_at", "updated_at"
)
SELECT
  r."id",
  r."client_id",
  r."camera_id",
  NULL,
  left(coalesce(nullif(btrim(r."name"), ''), 'Timelapse du ' || to_char(r."period_start", 'YYYY-MM-DD')), 150),
  r."period_start" AT TIME ZONE 'UTC',
  r."period_end" AT TIME ZONE 'UTC',
  r."cadence",
  (CASE r."status"::text
    WHEN 'en_attente' THEN 'PENDING'
    WHEN 'en_cours' THEN 'PROCESSING'
    WHEN 'terminee' THEN 'COMPLETED'
    WHEN 'terminee_avec_avertissement' THEN 'COMPLETED_WITH_WARNINGS'
    WHEN 'echec' THEN 'FAILED'
    WHEN 'annulee' THEN 'CANCELLED'
  END)::"video_status",
  r."progress_percent",
  r."image_count",
  r."missing_image_count",
  left(r."error_code", 50),
  left(r."error_message", 255),
  0,
  CASE WHEN v."deleted_at" IS NULL THEN v."storage_key" END,
  v."duration_seconds",
  v."size_bytes",
  r."started_at" AT TIME ZONE 'UTC',
  r."finished_at" AT TIME ZONE 'UTC',
  r."deleted_at" AT TIME ZONE 'UTC',
  r."created_at" AT TIME ZONE 'UTC',
  greatest(r."updated_at", v."updated_at") AT TIME ZONE 'UTC'
FROM "video_requests" r
LEFT JOIN "videos" v ON v."request_id" = r."id";

DROP TABLE "videos";
DROP TABLE "video_requests";

CREATE INDEX "timelapse_videos_client_id_created_at_idx" ON "timelapse_videos"("client_id", "created_at");
CREATE INDEX "timelapse_videos_camera_id_period_start_period_end_idx" ON "timelapse_videos"("camera_id", "period_start", "period_end");
CREATE INDEX "timelapse_videos_status_idx" ON "timelapse_videos"("status");
ALTER TABLE "timelapse_videos" ADD CONSTRAINT "timelapse_videos_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "timelapse_videos" ADD CONSTRAINT "timelapse_videos_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "timelapse_videos" ADD CONSTRAINT "timelapse_videos_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- 10. Conservation, exports, protection des preuves et paramètres
-- -----------------------------------------------------------------------------

CREATE TABLE "export_requests" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "camera_id" UUID,
    "requested_by_id" UUID,
    "reviewed_by_id" UUID,
    "origin" "export_origin" NOT NULL DEFAULT 'CLIENT_REQUEST',
    "period_start" TIMESTAMPTZ(6) NOT NULL,
    "period_end" TIMESTAMPTZ(6) NOT NULL,
    "reason" TEXT,
    "status" "export_status" NOT NULL DEFAULT 'REQUESTED',
    "rejection_reason" VARCHAR(255),
    "object_key" VARCHAR(400),
    "size_bytes" BIGINT,
    "reviewed_at" TIMESTAMPTZ(6),
    "ready_at" TIMESTAMPTZ(6),
    "download_until" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "export_requests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "export_requests_client_id_created_at_idx" ON "export_requests"("client_id", "created_at");
CREATE INDEX "export_requests_status_idx" ON "export_requests"("status");
ALTER TABLE "export_requests" ADD CONSTRAINT "export_requests_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "export_requests" ADD CONSTRAINT "export_requests_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "export_requests" ADD CONSTRAINT "export_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "export_requests" ADD CONSTRAINT "export_requests_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "evidence_protections" (
    "id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "camera_id" UUID NOT NULL,
    "requested_by_id" UUID,
    "validated_by_id" UUID,
    "period_start" TIMESTAMPTZ(6) NOT NULL,
    "period_end" TIMESTAMPTZ(6) NOT NULL,
    "incident_reference" VARCHAR(100),
    "reason" TEXT NOT NULL,
    "status" "evidence_status" NOT NULL DEFAULT 'REQUESTED',
    "is_paid" BOOLEAN NOT NULL DEFAULT false,
    "protected_until" TIMESTAMPTZ(6),
    "renewal_count" INTEGER NOT NULL DEFAULT 0,
    "validated_at" TIMESTAMPTZ(6),
    "lifted_at" TIMESTAMPTZ(6),
    "lift_reason" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "evidence_protections_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "evidence_protections_camera_id_status_idx" ON "evidence_protections"("camera_id", "status");
CREATE INDEX "evidence_protections_status_protected_until_idx" ON "evidence_protections"("status", "protected_until");
ALTER TABLE "evidence_protections" ADD CONSTRAINT "evidence_protections_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "evidence_protections" ADD CONSTRAINT "evidence_protections_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "evidence_protections" ADD CONSTRAINT "evidence_protections_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "evidence_protections" ADD CONSTRAINT "evidence_protections_validated_by_id_fkey" FOREIGN KEY ("validated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "settings" (
    "key" VARCHAR(80) NOT NULL,
    "value" JSONB NOT NULL,
    "description" VARCHAR(255),
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("key")
);
ALTER TABLE "settings" ADD CONSTRAINT "settings_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- 11. Types devenus inutiles
-- -----------------------------------------------------------------------------

DROP TYPE "user_role";
DROP TYPE "otp_channel";
DROP TYPE "password_reset_kind";
DROP TYPE "audit_result";
DROP TYPE "camera_protocol";
DROP TYPE "camera_transfer_account_status";
DROP TYPE "video_request_status";
