# Camera FTP - Monorepo HOMNET

Plateforme Cloud de réception, de stockage, de consultation et de valorisation des images
transmises par des caméras de vidéosurveillance (FTP, FTPS, SFTP), avec génération de vidéos
timelapse à la demande.

Le projet est décrit par le cahier des charges fonctionnel `Camera FTP v1.2` et par le document
`Points à confirmer avant J1 v1.2`. Les deux documents de référence sont disponibles dans
[`docs/references/`](docs/references/).

> **État du dépôt : socle exécutable.**
> Ce dépôt contient l'organisation du monorepo, les configurations partagées, la documentation,
> les manifests de dépendances, les services de développement et un squelette exécutable pour
> l'API, le worker et le portail. Les modules métier sont implémentés progressivement, story
> par story.

---

## 1. Objet de la plateforme

Camera FTP permet à un client de disposer d'une copie distante des images de ses caméras :

- réception automatique des images envoyées par les caméras ;
- classement par client, caméra, année, mois et jour ;
- consultation des images depuis un portail Web sécurisé ;
- génération de vidéos timelapse sur une période choisie ;
- téléchargement et exportation des images et des vidéos ;
- application des règles de conservation, d'archivage et de suppression ;
- administration des clients, des caméras, des offres et des habilitations.

**Cible initiale :** 1 à 100 caméras, fabricants Hikvision, Dahua et Uniview, résolutions 2 MP et
4 MP, hébergement dans le datacenter de HOMNET.

**Hors périmètre de la version initiale :** vidéo en direct, streaming continu, analyse
intelligente, pilotage PTZ, application mobile native, facturation comptable complète,
intervention physique sur les sites.

---

## 2. Pile technique

| Couche            | Technologie                               | Rôle                                                   |
| ----------------- | ----------------------------------------- | ------------------------------------------------------ |
| Front-end         | React, Vite, TypeScript                   | Portail client et console d'administration             |
| UI                | Mantine, React Router                     | Interface responsive et navigation                     |
| Données client    | TanStack Query                            | Appels API, cache et synchronisation                   |
| Back-end          | NestJS, TypeScript                        | API REST, authentification, droits, modules métier     |
| Documentation API | Swagger / OpenAPI                         | Contrat et test des endpoints                          |
| Base de données   | PostgreSQL                                | Données structurées, métadonnées, audit                |
| ORM               | Prisma                                    | Accès typé et migrations                               |
| Stockage fichiers | MinIO                                     | Images, vignettes, copies compressées, vidéos, exports |
| Réception caméras | SFTPGo                                    | FTP, FTPS et SFTP avec un compte par caméra            |
| Files de tâches   | Redis + BullMQ                            | Traitements asynchrones et planification               |
| Médias            | Python, Pillow, FFmpeg                    | Validation d'images et génération des timelapses       |
| Reverse proxy     | Caddy                                     | HTTPS et routage vers les services                     |
| Déploiement       | Docker, Docker Compose, GitHub Actions    | Environnements reproductibles et CI                    |
| Tests             | Jest, Vitest, Testing Library, Playwright | Unitaires, intégration et bout en bout                 |
| Supervision       | Prometheus, Grafana                       | Métriques et tableaux de bord                          |

Les choix sont détaillés dans [`docs/architecture.md`](docs/architecture.md).

---

## 3. Architecture logique

```text
Caméras (Hikvision, Dahua, Uniview)
        |
        | FTP / FTPS / SFTP
        v
+-------------------+        webhook        +----------------------------+
|      SFTPGo       | --------------------> |        API NestJS          |
| 1 compte/caméra   |                       | auth, clients, caméras,    |
+---------+---------+                       | images, vidéos, offres,    |
          |                                 | conservation, audit        |
          | dépôt                           +-------------+--------------+
          v                                               |
+-------------------+                       +-------------+--------------+
|       MinIO       | <---------------------+   Redis + BullMQ          |
| images, vidéos    |                       | timelapse, conservation,   |
| exports           |                       | notifications, exports     |
+---------+---------+                       +-------------+--------------+
          ^                                               |
          |                                               v
+-------------------+                       +----------------------------+
|   Portail React   | <---- API REST -----> |     Worker (BullMQ)        |
| client + admin    |                       | FFmpeg, Pillow, e-mails    |
+-------------------+                       +----------------------------+
          ^
          |
+-------------------+
|   Caddy (HTTPS)   |
+-------------------+
```

