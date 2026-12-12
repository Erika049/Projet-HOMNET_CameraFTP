# Environnement de développement

## 1. Prérequis

| Outil          | Version                                | Vérification             |
| -------------- | -------------------------------------- | ------------------------ |
| Node.js        | 22 LTS `22.22.3` recommandé, ou 24.15+ | `node -v`                |
| npm            | 11 ou supérieur                        | `npm -v`                 |
| Git            | Version récente                        | `git --version`          |
| Docker Desktop | Moteur démarré                         | `docker --version`       |
| Docker Compose | v2 ou supérieur                        | `docker compose version` |

Configuration matérielle conseillée : 8 Go de RAM minimum, 16 Go conseillés, 15 Go d'espace disque
libre. Les services du projet utilisent environ 1,5 à 2 Go.

## 2. Installation de Node.js

La version de référence est dans `.nvmrc` :

```bash
nvm install 22.22.3
nvm use 22.22.3
```

Sans `nvm`, installer Node.js 22.22.3 depuis le site officiel. Le champ `engines` du
`package.json` racine exige Node.js 22.22.3+ ou 24.15+ ; Node.js 22 reste la version
recommandée et celle utilisée par la CI.

## 3. Installation de Docker

### Windows

1. Vérifier que la virtualisation est activée dans le BIOS/UEFI.
2. Ouvrir PowerShell en administrateur et exécuter `wsl --install`, puis redémarrer.
3. Installer Docker Desktop en conservant l'option WSL 2.
4. Lancer Docker Desktop et attendre l'état `Engine running`.

Limiter la mémoire de Docker si nécessaire :

```ini
[wsl2]
memory=4GB
processors=2
```

Après modification, exécuter `wsl --shutdown` puis relancer Docker Desktop.

### macOS

Installer Docker Desktop en choisissant la version Apple Silicon ou Intel, puis attendre
`Engine running`.

### Linux

Installer Docker Engine et le plugin Compose, ajouter l'utilisateur au groupe `docker`, puis
se reconnecter :

```bash
sudo usermod -aG docker $USER
```

## 4. Installation du projet

```bash
git clone https://github.com/Erika049/Projet-HOMNET_CameraFTP.git camera-ftp
cd camera-ftp
cp .env.example .env
npm install
npm run services:up
npx prisma generate
npm run prisma:migrate
npm run seed
npm run dev
```

Remplacer `cp` par `Copy-Item` sous PowerShell. En développement, `OTP_DEBUG=true` expose le code
OTP dans la réponse d’authentification et dans la console.

## 5. Comptes de démonstration

| Compte                  | Mot de passe | Profil                         |
| ----------------------- | ------------ | ------------------------------ |
| `awa.kamga`             | `Demo123!`   | Client                         |
| `awa.kamga.temporaire`  | `Demo123!`   | Client, changement obligatoire |
| `admin@cameraftp.local` | `Demo123!`   | Super-administrateur           |

Le seed est idempotent et peut être rejoué après `npm run services:reset`.

## 6. Services locaux

| Service   | Adresse                         | Identifiants de développement    |
| --------- | ------------------------------- | -------------------------------- |
| Front-end | http://localhost:5173           | Comptes du seed                  |
| API       | http://localhost:3000           | -                                |
| Swagger   | http://localhost:3000/api/docs  | -                                |
| MinIO     | http://localhost:9001           | `cameraftp` / `cameraftp-secret` |
| SFTPGo    | http://localhost:8080/web/admin | `admin` / `admin`                |
| Mailpit   | http://localhost:8025           | -                                |

Les ports de référence sont ceux de `deploy/docker-compose.dev.yml`.

## 7. Commandes utiles

```bash
npm run services:up        # démarrer les services
npm run services:down      # arrêter les services
npm run services:reset     # arrêter et effacer les données locales
npm run services:logs      # suivre les journaux
npm run prisma:generate    # générer le client Prisma
npm run prisma:migrate     # créer ou appliquer une migration
npm run prisma:studio      # ouvrir Prisma Studio
npm run seed               # charger les données de test
npm run fake-camera        # lancer le simulateur de caméra
npm run format             # formater le dépôt avec Prettier
npm run format:check       # vérifier le formatage
```

## 8. Développement sans caméra

Le simulateur `tools/fake-camera` génère des images horodatées et les envoie à SFTPGo. Il permet
de tester la réception, la galerie et les timelapses sans matériel.

En développement :

- les OTP sont affichés dans la console de l'API ;
- les e-mails arrivent dans Mailpit ;
- les fournisseurs WhatsApp et SMS sont simulés ;
- le simulateur peut produire des fichiers invalides pour tester les rejets.

## 9. Dépannage

| Symptôme                              | Cause probable                                   | Solution                                             |
| ------------------------------------- | ------------------------------------------------ | ---------------------------------------------------- |
| `port is already allocated`           | Un autre logiciel occupe le port                 | Identifier le processus et l'arrêter                 |
| Docker ne démarre pas sous Windows    | WSL 2 incomplet ou virtualisation désactivée     | `wsl --update`, vérifier le BIOS                     |
| `permission denied` sur `docker.sock` | Utilisateur absent du groupe `docker`            | `sudo usermod -aG docker $USER`                      |
| Machine lente                         | Mémoire Docker trop élevée                       | Limiter à 4 Go, arrêter les services inutiles        |
| La fausse caméra ne se connecte pas   | SFTPGo arrêté ou pare-feu                        | Vérifier SFTPGo et les ports 2121, 2022, 50000-50009 |
| Données incohérentes après migration  | Base locale désynchronisée                       | `npm run services:reset`, puis migration et seed     |
| `npm ci` échoue                       | Lockfile absent ou désynchronisé                 | `npm install` depuis la racine, commit du lockfile   |
| Premier `npm install` très long       | Téléchargement initial de toutes les dépendances | Laisser terminer, puis committer `package-lock.json` |

## 10. Serveur de recette

Chaque pull request fusionnée dans `develop` est déployée automatiquement sur le serveur de
recette. C'est l'environnement de référence pour vérifier que l'API, le worker, le front-end et
la caméra Hikvision fonctionnent ensemble.
