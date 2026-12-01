# Prisma

Ce dossier contient le schéma de base de données, les migrations et le seed de la plateforme.

```text
prisma/
├── schema.prisma   schéma Prisma
├── migrations/     migrations versionnées
└── seed.ts         données de démonstration
```

## Rôle

- PostgreSQL stocke les données structurées : clients, caméras, images, vidéos, offres,
  abonnements, demandes, notifications et audit.
- Les fichiers image et vidéo restent dans MinIO.
- Le client Prisma est généré dans `node_modules` et jamais commité.

## Version

Le projet épingle **Prisma 6.16.0** pour rester compatible avec la compilation CommonJS de
NestJS et avec le générateur `prisma-client-js`, qui écrit le client dans `node_modules`.
Prisma 7 impose le générateur `prisma-client`, un chemin de sortie explicite, un fichier
`prisma.config.ts` et un adaptateur PostgreSQL. La migration est planifiée dans une story
dédiée (voir ADR-0012 dans [`../docs/decisions/README.md`](../docs/decisions/README.md)).

## Commandes

```bash
npm run prisma:generate
npm run prisma:migrate
npm run prisma:studio
npm run seed
```

## Règles

- Une seule migration par pull request.
- Toute migration est relue par Yvan.
- Ne jamais modifier une migration déjà fusionnée.
- Ne jamais utiliser `prisma db push` sur un environnement partagé.
- Les identifiants sont des UUID.
- Les tables et colonnes sont en snake_case via `@@map` et `@map`.
- Les index couvrent `clientId`, `cameraId`, `receivedAt` et `status`.
- La date de réception (`receivedAt`) est la référence de conservation.
- Le seed est idempotent et ne contient aucune donnée réelle.
- Aucun secret ni fichier binaire dans la base.

## Modèle de données

Le modèle détaillé est décrit dans [`../docs/database.md`](../docs/database.md). Les entités
seront ajoutées story par story, avec leur migration et leurs tests.
