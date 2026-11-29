# Guide de l'équipe – Git, tests en local et façon de travailler

Ce guide explique **comment chacun développe et teste sa partie sur sa machine**, **comment le code est mis en commun** sur GitHub, et **les règles que toute l'équipe suit**. À lire en entier une première fois, puis à garder sous la main.

| Membre | Rôle | Domaine (epic Jira) |
|---|---|---|
| Erika DZEMAZO | Dév. 1 – référente DevOps | Caméras, réception des images, infrastructure (PH-1) |
| Wilfried DJEGUE-TANAWA | Dév. 2 – référent sécurité | Comptes, authentification, sécurité, notifications (PH-2) |
| Lionel YOUASSA | Dév. 3 – référent front-end / UX | Portail client, vidéos timelapse (PH-3) |
| Yvan TCHAKAM | Dév. 4 – référent règles métier | Administration, conservation, abonnements (PH-4) |

Jira : projet **PH – Projet HOMNET** · Sprints d'une semaine, du 18 novembre au 18 décembre 2026.

---

## Sommaire

1. [Le principe en bref](#1-le-principe-en-bref)
2. [Installer son poste (une seule fois)](#2-installer-son-poste-une-seule-fois)
3. [Lancer la plateforme en local](#3-lancer-la-plateforme-en-local)
4. [Tester sa partie sans attendre les autres](#4-tester-sa-partie-sans-attendre-les-autres)
5. [Les branches](#5-les-branches)
6. [Le travail au quotidien, pas à pas](#6-le-travail-au-quotidien-pas-à-pas)
7. [Commits, pull requests et relecture](#7-commits-pull-requests-et-relecture)
8. [Où l'on teste l'ensemble : recette et livraison](#8-où-lon-teste-lensemble--recette-et-livraison)
9. [Éviter et résoudre les conflits](#9-éviter-et-résoudre-les-conflits)
10. [Définition de « terminé »](#10-définition-de--terminé-)
11. [Configuration GitHub du dépôt](#11-configuration-github-du-dépôt)
12. [Aide-mémoire et questions fréquentes](#12-aide-mémoire-et-questions-fréquentes)

---

## 1. Le principe en bref

- **Un seul dépôt** contient tout : back-end (`apps/api`), tâches de fond (`apps/worker`), front-end (`apps/web`), types partagés (`packages/shared`), base de données (`prisma/`) et déploiement (`deploy/`).
- **Pas de branche par personne.** On crée **une branche par story Jira** (`feature/PH-17-galerie`), qui vit **un à deux jours** au plus.
- Une story qui touche le back-end **et** le front-end part dans **la même branche et la même pull request**.
- Chacun teste **sur sa machine** avec toute la plateforme lancée en local (Docker), des données de test communes et des simulateurs (fausse caméra, OTP affiché dans la console).
- Le code est mis en commun **tous les jours** par pull request vers `develop`, après la CI et la relecture d'un collègue.
- `develop` est déployé sur le **serveur de recette**, où l'on teste l'ensemble. À la fin de chaque sprint, `develop` est fusionné dans `main`.

> **Pourquoi pas une branche par personne ?** Si chacun travaille trois semaines dans son coin, tout est mis en commun à la fin : conflits partout, API et écrans qui ne correspondent pas, et plus de temps pour corriger. Avec des branches courtes, les problèmes apparaissent quand ils sont encore petits.

```
main      ●───────────────────────●────────────────────────●   (livraisons : v0.1, v0.2…)
           \                     /                        /
develop     ●──●──●──●──●──●──●──●──●──●──●──●──●──●──●──●     (intégration, déployé en recette)
               \  /  \  /     \    /
feature/PH-…    ●●    ●●       ●●●                              (une branche par story, 1–2 jours)
```

---

## 2. Installer son poste (une seule fois)

### Logiciels

| Outil | Version | Vérifier |
|---|---|---|
| Git | récent | `git --version` |
| Node.js | 22 LTS | `node -v` |
| Docker Desktop (ou Docker Engine + Compose) | récent | `docker compose version` |
| VS Code (recommandé) | – | extensions : ESLint, Prettier, Prisma, Docker |

### Installer Docker (obligatoire pour chacun)

Tout le monde a besoin de Docker : il lance PostgreSQL, Redis, MinIO, SFTPGo et Mailpit, sans lesquels l'API et le front-end ne fonctionnent pas. Le code de l'équipe (API, worker, front-end) tourne, lui, directement avec Node.js.

**Poste minimum :** 8 Go de RAM (16 conseillés), 15 Go de disque libre, virtualisation activée dans le BIOS (Intel VT-x / AMD-V).

| Système | Installation |
|---|---|
| Windows 10/11 | Activer la virtualisation · PowerShell (admin) : `wsl --install` puis redémarrer · installer **Docker Desktop** (option « WSL 2 ») · attendre « Engine running » |
| macOS | Installer **Docker Desktop** (version « Apple Silicon » ou « Intel ») · attendre « Engine running » |
| Linux | `curl -fsSL https://get.docker.com \| sh` · `sudo usermod -aG docker $USER` · se reconnecter |

Réglages conseillés : 4 Go de mémoire pour Docker (macOS : *Settings → Resources* ; Windows : fichier `%USERPROFILE%\.wslconfig` avec `[wsl2]` / `memory=4GB`, puis `wsl --shutdown`).

```bash
docker --version
docker compose version
docker run --rm hello-world      # doit afficher « Hello from Docker! »
```

En cas de « port is already allocated » (5432, 6379, 8080, 9000…), un autre logiciel utilise le port : le trouver avec `netstat -ano | findstr :5432` (Windows) ou `lsof -i :5432` (macOS / Linux) et l'arrêter. Le détail des problèmes fréquents est dans le guide Word `docs/Camera_FTP_Guide_Git.docx` (section 3.1).

### Configurer Git

```bash
git config --global user.name "Prénom Nom"
git config --global user.email "email-du-compte-github"
git config --global pull.rebase true          # git pull rebase au lieu de créer des commits de fusion
git config --global fetch.prune true          # nettoie les branches distantes supprimées
git config --global init.defaultBranch main
git config --global core.autocrlf input       # Windows : évite les problèmes de fins de ligne
```

Pour se connecter à GitHub, le plus simple est la **clé SSH** :

```bash
ssh-keygen -t ed25519 -C "email-du-compte-github"
# puis copier le contenu de ~/.ssh/id_ed25519.pub dans GitHub > Settings > SSH and GPG keys
ssh -T git@github.com        # doit afficher "Hi <votre-login>!"
```

### Récupérer le projet

```bash
git clone git@github.com:Erika049/Projet-HOMNET_CameraFTP.git camera-ftp
cd camera-ftp
cp .env.example .env
npm install
```

---

## 3. Lancer la plateforme en local

### 3.1 Les services (Docker)

```bash
npm run services:up        # = docker compose -f deploy/docker-compose.dev.yml up -d
docker compose -f deploy/docker-compose.dev.yml ps    # tout doit être "running" / "healthy"
```

| Service | Adresse locale | Identifiants (dev) | Sert à |
|---|---|---|---|
| PostgreSQL | `localhost:5432` | `cameraftp` / `cameraftp` | base de données |
| Redis | `localhost:6379` | – | files de tâches, OTP |
| MinIO – API S3 | `localhost:9000` | `cameraftp` / `cameraftp-secret` | stockage des images et vidéos |
| MinIO – console | http://localhost:9001 | idem | voir les fichiers stockés |
| SFTPGo – admin | http://localhost:8080/web/admin | `admin` / `admin` | comptes caméra |
| SFTPGo – SFTP | `localhost:2022` | compte de la caméra | réception des images |
| SFTPGo – FTP/FTPS | `localhost:2121` | compte de la caméra | réception des images |
| Mailpit | http://localhost:8025 | – | voir les e-mails envoyés |

Arrêter : `npm run services:down` (données gardées) · Tout effacer et repartir de zéro : `npm run services:reset`.

### 3.2 L'application

Une fois le squelette créé (story **OPS-01**), les commandes seront :

```bash
npx prisma migrate dev     # crée / met à jour les tables
npm run seed               # données de test communes (voir 4.1)
npm run dev                # API (http://localhost:3000) + worker + front-end (http://localhost:5173)
```

La documentation de l'API (Swagger) sera disponible sur http://localhost:3000/api/docs.

> Seuls les **services** tournent dans Docker. L'API, le worker et le front-end tournent avec `npm run dev`, pour bénéficier du rechargement automatique quand on modifie le code.

---

## 4. Tester sa partie sans attendre les autres

### 4.1 Des données de test communes (seed)

Le script `npm run seed` crée **les mêmes données chez tout le monde**, pour que l'on parle tous des mêmes clients et caméras :

- un super-administrateur, un administrateur, un opérateur support ;
- deux clients (`client-standard`, `client-premium`) avec leurs offres ;
- des caméras pour chaque client, avec leur compte de transfert dans SFTPGo.

Les identifiants sont listés en tête du fichier de seed. Toute personne qui ajoute une entité utile aux autres l'ajoute au seed.

### 4.2 La fausse caméra

Pas besoin de la caméra Hikvision pour tester la réception, la galerie ou les timelapses : `tools/fake-camera` envoie une image horodatée à intervalle régulier, comme une vraie caméra.

```bash
# 1. Créer le compte de la caméra dans SFTPGo (http://localhost:8080/web/admin > Users > Add),
#    ou utiliser un compte créé par le seed.
# 2. Lancer la fausse caméra :
npm run fake-camera -- --user cam-demo-01 --password Demo123!                       # SFTP, 1 image / 3 s
npm run fake-camera -- --protocol ftp --port 2121 --user cam-demo-01 --password Demo123!
npm run fake-camera -- --user cam-demo-01 --password Demo123! --interval 1 --width 1280 --height 720   # simule Premium
npm run fake-camera -- --user cam-demo-01 --password Demo123! --invalid             # 1 fichier sur 5 invalide (test de rejet)
npm run fake-camera -- --dry-run --count 5                                          # sans serveur : écrit dans tools/fake-camera/out/
```

L'heure est imprimée sur chaque image : un timelapse généré ensuite montre une horloge qui défile, ce qui permet de vérifier l'ordre et la cadence d'un coup d'œil. `Ctrl+C` pour arrêter.

### 4.3 OTP, WhatsApp, SMS et e-mails

En développement (`WHATSAPP_PROVIDER=mock`, `SMS_PROVIDER=mock` dans `.env`) :

- le **code OTP** et les messages WhatsApp / SMS sont **affichés dans la console de l'API** au lieu d'être envoyés ;
- les **e-mails** arrivent dans **Mailpit** : http://localhost:8025.

On ne branche les vrais fournisseurs qu'en recette, une fois choisis avec HOMNET (ticket Q-06).

### 4.4 Quand la partie d'un collègue n'est pas encore prête

1. Se mettre d'accord **d'abord** sur le format des données : types dans `packages/shared` et routes décrites dans le Swagger.
2. Côté front-end, simuler la réponse de l'API en attendant (données fictives dans un service, ou un mock).
3. Côté back-end, écrire une version minimale du service attendu (même interface, réponse fixe).
4. Remplacer la simulation par le vrai code dès que la story du collègue est fusionnée dans `develop`.

Exemples : Lionel peut construire le tableau de bord client (POR-02) avant qu'Yvan ait fini les offres (ABO-01). Yvan peut écrire le moteur de conservation (CON-01) avec des images créées par la fausse caméra.

### 4.5 Tests automatiques

```bash
npm test               # tous les tests
npm test -w apps/api   # seulement ceux de l'API
npm run lint           # vérification du style et des erreurs courantes
```

Chaque story est livrée **avec ses tests** : tests unitaires de la logique métier (règles de conservation, OTP, contrôle des fichiers…) et, si possible, un test d'intégration de la route d'API. Les scénarios de bout en bout (Playwright) reprennent les critères de recette REC-001 à REC-026.

---

## 5. Les branches

| Branche | Rôle | Qui pousse dedans |
|---|---|---|
| `main` | Version livrée à HOMNET | **Personne directement.** Uniquement par PR depuis `develop`, à la fin d'un sprint |
| `develop` | Code intégré de toute l'équipe, déployé en recette | **Personne directement.** Uniquement par PR |
| `feature/PH-<n>-<description>` | Une story Jira | La personne assignée |
| `fix/PH-<n>-<description>` | Correction d'un bug trouvé en recette | La personne assignée |
| `hotfix/<description>` | Correction urgente sur `main` | Après accord de l'équipe |

**Nommage** : clé Jira obligatoire, description courte en minuscules avec des tirets.

```
feature/PH-8-compte-transfert-camera
feature/PH-17-galerie-chronologique
fix/PH-25-fichier-incomplet-accepte
```

La clé `PH-xx` dans le nom de branche, les commits et le titre de PR permet à Jira d'afficher automatiquement le code lié à chaque ticket.

---

## 6. Le travail au quotidien, pas à pas

```bash
# 1. Prendre une story dans Jira, la passer « En cours »

# 2. Partir d'un develop à jour
git switch develop
git pull

# 3. Créer la branche de la story
git switch -c feature/PH-17-galerie-chronologique

# 4. Coder, tester, commiter souvent (voir section 7)
git add .
git commit -m "feat(portal): PH-17 galerie chronologique des images"

# 5. Au moins une fois par jour : récupérer le travail des autres
git fetch origin
git rebase origin/develop
#    En cas de conflit : corriger les fichiers, puis
#    git add <fichier> && git rebase --continue

# 6. Pousser la branche
git push -u origin feature/PH-17-galerie-chronologique
#    Après un rebase, la branche a été réécrite : pousser avec
#    git push --force-with-lease          (jamais --force tout court)

# 7. Ouvrir une Pull Request vers develop sur GitHub, remplir le modèle,
#    passer la story Jira « En revue »

# 8. Après approbation et CI verte : « Squash and merge », supprimer la branche,
#    passer la story « Terminé »
git switch develop && git pull
git branch -d feature/PH-17-galerie-chronologique
```

**Règles d'or**

- Une branche = une story. Si la story est trop grosse pour 2 jours, la découper en plusieurs PR.
- Ne jamais pousser directement sur `develop` ou `main` (c'est de toute façon bloqué).
- Ne jamais réécrire l'historique de `develop` ou `main`.
- `--force-with-lease` uniquement sur **sa propre** branche de story.
- Ne jamais commiter `.env`, des mots de passe, des clés d'API ou des images de vraies caméras.

---

## 7. Commits, pull requests et relecture

### Messages de commit

Format : `type(domaine): PH-<n> description courte`

| Type | Quand |
|---|---|
| `feat` | nouvelle fonctionnalité |
| `fix` | correction de bug |
| `test` | ajout ou modification de tests |
| `refactor` | réorganisation sans changement de comportement |
| `docs` | documentation |
| `chore` | configuration, dépendances, CI |

Domaines : `cameras`, `ingestion`, `identity`, `notifications`, `portal`, `video`, `retention`, `subscriptions`, `admin`, `web`, `deploy`, `shared`.

```
feat(cameras): PH-8 génération du compte de transfert SFTPGo
fix(identity): PH-27 l'OTP expiré était encore accepté
test(retention): PH-35 règles J7 / J37 du moteur de conservation
```

### Pull requests

- Cible : **`develop`**. Titre : `PH-17 Galerie chronologique et visionneuse`.
- Remplir le modèle (story, ce qui a été fait, comment tester, captures pour le front-end, cases à cocher).
- PR **petite** : idéalement moins de 400 lignes modifiées. Plus facile à relire, moins de conflits.
- La CI (lint, tests, build) doit être **verte**.
- Au moins **1 approbation** d'un autre membre. GitHub propose automatiquement le bon relecteur grâce à `.github/CODEOWNERS`.
- Fusion par **« Squash and merge »** : un seul commit propre par story dans `develop`.

### Relecture

- Relire dans la journée : une PR qui attend bloque son auteur.
- Le relecteur récupère la branche et la teste en local si la PR touche un parcours utilisateur :
  ```bash
  git fetch origin && git switch feature/PH-17-galerie-chronologique
  ```
- Commentaires bienveillants et concrets ; « Approve » quand c'est bon, « Request changes » s'il y a un vrai problème.
- Points à vérifier en priorité : **isolation des données entre clients**, droits par rôle, gestion des erreurs, absence de secrets, tests présents.

---

## 8. Où l'on teste l'ensemble : recette et livraison

| Environnement | Contenu | Usage |
|---|---|---|
| Local | la branche de chacun | développer et tester sa story |
| **Recette** | `develop`, déployé automatiquement à chaque fusion | tester les 4 parties ensemble, avec la vraie caméra Hikvision 2 MP |
| Production | `main` | version livrée à HOMNET |

**Fin de sprint** (dernier jour du sprint) :

1. Vérifier en recette que les stories du sprint fonctionnent ensemble.
2. Ouvrir une PR `develop` → `main`, titre `Livraison Sprint N`.
3. Après fusion, créer une étiquette de version :
   ```bash
   git switch main && git pull
   git tag -a v0.1 -m "Sprint 1 – Socles"
   git push origin v0.1
   ```
4. Clôturer le sprint dans Jira.

Versions prévues : `v0.1` (Sprint 1), `v0.2` (Sprint 2), `v0.3` (Sprint 3), `v1.0` (livraison du 18 décembre).

---

## 9. Éviter et résoudre les conflits

### Les bonnes habitudes

- `git rebase origin/develop` **tous les jours**, et juste avant d'ouvrir la PR.
- Chacun travaille surtout dans **son** module (voir `CODEOWNERS`).
- Prévenir l'équipe avant de modifier un fichier partagé (configuration, `packages/shared`, schéma Prisma).

### Le schéma de base de données (`prisma/schema.prisma`)

C'est le fichier le plus partagé. Règles :

1. Toujours faire `git rebase origin/develop` **avant** de créer une migration.
2. **Une seule migration par PR**, avec un nom explicite : `npx prisma migrate dev --name ajout_table_videos`.
3. **Yvan relit** tout changement de schéma (règle automatique dans `CODEOWNERS`).
4. Si deux migrations entrent en conflit : supprimer **sa** migration locale non fusionnée, faire le rebase, puis la recréer.

### `package-lock.json`

Ne jamais le corriger à la main. En cas de conflit :

```bash
git checkout --ours package-lock.json     # pendant un rebase, "ours" = la version de develop
npm install                               # ajoute vos dépendances à partir des package.json fusionnés
git add package-lock.json
git rebase --continue
```

### Je suis perdu·e pendant un rebase

```bash
git rebase --abort     # revient exactement à l'état d'avant le rebase
```

Puis demander de l'aide à l'équipe, sans hésiter.

---

## 10. Définition de « terminé »

Une story passe à « Terminé » dans Jira seulement si :

- [ ] le code est fusionné dans `develop` via une PR approuvée ;
- [ ] la CI est verte ;
- [ ] les tests de la story sont écrits et passent ;
- [ ] les critères de la story (et le critère de recette REC-xxx lié) sont vérifiés en recette ;
- [ ] la documentation est à jour (Swagger, README, ce guide si besoin) ;
- [ ] aucun secret n'a été commité.

---

## 11. Configuration GitHub du dépôt

*À faire une fois par la personne qui administre le dépôt (Erika, référente DevOps).*

1. **Collaborateurs** : *Settings → Collaborators* → inviter les 3 autres membres avec le rôle **Write**.
2. **Branche `develop`** : la créer depuis `main`, puis *Settings → General → Default branch* → `develop`.
3. **Protection de `main` et `develop`** : *Settings → Rules → Rulesets → New branch ruleset* (ou *Settings → Branches → Add rule*) :
   - *Require a pull request before merging*, avec **1 approbation** ;
   - *Require review from Code Owners* ;
   - *Require status checks to pass* → cocher **Lint, tests et build** ;
   - *Block force pushes* et *Restrict deletions*.
4. **Fusions** : *Settings → General → Pull Requests* → n'autoriser que **Squash merging**, cocher *Automatically delete head branches*.
5. **CODEOWNERS** : remplacer `@GITHUB_ERIKA`, `@GITHUB_WILFRIED`, `@GITHUB_LIONEL`, `@GITHUB_YVAN` dans `.github/CODEOWNERS` par les identifiants GitHub réels.
6. **Jira** : installer l'application **GitHub for Jira** (Atlassian Marketplace, gratuite) et connecter le dépôt. Les branches, commits et PR contenant `PH-xx` apparaissent alors dans les tickets.
7. **Secrets de déploiement** (plus tard, OPS-01) : *Settings → Secrets and variables → Actions* → `RECETTE_HOST`, `RECETTE_USER`, `RECETTE_SSH_KEY`, puis décommenter le job de déploiement dans `.github/workflows/ci.yml`.

---

## 12. Aide-mémoire et questions fréquentes

### Commandes les plus utiles

| Je veux… | Commande |
|---|---|
| démarrer les services | `npm run services:up` |
| tout remettre à zéro | `npm run services:reset` puis `npx prisma migrate dev && npm run seed` |
| commencer une story | `git switch develop && git pull && git switch -c feature/PH-xx-description` |
| récupérer le travail des autres | `git fetch origin && git rebase origin/develop` |
| voir où j'en suis | `git status` · `git log --oneline --graph -15` |
| annuler mes modifications non commitées d'un fichier | `git restore <fichier>` |
| mettre de côté un travail en cours | `git stash` … puis `git stash pop` |
| modifier mon dernier commit (pas encore poussé) | `git commit --amend` |
| tester la PR d'un collègue | `git fetch origin && git switch <sa-branche>` |

### Questions fréquentes

**Je dois modifier un fichier du domaine de quelqu'un d'autre.**
C'est possible : prévenir la personne, faire une petite PR, et la mettre en relectrice.

**Ma story dépend d'une story pas encore terminée.**
Simuler la partie manquante (section 4.4) et le noter dans la PR. Ne pas attendre.

**La CI échoue alors que tout marche chez moi.**
Lancer `npm ci && npm run lint && npm test && npm run build` en local : ce sont exactement les étapes de la CI. Vérifier aussi qu'aucun fichier nécessaire n'est ignoré par `.gitignore`.

**J'ai commité un secret par erreur.**
Prévenir l'équipe immédiatement, **changer le secret** (il doit être considéré comme compromis), puis le retirer du code. Supprimer le commit ne suffit pas.

**Les ports 5432, 6379, 8080… sont déjà utilisés sur ma machine.**
Arrêter le logiciel qui les utilise (un PostgreSQL installé localement, par exemple), ou changer le port de gauche dans `deploy/docker-compose.dev.yml` **et** la valeur correspondante dans votre `.env` (sans commiter ce changement de port).
