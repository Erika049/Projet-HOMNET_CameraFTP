# Simulateur de caméra

Outil de développement qui génère des images horodatées et les envoie à SFTPGo, comme le ferait
une vraie caméra.

## Objectifs

- Tester la réception sans matériel.
- Alimenter la galerie et les vidéos avec des images de test.
- Vérifier le respect de la fréquence configurée.
- Tester les interruptions réseau et la reprise.
- Tester le rejet des fichiers invalides.

## Utilisation cible

```bash
npm run fake-camera -- --user cam-demo-01 --password Demo123!
npm run fake-camera -- --protocol ftp --port 2121 --user cam-demo-02 --password Demo123! --interval 1 --width 1280 --height 720
npm run fake-camera -- --user cam-demo-01 --password Demo123! --invalid
npm run fake-camera -- --dry-run --count 5
```

## Options prévues

| Option                  | Rôle                                      |
| ----------------------- | ----------------------------------------- |
| `--protocol`            | `sftp` ou `ftp`                           |
| `--host`                | Hôte SFTPGo                               |
| `--port`                | Port du service                           |
| `--user`                | Compte de transfert de la caméra          |
| `--password`            | Mot de passe du compte                    |
| `--interval`            | Intervalle entre deux images, en secondes |
| `--width` et `--height` | Dimensions de l'image                     |
| `--count`               | Nombre d'images à produire                |
| `--invalid`             | Produire des fichiers invalides           |
| `--dry-run`             | Écrire les images localement sans serveur |

## Sortie locale

En mode `--dry-run`, les images sont écrites dans `out/`, dossier ignoré par Git.

## Structure prévue

```text
src/
├── index.ts       point d'entrée et lecture des options
├── generator.ts   génération des images horodatées
├── uploader.ts    envoi FTP, FTPS ou SFTP
└── scenarios.ts   scénarios de test
```

## Dépendances prévues

Le squelette utilise `tsx` et `@types/node`. Les bibliothèques de génération d'image et de
transfert seront ajoutées lors de l'implémentation, depuis la racine du monorepo.

## Règles

- Ne jamais utiliser de compte réel de production.
- Ne jamais envoyer de données personnelles ou sensibles.
- Les images générées restent dans `out/` ou dans les volumes de développement.
