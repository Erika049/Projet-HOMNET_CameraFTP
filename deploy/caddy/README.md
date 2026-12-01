# Caddy

Caddy est le reverse proxy de production. Il assure HTTPS, le routage vers le portail et l'API,
et l'ajout des en-têtes de sécurité.

## Rôle

```text
Internet
   |
   v
Caddy (HTTPS)
   |-- /api/*  -> API NestJS (port 3000)
   |-- /*      -> Front-end statique ou serveur Vite (port 5173 en développement)
```

## Règles

- HTTPS obligatoire en recette et en production.
- Redirection HTTP vers HTTPS.
- En-têtes de sécurité : HSTS, `X-Content-Type-Options`, `Referrer-Policy`,
  `Content-Security-Policy` adaptée au front-end.
- Compression activée.
- Journaux d'accès sans données sensibles.
- Les fichiers MinIO ne sont jamais exposés directement : l'API fournit des URLs signées.
- Les routes d'administration peuvent être limitées par IP ou par authentification renforcée si
  HOMNET le décide.

## Fichier de configuration

Le `Caddyfile` de recette et de production sera ajouté lorsque les noms de domaine et les
certificats seront fournis. Il ne doit contenir aucun secret en clair.

## Développement

En développement, Caddy n'est pas nécessaire : Vite proxyfie `/api` vers `http://localhost:3000`
et l'API écoute directement sur le port 3000.
