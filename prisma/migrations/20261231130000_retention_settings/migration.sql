-- CON-04 / CON-07 : réglages de Paramètres → Conservation et suppression, désormais lus par le
-- moteur de conservation et la suppression contrôlée. Migration de données uniquement.

-- Bases créées sans seed : les trois réglages, aux valeurs de la décision HOMNET.
INSERT INTO "public"."settings" ("key", "value", "description", "updated_at") VALUES
  ('retention.grace_period_days', '30'::jsonb,
   'Délai de grâce avant suppression, inclus dans les 97 jours (jours, PC-7)', CURRENT_TIMESTAMP),
  ('retention.auto_archive', '"end_of_retention"'::jsonb,
   'Archivage automatique des dossiers', CURRENT_TIMESTAMP),
  ('retention.check_pending_requests', 'true'::jsonb,
   'Vérifier les exports et preuves avant suppression', CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- Le seed proposait 7 jours, contraire à PC-7 (30 jours) ; la valeur n'était lue par aucun code
-- jusqu'ici. Seule la valeur d'origine du seed est corrigée, un choix différent est conservé.
UPDATE "public"."settings"
SET "value" = '30'::jsonb,
    "description" = 'Délai de grâce avant suppression, inclus dans les 97 jours (jours, PC-7)',
    "updated_at" = CURRENT_TIMESTAMP
WHERE "key" = 'retention.grace_period_days' AND "value" = '7'::jsonb;
