# Guide de contribution

Ce document résume les règles de collaboration du projet Camera FTP. Le détail complet se trouve
dans [`docs/git-workflow.md`](docs/git-workflow.md) et [`docs/conventions.md`](docs/conventions.md).

## Avant de commencer

1. Lire le [`README.md`](README.md) principal et le README du dossier concerné.
2. Installer Node.js 22 LTS `22.22.3` (ou 24.15+), npm 11, Git et Docker Desktop.
3. Copier `.env.example` en `.env`.
4. Lancer `npm install` depuis la racine, puis `npm run services:up`.
5. Vérifier que les services Docker sont sains avant de coder.

### Installer Docker (obligatoire pour chacun)

Tout le monde a besoin de Docker : il lance PostgreSQL, Redis, MinIO, SFTPGo et Mailpit, sans
lesquels l'API et le front-end ne fonctionnent pas. Le code de l'équipe (API, worker, front-end)
tourne, lui, directement avec Node.js.

**Poste minimum :** 8 Go de RAM (16 conseillés), 15 Go de disque libre, virtualisation activée dans
le BIOS (Intel VT-x / AMD-V).

| Système       | Installation                                                                                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows 10/11 | Activer la virtualisation · PowerShell (admin) : `wsl --install` puis redémarrer · installer **Docker Desktop** (option « WSL 2 ») · attendre « Engine running » |
| macOS         | Installer **Docker Desktop** (version « Apple Silicon » ou « Intel ») · attendre « Engine running »                                                              |
| Linux         | `curl -fsSL https://get.docker.com \| sh` · `sudo usermod -aG docker $USER` · se reconnecter                                                                     |

Réglages conseillés : 4 Go de mémoire pour Docker (macOS : _Settings → Resources_ ; Windows :
fichier `%USERPROFILE%\.wslconfig` avec `[wsl2]` / `memory=4GB`, puis `wsl --shutdown`).

```bash
docker --version
docker compose version
docker run --rm hello-world      # doit afficher « Hello from Docker! »
```

En cas de « port is already allocated » (5432, 6379, 8080, 9000…), un autre logiciel utilise le
port : le trouver avec `netstat -ano | findstr :5432` (Windows) ou `lsof -i :5432` (macOS / Linux)
et l'arrêter. Le détail des problèmes fréquents est dans le guide Word
`docs/Camera_FTP_Guide_Git.docx` (section 3.1).

## Branches

| Branche                     | Usage                                             |
| --------------------------- | ------------------------------------------------- |
| `main`                      | Version livrable à HOMNET                         |
| `develop`                   | Intégration de l'équipe et déploiement de recette |
| `feature/PH-xx-description` | Une story Jira                                    |
| `fix/PH-xx-description`     | Une correction                                    |

Créer la branche depuis `develop` à jour :

```bash
git switch develop
git pull
git switch -c feature/PH-17-galerie
```

## Commits

Format obligatoire :

```text
type(module): PH-xx description courte
```

Types autorisés : `feat`, `fix`, `test`, `docs`, `refactor`, `chore`.

Exemples :

```text
feat(portal): PH-17 galerie chronologique
fix(identity): PH-25 blocage après cinq OTP invalides
docs(deploy): PH-60 procédure de sauvegarde MinIO
```

## Pull requests

- Une story = une branche = une pull request.
- Remplir le modèle [`.github/pull_request_template.md`](.github/pull_request_template.md).
- Relier la story Jira et le critère de recette concerné.
- Demander une relecture dans les 24 heures.
- Ne jamais fusionner sa propre pull request sans approbation.
- Préférer les petites pull requests (moins de 400 lignes modifiées).
- Fusionner en `Squash and merge`, puis supprimer la branche.

## Vérifications locales

```bash
npm run lint
npm test
npm run build
```

La CI exécute les mêmes vérifications et bloque la fusion en cas d'échec.

## Règles de dépendances

- Toujours installer depuis la racine avec `-w`.
- Toujours committer `package-lock.json`.
- Ne jamais committer `node_modules`, `.env` ou un secret.
- Ne jamais pousser directement sur `main` ou `develop`.
- Ne jamais utiliser `git push --force` sur une branche partagée.

## Règles métier à ne pas contourner

- Un client ne doit jamais accéder aux données d'un autre client.
- Le numéro de série d'une caméra n'est jamais un mot de passe.
- Un fichier non conforme n'est jamais présenté comme une image disponible.
- Masquer, archiver et supprimer sont trois actions distinctes.
- Toute action sensible est tracée dans le journal d'audit.
- Aucune ressource (image, vidéo, export) n'est publique par défaut.
