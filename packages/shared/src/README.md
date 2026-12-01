# Source du paquet partagé

```text
src/
├── constants/    rôles, statuts, codes d'erreur, limites
├── schemas/      schémas Zod des contrats d'API
├── types/        types dérivés ou complémentaires
├── utils/        fonctions pures de formatage et de calcul
└── index.ts      point d'entrée public
```

## Règles

- Chaque fichier exporte des éléments nommés.
- Aucun effet de bord à l'import.
- Aucune dépendance à Node.js, NestJS, React ou au DOM.
- Les schémas Zod sont la référence : les types sont inférés à partir d'eux lorsque possible.
- Les codes d'erreur sont stables et documentés.
- Les constantes métier paramétrables ne sont pas figées ici : elles viennent de la base.
