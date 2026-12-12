# API Camera FTP

API REST NestJS de la plateforme Camera FTP. Elle expose les parcours du portail client et de la
console d'administration, applique les règles métier et garantit l'isolation entre clients.

## Structure prévue

```text
apps/api/
├── src/
│   ├── common/        gardes, décorateurs, filtres, intercepteurs, pipes
│   ├── config/        chargement et validation de la configuration
│   ├── database/      service Prisma, transactions et santé de la base
│   ├── modules/       modules métier
│   ├── app.module.ts  module racine
│   └── main.ts        point d'entrée HTTP
├── test/              tests d'intégration et de bout en bout
├── jest.config.json
├── nest-cli.json
├── tsconfig.json
└── tsconfig.build.json
```

## Modules métier

| Module          | Responsable | Rôle                                                             |
| --------------- | ----------- | ---------------------------------------------------------------- |
| `identity`      | Wilfried    | Connexion, OTP, sessions, utilisateurs, rôles                    |
| `clients`       | Erika       | Comptes clients, espaces logiques, activation et désactivation   |
| `cameras`       | Erika       | Caméras, numéros de série, états, comptes de transfert           |
| `ingestion`     | Erika       | Réception, validation, métadonnées, rejets et doublons           |
| `images`        | Erika       | Stockage logique, métadonnées, recherche et accès aux fichiers   |
| `portal`        | Lionel      | Tableau de bord, galerie, filtres et parcours client             |
| `video`         | Lionel      | Demandes, bibliothèque, lecture et téléchargement des timelapses |
| `retention`     | Yvan        | Conservation, archivage, masquage, restauration et suppression   |
| `subscriptions` | Yvan        | Offres, quotas, droits et changements d'offre                    |
| `notifications` | Wilfried    | WhatsApp, SMS, e-mail et notifications portail                   |
| `admin`         | Yvan        | Console d'administration, supervision et exports                 |
| `audit`         | Yvan        | Journal append-only des actions sensibles                        |

Chaque module possède un README qui décrit son périmètre et ses règles.

## Routes principales

| Préfixe                 | Usage                                                |
| ----------------------- | ---------------------------------------------------- |
| `/api/v1/auth`          | Connexion, OTP, rafraîchissement, déconnexion        |
| `/api/v1/clients`       | Gestion administrative des clients                   |
| `/api/v1/cameras`       | Gestion des caméras et des comptes de transfert      |
| `/api/v1/images`        | Recherche, consultation et téléchargement des images |
| `/api/v1/portal/videos` | Demandes et bibliothèque de vidéos du client         |
| `/api/v1/subscriptions` | Offres et abonnements                                |
| `/api/v1/retention`     | Archivage, exports et suppressions contrôlées        |
| `/api/v1/admin`         | Supervision et opérations d'administration           |
| `/api/v1/health`        | Santé de l'API et des dépendances                    |

Le contrat détaillé est publié dans Swagger sur `/api/docs`.

## Configuration

L'API lit les variables du fichier `.env` à la racine du monorepo. Les variables principales sont
documentées dans [`.env.example`](../../.env.example) :

- `DATABASE_URL` ;
- `REDIS_URL` ;
- `MINIO_*` ;
- `SFTPGO_*` ;
- `JWT_*` ;
- `OTP_*` ;
- fournisseurs WhatsApp, SMS et SMTP.

Aucune valeur réelle de secret ne doit être présente dans le dépôt.

## Commandes

```bash
npm run dev -w @camera-ftp/api
npm run build -w @camera-ftp/api
npm run start -w @camera-ftp/api
npm run typecheck -w @camera-ftp/api
npm test -w @camera-ftp/api
npm run test:e2e -w @camera-ftp/api
```

Le socle expose `GET /api/v1/health` et Swagger sur `/api/docs`.

## Règles d'implémentation

- Chaque route est protégée par un garde d'authentification et de rôle.
- Chaque requête est filtrée par le client connecté.
- Un contrôleur ne contient pas de règle métier.
- Les entrées sont validées avant d'atteindre le service.
- Les erreurs utilisent le filtre global et l'enveloppe commune.
- Les actions sensibles sont inscrites dans le journal d'audit.
- Les fichiers ne sont jamais servis directement : utiliser une URL signée ou un flux protégé.
- Les dates sont stockées et échangées en UTC.
- Toute règle paramétrable est lue en base, pas codée en dur.

## Tests

- Tests unitaires : `*.spec.ts` à côté du code testé.
- Tests d'intégration : `test/*.e2e-spec.ts`.
- Chaque test d'accès vérifie l'isolation entre deux clients.
- Les critères REC-001 à REC-026 servent de référence.

## Documentation liée

- [Architecture](../../docs/architecture.md)
- [Conventions](../../docs/conventions.md)
- [Sécurité](../../docs/security.md)
- [Base de données](../../docs/database.md)
- [Tests](../../docs/testing.md)
