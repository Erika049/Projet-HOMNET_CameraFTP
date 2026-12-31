-- Tri des listes (PH-14) : ordre alphabétique français, insensible à la casse et aux accents
-- au premier niveau, nombres comparés numériquement (« Caméra 2 » avant « Caméra 10 »).
-- Indépendant de la locale du serveur (Alpine/musl trie octet par octet, comme « C »).
CREATE COLLATION IF NOT EXISTS "fr_natural" (provider = icu, locale = 'fr-u-kn-true');

ALTER TABLE "clients"
  ALTER COLUMN "name" TYPE VARCHAR(150) COLLATE "fr_natural",
  ALTER COLUMN "contact_name" TYPE VARCHAR(150) COLLATE "fr_natural",
  ALTER COLUMN "login" TYPE VARCHAR(60) COLLATE "fr_natural",
  ALTER COLUMN "code" TYPE VARCHAR(30) COLLATE "fr_natural";

ALTER TABLE "cameras"
  ALTER COLUMN "name" TYPE VARCHAR(120) COLLATE "fr_natural",
  ALTER COLUMN "model" TYPE VARCHAR(80) COLLATE "fr_natural";

ALTER TABLE "audit_logs"
  ALTER COLUMN "actor_label" TYPE VARCHAR(150) COLLATE "fr_natural",
  ALTER COLUMN "entity_label" TYPE VARCHAR(255) COLLATE "fr_natural";
