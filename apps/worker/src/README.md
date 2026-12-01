# Code source du worker

```text
src/
├── queues/       définition et traitement des files BullMQ
├── lib/          connexions et utilitaires partagés
└── index.ts      point d'entrée
```

## Règles

- Chaque file possède son dossier et son README.
- Un processeur de job ne contient que l'orchestration : les règles métier sont dans des
  services réutilisables.
- Les connexions Redis, MinIO et Prisma sont créées une seule fois.
- Les jobs sont validés avant exécution.
- Les erreurs sont classées en transitoires ou définitives.
- Aucun job ne dépend d'un état conservé en mémoire du processus.
