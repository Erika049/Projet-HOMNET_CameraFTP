# Module `clients`

Responsable : Erika DZEMAZO

## Périmètre

- Création, modification, activation et désactivation des comptes clients.
- Création automatique de l'espace logique du client à partir de son login.
- Isolation de l'espace client par rapport aux autres clients.
- Consultation du nombre de caméras, du volume consommé, de la date de création et de l'état.
- Consultation de l'historique des principales opérations.
- Récupération du compte et changement d'identifiants.

## Règles

- Le login est obligatoire, unique et non modifiable sans procédure dédiée.
- La désactivation interdit l'accès au portail et bloque les transferts des caméras associées.
- La réactivation ne détruit pas l'historique et ne réactive pas automatiquement un abonnement
  expiré.
- Les données déjà reçues restent soumises aux règles de conservation.
- Toute création, modification ou désactivation est auditée.

## Entités principales

`Client`, `ClientSpace`, lien vers `Subscription`, `Camera` et `AuditLog`.
