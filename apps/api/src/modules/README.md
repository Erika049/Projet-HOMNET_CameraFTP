# Modules métier de l'API

Chaque sous-dossier correspond à un domaine fonctionnel du cahier des charges.

| Module          | Domaine                                                  | Responsable |
| --------------- | -------------------------------------------------------- | ----------- |
| `identity`      | Authentification, OTP, sessions, utilisateurs, rôles     | Wilfried    |
| `clients`       | Comptes clients, espaces et cycle de vie                 | Erika       |
| `cameras`       | Caméras, numéros de série, états et comptes de transfert | Erika       |
| `ingestion`     | Réception, validation, métadonnées et rejets             | Erika       |
| `images`        | Accès logique aux images et à leurs métadonnées          | Erika       |
| `portal`        | Parcours client, tableau de bord et galerie              | Lionel      |
| `video`         | Demandes et bibliothèque de timelapses                   | Lionel      |
| `retention`     | Conservation, archivage, masquage et suppression         | Yvan        |
| `subscriptions` | Offres, quotas et droits                                 | Yvan        |
| `notifications` | Canaux WhatsApp, SMS, e-mail et portail                  | Wilfried    |
| `admin`         | Console d'administration et supervision                  | Yvan        |
| `audit`         | Journal des actions sensibles                            | Yvan        |

## Règles de dépendance

- Un module peut dépendre d'un service exposé par un autre module, jamais de son contrôleur.
- Les règles de propriété et d'isolation sont appliquées dans le module qui possède la donnée.
- Les modules ne partagent pas leurs entités Prisma directement : ils passent par des services.
- Un module ne doit pas devenir un fourre-tout. Toute nouvelle responsabilité est justifiée par
  une règle du cahier des charges.
