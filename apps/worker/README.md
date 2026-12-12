# Worker Camera FTP

Application de traitements asynchrones basée sur BullMQ et Redis. Elle exécute les opérations
longues ou planifiées qui ne doivent pas bloquer l'API.

## Files prévues

| File            | Responsable | Rôle                                                |
| --------------- | ----------- | --------------------------------------------------- |
| `timelapse`     | Lionel      | Assemblage des images en vidéo avec FFmpeg          |
| `retention`     | Yvan        | Calcul de l'âge, archivage, masquage et suppression |
| `notifications` | Wilfried    | Envoi des OTP, e-mails et alertes                   |
| `exports`       | Yvan        | Préparation des exports d'archives                  |

## Structure prévue

```text
src/
├── queues/
│   ├── timelapse/
│   ├── retention/
│   ├── notifications/
│   └── exports/
├── lib/          configuration, connexions Redis, MinIO et Prisma
└── main.ts       démarrage des workers
```

La file `timelapse` télécharge les images depuis MinIO, assemble un MP4 avec FFmpeg,
le stocke dans MinIO et met à jour la demande dans PostgreSQL. Les images JPEG sont converties en
H.264 `yuv420p` à plage limitée pour maximiser la compatibilité des navigateurs. Les files
`retention`, `notifications` et `exports` seront ajoutées avec leurs stories.

## Règles

- Un job doit être idempotent : une nouvelle exécution ne doit pas produire de doublon ni de
  perte.
- Les erreurs transitoires sont réessayées avec un backoff et un nombre limité de tentatives.
- Les erreurs définitives sont conservées avec un motif compréhensible.
- Le worker ne duplique pas les règles métier de l'API : il réutilise les services partagés.
- Les jobs ne contiennent jamais de secret ni de donnée binaire dans Redis.
- Les vidéos et exports sont écrits dans MinIO, pas dans le système de fichiers local.
- Les tâches planifiées de conservation s'exécutent chaque nuit.
- Les traitements sont observables : logs structurés, métriques et état des files.
- L'arrêt du worker attend la fin propre des jobs en cours.

## Variables d'environnement

Le worker lit le même fichier `.env` que l'API : `DATABASE_URL`, `REDIS_URL`, `MINIO_*`,
`SMTP_*` et les paramètres métier. `FFMPEG_PATH` et `WORKER_TMP_DIR` surchargent
respectivement le binaire FFmpeg et le répertoire temporaire. `TIMELAPSE_CONCURRENCY`
contrôle le nombre de vidéos encodées simultanément.

## Commandes

```bash
npm run dev -w @camera-ftp/worker
npm run start -w @camera-ftp/worker
npm run build -w @camera-ftp/worker
npm run typecheck -w @camera-ftp/worker
npm test -w @camera-ftp/worker
```

`tsx` et TypeScript sont installés via les workspaces du monorepo.
