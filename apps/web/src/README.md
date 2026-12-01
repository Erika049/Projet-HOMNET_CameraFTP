# Code source du portail

```text
src/
├── components/   composants génériques réutilisables
├── features/     logique métier et composants par domaine
├── lib/          client API, authentification, requêtes, formatage
├── pages/        écrans assemblés
├── routes/       routes et protections
└── styles/       thème et styles globaux
```

## Règles

- Un écran de `pages/` assemble des éléments de `features/` et `components/`.
- Un composant de `components/` ne connaît pas les règles métier.
- Un composant de `features/` peut utiliser les hooks et le client API.
- Le client API est le seul endroit qui connaît les URLs et le format des requêtes.
- Les types partagés viennent de `@camera-ftp/shared`.
- Aucun secret, jeton ou identifiant sensible n'est stocké dans le navigateur.
