# Outils de développement

Ce dossier contient les outils qui facilitent le développement et les tests.

## Contenu

| Outil         | Rôle                                            |
| ------------- | ----------------------------------------------- |
| `fake-camera` | Simule une caméra et envoie des images à SFTPGo |

## Règles

- Un outil ne fait jamais partie du chemin d'exécution de production.
- Les outils n'accèdent qu'aux services de développement.
- Les données générées restent locales et ne sont pas commitées.
- Les dépendances d'un outil sont déclarées dans son propre `package.json` et installées depuis
  la racine du monorepo.
