# Camera FTP

Plateforme de **réception, stockage, consultation et génération de vidéos timelapse** à partir d'images de vidéosurveillance (caméras Hikvision, Dahua, Uniview) — projet réalisé pour **HOMNET**.

- Cahier des charges fonctionnel v1.2 et décisions « Points à confirmer avant J1 »
- Suivi du projet : Jira, projet **PH – Projet HOMNET** (sprints du 18 novembre au 18 décembre 2026)
- **Avant de contribuer : lire [CONTRIBUTING.md](CONTRIBUTING.md)** (Git, tests en local, règles de l'équipe)

## Pile technique

| Couche | Technologie |
|---|---|
| Réception FTP / FTPS / SFTP | SFTPGo (un compte par caméra) |
| API | Node.js 22 + NestJS (TypeScript) |
| Tâches de fond | Redis + BullMQ (timelapse, conservation, notifications, exports) |
| Base de données | PostgreSQL + Prisma |
| Stockage des fichiers | MinIO (compatible S3), liens temporaires |
| Images / vidéo | sharp, exifr, FFmpeg |
| Front-end | React + Vite + TypeScript, Mantine, TanStack Query |
| Déploiement | Docker Compose, Caddy, GitHub Actions |

Le détail des choix est dans le dossier *Camera FTP – Choix technologiques*.

## Organisation du dépôt

```
apps/api/          API NestJS – un module par domaine (cameras, identity, portal, video, retention…)
apps/worker/       Workers BullMQ (timelapse, conservation, notifications, exports)
apps/web/          Front-end React (espace client + espace administration)
packages/shared/   Types et validations partagés front / back
prisma/            Schéma de base de données et migrations
deploy/            docker-compose (dev, recette, prod), configuration SFTPGo et Caddy
tools/fake-camera/ Simulateur de caméra pour tester sans matériel
.github/           CI, modèle de pull request, CODEOWNERS
```

> `apps/`, `packages/` et `prisma/` seront remplis par la story **OPS-01** (squelette du projet) et le modèle de données commun **COM-02**.

## Démarrage rapide

Prérequis : Git, Node.js 22, Docker.

```bash
git clone <url-du-depot> camera-ftp && cd camera-ftp
cp .env.example .env
npm install
npm run services:up          # PostgreSQL, Redis, MinIO, SFTPGo, Mailpit
```

Puis, une fois le squelette en place :

```bash
npx prisma migrate dev
npm run seed
npm run dev                  # API : http://localhost:3000 · Front-end : http://localhost:5173
```

Tester la réception d'images sans caméra :

```bash
npm run fake-camera -- --user cam-demo-01 --password Demo123!
npm run fake-camera -- --dry-run --count 5     # sans serveur
```

## Interfaces utiles en local

| Service | Adresse |
|---|---|
| Front-end | http://localhost:5173 |
| API + Swagger | http://localhost:3000/api/docs |
| SFTPGo (admin) | http://localhost:8080/web/admin — `admin` / `admin` |
| MinIO (console) | http://localhost:9001 — `cameraftp` / `cameraftp-secret` |
| Mailpit (e-mails) | http://localhost:8025 |

## Équipe

| Membre | Domaine |
|---|---|
| Erika DZEMAZO | Caméras, réception des images, infrastructure |
| Wilfried DJEGUE-TANAWA | Comptes, authentification, sécurité, notifications |
| Lionel YOUASSA | Portail client, vidéos timelapse |
| Yvan TCHAKAM | Administration, conservation, abonnements |
