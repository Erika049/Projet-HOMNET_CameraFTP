# Éléments transverses

Ce dossier contient les éléments utilisés par plusieurs modules.

| Élément       | Rôle                                                    |
| ------------- | ------------------------------------------------------- |
| Gardes        | Authentification, rôles, propriété d'une ressource      |
| Décorateurs   | Utilisateur courant, rôles autorisés, client courant    |
| Filtres       | Transformation des exceptions en réponses HTTP communes |
| Intercepteurs | Identifiant de requête, journalisation, mesure de durée |
| Pipes         | Validation et transformation des entrées                |

## Règles

- Aucun élément de ce dossier ne contient de règle métier propre à un domaine.
- Le garde d'isolation client est appliqué à toutes les routes qui manipulent des données
  client.
- Les réponses d'erreur suivent l'enveloppe définie dans les conventions.
- Les informations sensibles ne sont jamais journalisées.