Flux principaux :

1. **Réception** : la caméra dépose une image avec son compte dédié ; SFTPGo filtre et stocke ;
   un webhook prévient l'API ; l'API vérifie l'émetteur, valide l'image, extrait les métadonnées
   et enregistre l'image.
2. **Timelapse** : le client demande une période ; l'API crée une demande et une tâche BullMQ ;
   le worker assemble les images avec FFmpeg, stocke la vidéo dans MinIO et notifie le client.
3. **Conservation** : une tâche planifiée calcule l'âge des images à partir de la date de
   réception (J0), applique les règles de l'offre, vérifie les exports et les protections de
   preuves avant toute suppression.

---

## 4. Organisation du dépôt

```text
camera-ftp/
├── apps/
│   ├── api/                  API NestJS (monolithe modulaire)
│   ├── worker/               Workers BullMQ (timelapse, conservation, notifications, exports)
│   └── web/                  Portail React (client + administration)
├── packages/
│   └── shared/               Types, schémas de validation et constantes partagés
├── prisma/                   Schéma de base de données, migrations et seed
├── deploy/                   Docker Compose, SFTPGo, Caddy et configuration des services
├── tools/
│   └── fake-camera/          Simulateur de caméra pour le développement local
├── docs/                     Documentation projet, architecture, conventions, références
├── .github/                  CI, modèle de pull request et CODEOWNERS
├── .env.example              Variables d'environnement documentées (sans secrets)
├── .nvmrc                    Version de Node.js de référence
├── package.json              Racine des workspaces npm
├── package-lock.json         Versions verrouillées de toutes les dépendances
└── tsconfig.base.json        Configuration TypeScript commune
```

Chaque dossier important possède un `README.md` qui décrit son rôle, son contenu attendu et les
règles qui lui sont associées.

| Dossier             | Rôle                                                     | Documentation                                              |
| ------------------- | -------------------------------------------------------- | ---------------------------------------------------------- |
| `apps/api`          | API REST NestJS, modules métier, authentification, audit | [apps/api/README.md](apps/api/README.md)                   |
| `apps/worker`       | Traitements asynchrones BullMQ                           | [apps/worker/README.md](apps/worker/README.md)             |
| `apps/web`          | Portail client et console d'administration React         | [apps/web/README.md](apps/web/README.md)                   |
| `packages/shared`   | Contrats et types communs                                | [packages/shared/README.md](packages/shared/README.md)     |
| `prisma`            | Schéma, migrations et seed PostgreSQL                    | [prisma/README.md](prisma/README.md)                       |
| `deploy`            | Services locaux, SFTPGo, Caddy, environnements           | [deploy/README.md](deploy/README.md)                       |
| `tools/fake-camera` | Simulateur de caméra                                     | [tools/fake-camera/README.md](tools/fake-camera/README.md) |
| `docs`              | Documentation de référence                               | [docs/README.md](docs/README.md)                           |
| `.github`           | CI, revues et propriété du code                          | [.github/README.md](.github/README.md)                     |

---

## 5. Équipe et propriété du code

| Membre                 | Périmètre principal                           | Modules                                                          |
| ---------------------- | --------------------------------------------- | ---------------------------------------------------------------- |
| Erika DZEMAZO          | Ingestion, caméras, clients, DevOps           | `cameras`, `clients`, `ingestion`, `deploy`, `tools/fake-camera` |
| Wilfried DJEGUE-TANAWA | Identité et notifications                     | `identity`, `notifications`                                      |
| Lionel YOUASSA         | Portail, vidéos, front-end                    | `web`, `portal`, `video`, `worker/timelapse`                     |
| Yvan TCHAKAM           | Conservation, offres, administration, données | `retention`, `subscriptions`, `admin`, `audit`, `prisma`         |

