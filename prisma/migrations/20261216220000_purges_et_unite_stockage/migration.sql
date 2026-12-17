-- CON-08 (PC-9) : purge des images d'avant transfert, 30 jours après le transfert d'une caméra.
-- La date de purge effective rend le traitement idempotent et visible dans l'historique.
-- Retour arrière : ALTER TABLE "public"."camera_ownership_transfers" DROP COLUMN "old_images_purged_at";
ALTER TABLE "public"."camera_ownership_transfers" ADD COLUMN "old_images_purged_at" TIMESTAMPTZ(6);

CREATE INDEX "camera_ownership_transfers_old_images_delete_at_idx"
  ON "public"."camera_ownership_transfers"("old_images_delete_at");

-- Unité de stockage unique : 1 Go = 1 073 741 824 octets (quota appliqué, seed, affichages).
-- Le formulaire des offres enregistrait 1 Go = 1 000 000 000 octets : un quota saisi « 6 Go »
-- valait 6 000 000 000 octets, affiché « 5,6 Go » et appliqué comme tel. Ces valeurs (saisies au
-- centième de Go près, donc multiples de 10^7) sont reconverties en Go binaires. Un quota binaire
-- n'est multiple de 10^7 qu'à partir de 78 125 Go : aucune valeur binaire n'est touchée.
UPDATE "public"."plans"
SET "storage_quota_bytes" = ROUND("storage_quota_bytes"::numeric * 1073741824 / 1000000000)::bigint
WHERE "storage_quota_bytes" > 0 AND "storage_quota_bytes" % 10000000 = 0;

-- Durée de conservation des fichiers refusés en quarantaine (Paramètres → Réception).
INSERT INTO "public"."settings" ("key", "value", "description", "updated_at")
VALUES (
  'reception.quarantine_retention_days',
  '30'::jsonb,
  'Conservation des fichiers refusés en quarantaine avant suppression (jours)',
  CURRENT_TIMESTAMP
)
ON CONFLICT ("key") DO NOTHING;
