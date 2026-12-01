# Routes

Ce dossier contient la définition des routes et les protections d'accès.

## Règles

- Les routes publiques, client et administration sont séparées.
- Un garde vérifie la session avant d'afficher une route protégée.
- Un garde vérifie le rôle avant d'afficher une route d'administration.
- Une route non autorisée redirige vers la page appropriée sans révéler l'existence d'une
  ressource.
- Les layouts client et administration sont distincts.
- Les routes sont nommées et centralisées pour éviter les chaînes magiques.
