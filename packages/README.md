# Dossier `packages`

Ce dossier contient les paquets partagés entre les applications du monorepo.

```text
packages/
└── shared/   types, schémas de validation et constantes communs
```

## Règles

- Un paquet partagé ne dépend d'aucune application.
- Un paquet partagé ne contient aucune logique d'accès aux données ni d'appel réseau.
- Les paquets sont référencés par leur nom `@camera-ftp/<nom>` dans les workspaces npm.
- Toute modification impactant plusieurs applications est annoncée à l'équipe.
- Chaque paquet possède son README, ses règles et sa procédure de construction.
