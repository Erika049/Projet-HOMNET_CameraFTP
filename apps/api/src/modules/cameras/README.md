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