La propriété fine des fichiers est définie dans [`.github/CODEOWNERS`](.github/CODEOWNERS).

Les responsabilités détaillées et le découpage des stories sont documentés dans
[`docs/organisation.md`](docs/organisation.md).

---

## 6. Prérequis

| Outil          | Version de référence                                                         | Vérification             |
| -------------- | ---------------------------------------------------------------------------- | ------------------------ |
| Node.js        | 22 LTS `22.22.3` recommandé (voir `.nvmrc`), ou 24.15+ accepté par `engines` | `node -v`                |
| npm            | 11 ou supérieur                                                              | `npm -v`                 |
| Git            | Version récente                                                              | `git --version`          |
| Docker Desktop | Version récente, moteur démarré                                              | `docker --version`       |
| Docker Compose | v2 ou supérieur                                                              | `docker compose version` |

Sous Windows, Docker Desktop nécessite WSL 2 et la virtualisation activée dans le BIOS/UEFI.
La configuration détaillée est décrite dans [`docs/environnement.md`](docs/environnement.md).

---

## 7. Démarrage rapide

```bash
git clone https://github.com/Erika049/Projet-HOMNET_CameraFTP.git camera-ftp
cd camera-ftp
cp .env.example .env
npm install
npm run services:up
npx prisma generate
npm run dev
```

Sous PowerShell, remplacer `cp` par `Copy-Item`.

Adresses locales :

| Service                   | Adresse                                                 |
| ------------------------- | ------------------------------------------------------- |
| Front-end                 | http://localhost:5173                                   |
| API et Swagger            | http://localhost:3000 et http://localhost:3000/api/docs |
| Console MinIO             | http://localhost:9001                                   |
| Administration SFTPGo     | http://localhost:8080/web/admin                         |
| Mailpit (e-mails de test) | http://localhost:8025                                   |

Les identifiants de développement sont définis dans `.env.example` et dans
[`deploy/README.md`](deploy/README.md). Ils ne doivent jamais être utilisés en production.

> Le socle est exécutable : l'API expose `GET /api/v1/health` et Swagger sur `/api/docs`,
> le portail Vite répond sur `http://localhost:5173`, et le worker démarre sur Redis. La migration
> vidéo est disponible et les routes vidéo sont documentées dans Swagger. Le seed reste à
> implémenter avec le module d'identité.

---

## 8. Workspaces et gestion des dépendances

Le dépôt utilise les **workspaces npm**. Une seule installation à la racine installe toutes les
applications et garantit des versions identiques sur toutes les machines.

```bash
npm install                                  # installe tout le monorepo
npm install <paquet> -w @camera-ftp/api      # ajoute une dépendance à l'API
npm install -D <paquet> -w @camera-ftp/web   # ajoute une dépendance de développement au front
npm uninstall <paquet> -w @camera-ftp/worker # retire une dépendance du worker
```

Règles obligatoires :

1. **Toujours installer depuis la racine**, jamais depuis `apps/api`, `apps/web` ou
   `apps/worker`.
2. **Toujours committer `package-lock.json`** après une installation. C'est lui qui garantit
   les versions exactes pour toute l'équipe et pour la CI.
3. **Ne jamais supprimer `package-lock.json`** pour résoudre un conflit sans l'accord de la
   référente DevOps.
