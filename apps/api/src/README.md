# Code source de l'API

Ce dossier contient le code NestJS de l'API.

```text
src/
├── common/        éléments transverses
├── config/        configuration et validation des variables d'environnement
├── database/      accès Prisma et transactions
├── modules/       modules métier
├── app.module.ts  assemblage des modules
└── main.ts        démarrage HTTP
```

## Règles

- Un dossier de `modules/` correspond à un domaine fonctionnel.
- Les éléments réellement partagés vont dans `common/` et non dans un module métier.
- Aucun module métier n'importe directement le contrôleur d'un autre module.
- Les contrats exposés aux autres modules passent par des services ou des interfaces.
- Le code de démarrage reste minimal : `main.ts` configure le pipeline global et `app.module.ts`
  assemble les modules.
