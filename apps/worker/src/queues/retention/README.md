# File `retention`

Responsable : Yvan TCHAKAM

## Emplacement

Le moteur de conservation (CON-01) ne tourne pas dans le worker : comme les purges et le cycle
de vie des abonnements, c'est une tâche planifiée de l'API, protégée par un verrou Redis
(`apps/api/src/modules/retention/retention-engine.service.ts`, passage chaque heure). Il n'y a
pas de file BullMQ `retention`.

## Étapes d'un dossier (J0 = date de réception, délai de grâce par défaut de 30 jours)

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

## Suppression définitive (CON-04, CON-07)

`apps/api/src/modules/retention/retention-deletion.service.ts`, exécutée chaque heure juste
après le moteur. Un dossier `GRACE` dont `grace_ends_at` est passé est supprimé (fichiers
MinIO : image, vignette, copie ; puis lignes `images`), après trois contrôles :

- abonnement : si l'offre actuelle conserve le jour au-delà de J97 (Entreprise), il attend ;
- exports en cours sur la période : dossier reporté (réglage « Vérifier les exports et preuves
  avant suppression », activé par défaut) ;
- protections des preuves demandées ou en vigueur : toujours respectées, quel que soit le
  réglage ; les images couvertes restent, le dossier est soldé après la levée.

Le dossier soldé passe à `DELETED` (`deleted_at`, compteurs à zéro) ; chaque suppression est
journalisée (`retention.folder_deleted`).

## Client résilié : suppression en fin de fenêtre d'export (PC-9)

`apps/api/src/modules/retention/termination-purge.service.ts`, exécutée chaque heure après la
suppression des dossiers. L'accès d'un client résilié est fermé 30 jours après la résiliation ;
ses images restent 30 jours de plus pour un export à sa demande (`clients.export_ends_at`),
puis toutes ses images sont supprimées, sans délai supplémentaire. Mêmes contrôles que
ci-dessus (exports en cours selon le réglage, protections toujours respectées). Les dossiers
vidés passent à `DELETED` ; `clients.images_purged_at` marque la purge terminée. Chaque passage
qui supprime est journalisé (`client.images_purged`, résultat `PARTIAL` ou `PURGED`).

## Réglages (Paramètres → Conservation et suppression)

| Clé                                | Défaut             | Effet                                                                                |
| ---------------------------------- | ------------------ | ------------------------------------------------------------------------------------ |
| `retention.grace_period_days`      | 30 (PC-7)          | Durée de l'étape `GRACE`, comptée avant J97 (7, 15 ou 30)                            |
| `retention.auto_archive`           | `end_of_retention` | Visibilité « Archivé » à la sortie de l'accès client, au début de la grâce ou jamais |
| `retention.check_pending_requests` | `true`             | La suppression attend la fin des exports en cours                                    |
| `retention.compression_quality`    | 60                 | Qualité JPEG des copies compressées (30 à 90)                                        |
