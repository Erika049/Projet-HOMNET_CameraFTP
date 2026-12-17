# Déploiement et services

Ce dossier contient la configuration des environnements et des services d'infrastructure.

```text
deploy/
├── docker-compose.dev.yml   services de développement
├── sftpgo/                  configuration et procédures SFTPGo
└── caddy/                   configuration et procédures Caddy
```

## Services de développement

| Service    | Image                     | Ports                                            | Rôle                                 |
| ---------- | ------------------------- | ------------------------------------------------ | ------------------------------------ |
| PostgreSQL | `postgres:17-alpine`      | `POSTGRES_PORT` (5432)                           | Base de données                      |
| Redis      | `redis:7-alpine`          | `REDIS_PORT` (6379)                              | Files BullMQ et données éphémères    |
| MinIO      | `pgsty/silo` (MinIO)      | `MINIO_PORT` (9000), `MINIO_CONSOLE_PORT` (9001) | Stockage objet privé                 |
| SFTPGo     | `drakkan/sftpgo:v2.8.0`   | 8080, 2121, 2022, 50000-50009                    | Réception FTP, FTPS et SFTP          |
| Mailpit    | `axllent/mailpit:v1.35.0` | `SMTP_PORT` (11025), `MAILPIT_HTTP_PORT` (8025)  | Capture des e-mails de développement |

## Commandes

```bash
npm run services:up
npm run services:down
npm run services:reset
npm run services:logs
npm run sftpgo:bootstrap
```

`npm run sftpgo:bootstrap` crée ou aligne les comptes de démonstration SFTPGo avec les droits
caméra attendus.

`services:reset` supprime les volumes et donc les données locales.

Les ports hôtes sont configurables dans `.env`. Par exemple, si `5432` est déjà occupé, définir
`POSTGRES_PORT=5433` et adapter `DATABASE_URL`. Le bucket MinIO est créé automatiquement par le
worker au démarrage.

## Identifiants de développement

| Service    | Identifiant | Mot de passe       |
| ---------- | ----------- | ------------------ |
| MinIO      | `cameraftp` | `cameraftp-secret` |
| SFTPGo     | `admin`     | `admin`            |
| PostgreSQL | `cameraftp` | `cameraftp`        |

Ces identifiants sont réservés au développement local. Ils ne doivent jamais être utilisés en
production.

## Règles

- Les images et vidéos vont dans MinIO, jamais dans Git.
- Le bucket MinIO est privé et créé par le worker si nécessaire.
- Les comptes SFTPGo sont créés par caméra et limités à leur dossier.
- Les mots de passe réels ne sont jamais versionnés.
- Les images Docker doivent être épinglées avant la mise en production.
- Les volumes de développement ne contiennent aucune donnée réelle.
- Les migrations sont appliquées avec `prisma migrate deploy` sur les environnements partagés.

## Environnements

| Environnement | Fichier                  | Usage                                         |
| ------------- | ------------------------ | --------------------------------------------- |
| Développement | `docker-compose.dev.yml` | Poste de chaque développeur                   |
| Recette       | À définir                | Validation d'équipe et caméra Hikvision       |
| Production    | À définir                | Datacenter HOMNET, sauvegardes et supervision |

Les fichiers de recette et de production seront ajoutés dans ce dossier lorsqu'ils seront
préparés. Ils ne doivent pas réutiliser les identifiants de développement.
