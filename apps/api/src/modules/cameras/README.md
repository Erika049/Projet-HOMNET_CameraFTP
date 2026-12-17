# Module `cameras`

Responsable : Erika DZEMAZO

## Périmètre

- Enregistrement d'une caméra par son numéro de série.
- Association d'une caméra à un client.
- Gestion des informations : nom, emplacement, fabricant, modèle, résolution, protocole,
  fréquence de capture.
- Création et réinitialisation d'un compte de transfert propre à la caméra.
- Suivi des états : active, en attente, hors ligne, suspendue, désassociée.
- Modification et transfert de propriété.
- Calcul du délai d'inactivité selon la fréquence configurée.

## Règles

- Le numéro de série est unique dans la plateforme.
- Le numéro de série n'est jamais utilisé comme mot de passe.
- Chaque caméra possède un compte de transfert distinct, limité à son espace de dépôt.
- La réinitialisation d'un compte n'affecte pas les autres caméras.
- La suspension bloque le transfert sans supprimer l'historique.
- Le changement de propriétaire est une opération dédiée, confirmée et auditée.
- L'ancien historique n'est pas accessible au nouveau propriétaire sans décision explicite.
- Le délai d'inactivité est paramétrable et tient compte de la fréquence de capture.

## Entités principales

`Camera`, `CameraTransferAccount`, `AuditLog`.

## États et détection d'inactivité (CAM-06)

| Passage                | Déclencheur                                                                |
| ---------------------- | -------------------------------------------------------------------------- |
| En attente → active    | Première image acceptée (worker, classement CAM-05).                       |
| Active → hors ligne    | Aucune image depuis le délai de la caméra (vérification chaque minute).    |
| Hors ligne → active    | Une image est de nouveau reçue dans ce délai (vérification chaque minute). |
| Suspendue, désassociée | Décision d'un administrateur ; jamais modifiées par la détection.          |

- Délai d'une caméra = max(N captures manquées × fréquence de capture, délai minimal).
  Paramètres → Réception : `cameras.offline_missed_captures` (3 par défaut, 2 à 100) et
  `cameras.offline_min_minutes` (10 par défaut, 1 à 1 440).
- `CameraActivityScheduler` (API) lance `CameraActivityService.sweep()` chaque minute, sous
  verrou Redis (une seule instance à la fois).
- Chaque passage prévient le client et la console HOMNET (`camera.offline`,
  `camera.back_online`) si « Alerte caméra hors ligne » est activée (Paramètres →
  Notifications), au plus une alerte par caméra et par type toutes les 30 minutes.
- La supervision et le tableau de bord admin lisent l'état « hors ligne » ainsi tenu à jour.

## Historique des interruptions (CAM-08, §11.4)

- Chaque passage hors ligne ↔ active de la détection est inscrit dans `camera_status_history`
  (même transaction que le changement d'état) : début daté de la dernière image reçue, fin
  datée de l'image de reprise. Les changements faits par un administrateur (suspension…)
  y sont déjà inscrits.
- Une interruption = une entrée vers « hors ligne », terminée par l'entrée suivante de la
  même caméra (reprise des images, suspension, désassociation). Une caméra déjà hors ligne
  sans entrée (passée hors ligne avant CAM-08) apparaît depuis sa dernière image.
- `GET /api/v1/admin/supervision/interruptions` (`cameras.read`) : filtres `cameraId`,
  `period` (`24h`, `7d`, `30d`, `90d`), pagination ; affiché dans Supervision →
  « Historique des interruptions ».

## Transfert de propriété (CAM-07, §6.4, PC-9)

- `POST /api/v1/admin/cameras/:id/ownership-transfer` (`cameras.manage`) avec
  `{ toClientId, note?, confirm: true }` ; historique : `GET …/:id/ownership-transfers`.
  Console : Caméras → « … » → « Transférer à un autre client ».
- Uniquement vers un client actif, différent du propriétaire actuel.
- Le mot de passe de transfert est régénéré dans SFTPGo **avant** tout changement en base
  (sessions ouvertes fermées) : si SFTPGo échoue, rien n'est transféré (503). Le nouveau mot
  de passe est affiché une seule fois.
- En une transaction : `camera_ownership_transfers` (suppression des anciennes images
  prévue à transfert + 30 jours), nouveau client, état « en attente » (une caméra suspendue le
  reste), historique des états et journal d'audit (`camera.ownership_transferred`).
- Les images restent rattachées au client qui les a reçues : le nouveau propriétaire ne voit
  jamais les anciennes. L'ancien les consulte encore dans sa galerie (« Caméras transférées »,
  `GET /api/v1/portal/cameras/former`) jusqu'à J+30 ; vidéos, exports et protections restent
  réservés au propriétaire actuel. La suppression à J+30 (CON-08) est faite par le module
  `purges` (voir son README).
- Dossiers du jour uniques par caméra, **client** et jour : le jour d'un transfert, les
  images du nouveau propriétaire ouvrent leur propre dossier.

## Limites de l'offre à la réception (CAM-11, §13.1, PC-2)

Contrôlées par le worker de réception (`apps/worker/src/queues/ingestion`) avec les valeurs de
l'offre en vigueur, réglables dans Console → Offres (aucune valeur figée dans le code).

| Limite     | Champ de l'offre                   | Dépassement                                 |
| ---------- | ---------------------------------- | ------------------------------------------- |
| Fréquence  | `minCaptureIntervalSec`            | Image ignorée (supprimée, sans quarantaine) |
| Résolution | `maxImageWidth` × `maxImageHeight` | Image refusée, isolée en quarantaine        |
| Stockage   | `storageQuotaBytes`                | Image ignorée (supprimée, sans quarantaine) |

- Fréquence : refus si une autre image acceptée de la caméra a été prise moins de
  l'intervalle de l'offre avant **ou après** (images d'un rattrapage reçues dans le désordre),
  avec une tolérance de 10 % pour la dérive de l'horloge de la caméra. Référence : date de prise
  de vue (EXIF ou nom Hikvision), sinon date de réception.
- Résolution : comparée en nombre de pixels (une image en portrait passe comme en paysage).
  Champs vides = illimitée.
- Stockage : volume des dossiers du jour de la période de conservation du client (la même
  fenêtre que l'espace client), quota vide = illimité.
- Fréquence et quota sont revérifiés dans la transaction d'enregistrement, sous verrou du
  client (`pg_advisory_xact_lock`) : des dépôts traités en parallèle ne dépassent pas l'offre.
- Chaque refus est inscrit au journal de réception (`REJECTED_PLAN_LIMIT`, motif détaillé).
- Alertes : le worker dépose l'alerte dans la file `camera-alerts` (une par heure et par
  caméra, une par jour et par palier de stockage), consommée par `CameraAlertsConsumer`, qui
  prévient le client et HOMNET : `camera.rate_limited` (portail + console),
  `camera.resolution_exceeded` (portail, e-mail + console), `storage.threshold` à 90 % puis à
  100 % du quota (portail, e-mail + console).
