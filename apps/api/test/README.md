# Tests de l'API

Ce dossier contient les tests d'intégration et de bout en bout de l'API.

## Règles

- Un test d'intégration utilise une base PostgreSQL de test, jamais la base de développement.
- Les tests d'accès vérifient systématiquement l'isolation entre deux clients.
- Les jeux de données sont créés et nettoyés par le test ou par un utilitaire commun.
- Les tests ne dépendent pas de l'ordre d'exécution.
- Les réponses et les codes HTTP sont vérifiés, pas seulement l'absence d'exception.
- Les critères REC-001 à REC-026 servent de référence fonctionnelle.

## Commandes

```bash
npm test -w @camera-ftp/api
npm run test:e2e -w @camera-ftp/api
```
