# Pages

Ce dossier contient les écrans assemblés et associés aux routes.

## Règles

- Une page est mince : elle compose des éléments de `features/` et `components/`.
- Une page ne contient pas de logique d'accès aux données complexe.
- Une page définit son titre, ses états de chargement et ses messages d'erreur.
- Les pages client et les pages d'administration sont séparées par leurs routes et leurs
  layouts.
- Les routes sont définies dans `routes/`, pas dans les pages.
