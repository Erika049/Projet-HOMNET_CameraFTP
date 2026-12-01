# Bibliothèque front-end

Ce dossier contient les utilitaires transverses du portail.

| Élément          | Rôle                                            |
| ---------------- | ----------------------------------------------- |
| Client API       | URL de base, cookies, erreurs, téléchargements  |
| Authentification | État de session, redirections, rafraîchissement |
| Query client     | Configuration TanStack Query                    |
| Formatage        | Dates, fuseaux horaires, tailles, libellés      |
| Configuration    | URL de l'API et options publiques               |

## Règles

- Le client API est le seul endroit qui connaît les routes de l'API.
- Les erreurs HTTP sont converties en erreurs applicatives compréhensibles.
- Aucun jeton n'est stocké dans `localStorage`.
- Les dates sont converties du format UTC vers le fuseau affiché.
- Les fonctions de formatage sont pures et testables.
