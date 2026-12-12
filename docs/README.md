# Documentation Camera FTP

Cette documentation accompagne le monorepo et sert de référence commune à l'équipe. Elle ne
remplace pas le cahier des charges : en cas de contradiction, le cahier des charges v1.2 et les
décisions validées par HOMNET prévalent.

## Index

| Document                                                   | Contenu                                                    | Public                  |
| ---------------------------------------------------------- | ---------------------------------------------------------- | ----------------------- |
| [`architecture.md`](architecture.md)                       | Composants, flux, frontières et choix structurants         | Toute l'équipe          |
| [`organisation.md`](organisation.md)                       | Rôles, modules, propriété du code et définition de terminé | Toute l'équipe          |
| [`environnement.md`](environnement.md)                     | Installation, services locaux, ports et dépannage          | Toute l'équipe          |
| [`conventions.md`](conventions.md)                         | Conventions de code, API, erreurs, logs et interface       | Développeurs            |
| [`git-workflow.md`](git-workflow.md)                       | Branches, commits, pull requests, revues et conflits       | Toute l'équipe          |
| [`security.md`](security.md)                               | Isolation, authentification, OTP, stockage et audit        | Développeurs et recette |
| [`database.md`](database.md)                               | Prisma, migrations, modèle de données et seed              | Développeurs            |
| [`testing.md`](testing.md)                                 | Stratégie de tests et critères de recette                  | Développeurs et recette |
| [`recette/sprint-6-pv.md`](recette/sprint-6-pv.md)         | PV de la recette technique interne du Sprint 6             | Toute l'équipe          |
| [`recette/sprint-6-ecarts.md`](recette/sprint-6-ecarts.md) | Écarts et réserves du Sprint 6                             | Toute l'équipe          |
| [`decisions/README.md`](decisions/README.md)               | Journal des décisions d'architecture                       | Toute l'équipe          |
| [`references/README.md`](references/README.md)             | Cahier des charges et documents de référence               | Toute l'équipe          |

## Règles de mise à jour

- Toute décision structurante est consignée dans `decisions/`.
- Toute évolution du fonctionnement de l'équipe est répercutée dans `organisation.md` ou
  `git-workflow.md`.
- Toute nouvelle convention doit être appliquée dans le code et la CI, pas seulement documentée.
- Les documents de référence de HOMNET ne sont pas modifiés dans ce dépôt : une demande de
  changement doit être formulée séparément.
