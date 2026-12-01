# Module `admin`

Responsable : Yvan TCHAKAM

## Périmètre

- Tableau de bord administrateur : clients, caméras, volumes, offres, demandes, dossiers,
  exports.
- Gestion des comptes clients et des caméras.
- Supervision des caméras inactives et des interruptions.
- Gestion des dossiers, de l'archivage et des échéances.
- Traitement des demandes d'exportation.
- Consultation des incidents et des erreurs.
- Paramétrage des offres et des règles de conservation.

## Règles

- Chaque action est réservée au rôle habilité.
- Toute opération sensible est auditée.
- Un administrateur ne peut pas contourner les règles de conservation.
- Les exports sont vérifiés, préparés et remis de manière sécurisée.
- Les informations affichées ne doivent pas permettre de déduire les données d'un autre client.
- Les actions irréversibles demandent une confirmation explicite.

## Dépendances

Modules `clients`, `cameras`, `ingestion`, `images`, `video`, `retention`, `subscriptions`,
`notifications`, `audit`.
