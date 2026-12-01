# Source du simulateur

```text
src/
├── index.ts       lecture des options et point d'entrée
├── generator.ts   génération des images horodatées
├── uploader.ts    envoi FTP, FTPS ou SFTP
└── scenarios.ts   scénarios de test
```

## Règles

- Aucun identifiant de production.
- Les images générées restent dans `out/` ou dans les volumes de développement.
- Les scénarios d'erreur sont explicites : fichier invalide, coupure, doublon.
- Les options sont documentées dans le README du dossier.
