# File `retention`

Responsable : Yvan TCHAKAM

## Emplacement

Le moteur de conservation (CON-01) ne tourne pas dans le worker : comme les purges et le cycle
de vie des abonnements, c'est une tâche planifiée de l'API, protégée par un verrou Redis
(`apps/api/src/modules/retention/retention-engine.service.ts`, passage chaque heure). Il n'y a
pas de file BullMQ `retention`.

## Étapes d'un dossier (J0 = date de réception)

| Étape              | Standard  | Premium   | Accès                                   |
| ------------------ | --------- | --------- | --------------------------------------- |
| `CURRENT`          | J0 – J7   | J0 – J7   | Client                                  |
| `EXTENDED`         | —         | J8 – J37  | Client                                  |
| `END_OF_RETENTION` | J8 – J67  | J38 – J67 | HOMNET seul (PC-1)                      |
| `GRACE`            | J68 – J97 | J68 – J97 | HOMNET seul, export possible (PC-7)     |
| `DELETED`          | après J97 | après J97 | Suppression définitive (CON-04, CON-07) |

## Règles

- Les échéances d'accès suivent l'offre actuelle du client (dernier abonnement, comme le
  portail) : une montée en gamme rouvre la conservation étendue, une baisse la referme.
- Le délai de grâce de 30 jours est inclus dans les 97 jours ; à l'entrée en `GRACE`,
  `grace_ends_at` reçoit la fin de conservation et le dossier n'en ressort plus.
- Une suppression définitive n'est jamais déclenchée par un simple changement de visibilité.
- Les données protégées ne sont pas supprimées.
- Les erreurs d'un client n'interrompent pas le traitement des autres.
- Chaque mise à jour est conditionnée à l'étape relue : un passage interrompu ou concurrent
  peut être relancé sans perte ni doublon. Chaque changement d'étape est journalisé
  (`retention.stage_changed`, un enregistrement par client et par transition).

## Compression (CON-03)

`apps/api/src/modules/retention/retention-compression.service.ts`, toutes les 10 minutes
(passage limité à 8 minutes). Décision de l'utilisatrice du 2026-12-31 :

- Dès qu'un dossier sort de l'accès du client (`END_OF_RETENTION` ou `GRACE`), chaque original
  est remplacé par une copie JPEG de même résolution, EXIF conservé, à la qualité réglée dans
  Paramètres → Conservation (`retention.compression_quality`, 60 par défaut, de 30 à 90).
- L'original est gardé tant qu'une protection des preuves demandée ou en vigueur couvre
  l'image, tant qu'un export non terminé porte sur la période (dossier reporté), ou si la copie
  n'est pas plus légère.
- Après remplacement : `object_key` = `compressed_key` = `….compressed.jpg`, `size_bytes` = taille
  de la copie, `format` = JPEG ; `sha256` reste l'empreinte de l'original reçu. Le volume du
  dossier diminue d'autant. `day_folders.compressed_at` est renseigné quand le dossier est soldé.
- Un enregistrement `retention.folder_compressed` par dossier traité dans le journal d'audit.