4. **Ne pas modifier `node_modules` à la main** et ne jamais le committer.
5. **Utiliser `npm ci`** en CI et pour reproduire un environnement propre.
6. La version de référence est Node.js 22.22.3 (`.nvmrc`) ; le champ `engines` accepte
   Node.js 22.22.3+ ou 24.15+ (jusqu'à 24.x).

Les versions des dépendances directes sont épinglées dans chaque `package.json`. Le fichier
`package-lock.json` fige l'arbre complet (direct et transitif).

> **Lockfile.** `package-lock.json` est versionné. Il est généré par `npm install` et doit être
> commité après toute modification des dépendances. La CI utilise `npm ci` dès qu'il est
> présent.

---

## 9. Variables d'environnement et secrets

- Le modèle de configuration est [`.env.example`](.env.example).
- Chaque développeur copie ce fichier en `.env` à la racine.
- Le fichier `.env` est ignoré par Git et ne doit **jamais** être commité.
- Les secrets de production (JWT, WhatsApp, SMS, SMTP, MinIO, SFTPGo) sont fournis par la
  référente DevOps et stockés hors du dépôt.
- En cas de fuite d'un secret : prévenir immédiatement Erika et changer le secret.

---

## 10. Workflow Git

Le détail est dans [`docs/git-workflow.md`](docs/git-workflow.md).

En résumé :

- une branche par story Jira : `feature/PH-xx-description` ou `fix/PH-xx-description` ;
- une pull request par story, relue par un collègue ;
- les commits suivent la convention `type(module): PH-xx description` ;
- `develop` reçoit les pull requests, `main` reçoit `develop` en fin de sprint ;
- rebase quotidien sur `develop`, branches de courte durée ;
- CI obligatoire avant fusion : lint, tests et build ;
- aucune fusion sans relecture, même pour une petite modification.

---

## 11. Documentation

| Document                                                             | Contenu                                                     |
| -------------------------------------------------------------------- | ----------------------------------------------------------- |
| [`docs/README.md`](docs/README.md)                                   | Index de la documentation                                   |
| [`docs/architecture.md`](docs/architecture.md)                       | Architecture, composants, flux et frontières                |
| [`docs/organisation.md`](docs/organisation.md)                       | Équipe, modules, découpage et responsabilités               |
| [`docs/environnement.md`](docs/environnement.md)                     | Installation de Docker, Node.js et dépannage                |
| [`docs/conventions.md`](docs/conventions.md)                         | Conventions de code, nommage, API, erreurs, logs            |
| [`docs/git-workflow.md`](docs/git-workflow.md)                       | Branches, commits, pull requests, revues, conflits          |
| [`docs/security.md`](docs/security.md)                               | Isolation client, OTP, secrets, stockage privé, audit       |
| [`docs/database.md`](docs/database.md)                               | Prisma, migrations, modèle de données, seed                 |
| [`docs/testing.md`](docs/testing.md)                                 | Stratégie de tests et critères de recette REC-001 à REC-026 |
| [`docs/recette/sprint-6-pv.md`](docs/recette/sprint-6-pv.md)         | PV de la recette technique interne du Sprint 6              |
| [`docs/recette/sprint-6-ecarts.md`](docs/recette/sprint-6-ecarts.md) | Écarts et réserves du Sprint 6                              |
| [`docs/decisions/README.md`](docs/decisions/README.md)               | Journal des décisions d'architecture (ADR)                  |
| [`docs/references/README.md`](docs/references/README.md)             | Cahier des charges et documents de référence                |

---

## 12. Règles de contribution

- Lire le README du dossier concerné avant d'écrire du code.
- Respecter le principe du moindre privilège et l'isolation stricte entre clients.
- Ne jamais exposer publiquement une image, une vidéo ou un document exporté.
- Ajouter ou mettre à jour les tests en même temps que le code.
- Documenter toute décision structurante dans `docs/decisions/`.
- Ne pas ajouter de dépendance sans passer par la racine et sans mettre à jour le lockfile.
- Signaler tout écart au cahier des charges dans la liste des écarts et réserves.

---

## 13. Livraison

| Jalon     | Date cible          | Contenu                                             |
| --------- | ------------------- | --------------------------------------------------- |
| Sprint 1  | Fin novembre 2026   | Socle, authentification, ingestion, base de données |
| Sprint 2  | Début décembre 2026 | Portail client, galerie, caméras, offres            |
| Sprint 3  | Mi-décembre 2026    | Vidéos timelapse, conservation, administration      |
| Recette   | 18 décembre 2026    | REC-001 à REC-026 sur le serveur de recette         |
| Livraison | 18 décembre 2026    | Version v1.0 depuis `main`                          |

Le périmètre contractuel reste le cahier des charges v1.2. Toute évolution significative doit
faire l'objet d'une demande de changement validée.
