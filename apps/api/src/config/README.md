# Configuration

Ce dossier charge et valide les variables d'environnement de l'API.

## Règles

- Toutes les variables sont validées au démarrage : une variable obligatoire absente empêche le
  lancement.
- Les valeurs par défaut ne concernent que le développement local.
- Les secrets ne sont jamais écrits dans le code ni dans les fichiers versionnés.
- Les paramètres métier modifiables (offres, quotas, formats, taille maximale, cadence vidéo)
  sont lus en base et non dans les variables d'environnement.
- Les noms de variables sont documentés dans `.env.example`.
