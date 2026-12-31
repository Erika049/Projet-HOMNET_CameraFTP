-- CON-03 : qualité JPEG des copies compressées (Paramètres → Conservation et suppression).
-- Migration de données uniquement : aucune table modifiée.
INSERT INTO "public"."settings" ("key", "value", "description", "updated_at")
VALUES (
  'retention.compression_quality',
  '60'::jsonb,
  'Qualité JPEG de la copie compressée qui remplace l''original hors accès client (30 à 90)',
  CURRENT_TIMESTAMP
)
ON CONFLICT ("key") DO NOTHING;
