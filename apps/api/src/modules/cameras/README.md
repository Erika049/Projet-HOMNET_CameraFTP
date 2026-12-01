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
