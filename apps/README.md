# Dossier `apps`

Ce dossier contient les applications exécutables de la plateforme Camera FTP.

```text
apps/
├── api/       API REST NestJS et règles métier
├── worker/    Traitements asynchrones BullMQ
└── web/       Portail client et console d'administration React
```

## Rôle de chaque application

| Application | Rôle                                                                            | Dépend de                        |
| ----------- | ------------------------------------------------------------------------------- | -------------------------------- |
| `api`       | Expose l'API REST, authentifie, contrôle les droits, applique les règles métier | PostgreSQL, Redis, MinIO, SFTPGo |
| `worker`    | Exécute les tâches longues : timelapse, conservation, notifications, exports    | PostgreSQL, Redis, MinIO, FFmpeg |
| `web`       | Fournit l'interface client et administration                                    | API uniquement                   |

## Règles

- Aucune application ne duplique une règle métier d'une autre.
- `web` ne contacte jamais directement la base, MinIO, Redis ou SFTPGo.
- `worker` réutilise les services et la configuration de l'API.
- Les types et schémas partagés vivent dans [`../packages/shared`](../packages/shared).
- Chaque application possède son README avec son périmètre, sa structure et ses commandes.
