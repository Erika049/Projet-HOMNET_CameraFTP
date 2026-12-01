# Accès à la base de données

Ce dossier contient le service Prisma et les utilitaires de transaction.

## Règles

- Un seul service Prisma est instancié par l'application.
- Les modules ne créent pas leur propre client Prisma.
- Les opérations multi-écritures utilisent une transaction.
- Les requêtes client sont filtrées par l'identifiant du client connecté.
- Les suppressions physiques sont contrôlées et tracées.
- Les migrations sont gérées dans `prisma/` à la racine du monorepo.
- Le schéma et les migrations sont relus par Yvan.
