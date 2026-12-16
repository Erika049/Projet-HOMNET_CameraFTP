# Portail Web Camera FTP

Interface React du portail client et de la console d'administration.

## État actuel

Les Sprints 1 à 5 de la partie portail client sont implémentés en mode démonstration :

- **POR-01** : socle front-end, thème Mantine, layout client, navigation, composants communs.
- **POR-02** : tableau de bord avec salutation, alerte de caméra hors ligne, synthèse
  (caméras, images, stockage, vidéos), tableau des caméras, offre et dernières images.
- **POR-03** : liste des caméras avec recherche et filtres par état.
- **POR-04** : galerie chronologique par caméra et période, filtres temporels,
  pagination, visionneuse grand format avec navigation précédente/suivante et informations.
- **POR-05** : filtres avancés avec période personnalisée, contrôle de la rétention,
  bornes de dates et indication du fuseau horaire.
- **POR-06** : sélection multiple d'images, téléchargement individuel et groupé,
  archive ZIP de démonstration et limite de 50 images par lot.
- **POR-08** : page « Mon offre » avec quotas, conservation et détails de la formule.
- **VID-01** : formulaire de nouvelle vidéo timelapse avec caméra, période, cadence,
  aperçu des images disponibles, détection des doublons et prise en compte des limites
  de l'offre. La demande créée apparaît au statut « En attente ».
- **VID-02** : bibliothèque vidéo avec suivi de progression, statuts, avertissements,
  filtres par statut et caméra, compteurs de l'offre et période de génération.
- **VID-03** : moteur de génération timelapse avec gestion des périodes sans image,
  des images manquantes, des demandes trop longues et de la nouvelle tentative.
- **VID-04** : lecture des vidéos, téléchargement, suppression confirmée et régénération
  préremplie depuis la bibliothèque, y compris pour une plage de nuit traversant minuit.
- **VID-05** : affichage des quotas de vidéos et de générations simultanées de l'offre.
- **VID-06** : prise en charge des cadences 5, 10, 15 et 25 images par seconde.
- **POR-07** : demandes d'export d'archives et protection des preuves, avec suivi du
  statut, période concernée, motif, téléchargement d'un export prêt et renouvellement
  d'une protection active.
- Écrans d'authentification : connexion, code de vérification, mot de passe oublié,
  réinitialisation par lien et changement obligatoire du mot de passe temporaire.

## Démarrage

```bash
npm install
npm run dev -w @camera-ftp/web
```

Le portail est disponible sur `http://localhost:5173`.

## Mode démonstration

`VITE_USE_MOCKS=true` (dans le `.env` à la racine du monorepo) remplace les données de
l'espace client par des données simulées. L'authentification n'est jamais simulée : la
connexion passe toujours par l'API (`/api/v1/auth`), avec les comptes de développement
(`admin`, `support`, `client-demo`) et le code OTP affiché dans le bandeau orange. Laisser
`VITE_USE_MOCKS=false` pour travailler sur les vraies données.

Les données simulées couvrent le client **BTP Ndjock / Awa Kamga**, quatre caméras et
l'offre **Premium** (7 + 30 jours de conservation, 10 caméras, 50 vidéos et 2 générations
simultanées). La galerie génère un jeu d'images déterministe sur 30 jours, avec une image
toutes les 3 secondes, une rétention de 37 jours et une pagination de 24 images. Les visuels
sont des scènes SVG simulées en attendant les URLs signées de l'API. Les téléchargements de
démonstration produisent des SVG ou une archive ZIP contenant un manifeste. Sept vidéos
simulées couvrent les principaux statuts, dont une génération en cours. Une nouvelle
génération simulée est finalisée et rendue téléchargeable à l'actualisation suivante. La lecture utilise
une vidéo de démonstration CC0 (`public/demo-timelapse.mp4`) tant que l'API ne fournit pas
d'URL signée ; le téléchargement mock réutilise ce fichier MP4. Deux demandes d'export
dont une prête et une protection active sont également simulées ; l'export prêt produit
une archive ZIP de démonstration contenant un manifeste.

## Pile

- React et TypeScript.
- Vite pour le développement et le build.
- Mantine pour les composants et le thème.
- React Router pour la navigation.
- TanStack Query pour les appels API, le cache et les états de chargement.
- Vitest et Testing Library pour les tests.

## Structure

```text
apps/web/
├── src/
│   ├── components/   composants réutilisables (layout, feedback, icônes)
│   ├── features/     logique par domaine (auth, portal)
│   ├── lib/          client API et formatage
│   ├── pages/        écrans assemblés
│   ├── routes/       définition des routes et protections
│   ├── styles/       thème et styles globaux
│   └── test/         setup Vitest et helpers de rendu
├── public/           logo HOMNET
├── vite.config.ts
├── tsconfig.json
└── package.json
```

## Routes

### Authentification (commune à tous les profils)

Clients, support et administrateurs utilisent les mêmes écrans et les mêmes adresses
(`AUTH_ROUTES` dans `src/lib/session.ts`). Après le code OTP, chaque profil rejoint son
espace : `/` pour un client, `/admin/...` pour HOMNET.

- `/connexion` : identifiant et mot de passe, puis code WhatsApp ou SMS.
- `/mot-de-passe-oublie` : demande de réinitialisation.
- `/reinitialiser-mot-de-passe?token=...` : nouveau mot de passe via le lien reçu.
- `/changer-mot-de-passe` : remplacement d'un mot de passe temporaire ou changement volontaire.

Les anciennes adresses (`/login`, `/otp`, `/admin/connexion`, `/changement-mot-de-passe`…)
redirigent vers ces écrans.

### Client (protégé)

- `/` : tableau de bord.
- `/cameras` : liste des caméras.
- `/galerie` : galerie des images par caméra et période.
- `/videos` : bibliothèque et suivi des vidéos timelapse.
- `/videos/nouvelle` : formulaire de génération d'une vidéo timelapse.
- `/notifications` (client) et `/admin/notifications` (console) : page ouverte par la cloche,
  qui affiche le nombre de notifications non lues ; filtre « Non lues », « Marquer comme lue »,
  « Tout marquer comme lu ».
- `/exports` : demandes d'export et protection des preuves.
- `/offre` : offre et quotas.

## Principes d'implémentation

- Aucun composant ne contacte l'API directement : passer par un hook de `features/` ou `lib/`.
- Le client API centralise l'URL de base, les erreurs et les appels.
- Les données serveur sont gérées par TanStack Query. Pas de duplication dans un store global.
- Aucun jeton sensible n'est stocké dans `localStorage`. Les sessions reposeront sur des cookies
  `httpOnly`.
- Les routes client (`RequireClient`) et console (`RequireStaff`) partagent la même session (`src/routes/guards.tsx`) : sans session, retour à `/connexion` ; mot de passe temporaire, passage obligé par `/changer-mot-de-passe` ; chaque profil est renvoyé vers son espace.
- L'interface est en français.
- Les erreurs affichées sont compréhensibles par un utilisateur non technique.
- Les images seront chargées via l'API avec des URLs signées, jamais depuis un bucket public.

## Tests et vérifications

```bash
npm run typecheck -w @camera-ftp/web
npm test -w @camera-ftp/web
npm run build -w @camera-ftp/web
```

Les tests couvrent le formatage, les règles de mot de passe, la liste des caméras, la page
offre, le tableau de bord, la galerie (filtres, ouverture de la visionneuse, navigation,
pagination, sélection et téléchargement), le formulaire de nouvelle vidéo (aperçu, doublon,
images manquantes signalées sans blocage, régénération et création d'une demande en attente),
la bibliothèque vidéo (statuts,
progression, quotas, lecture, téléchargement, suppression et régénération), les exports et
protections (création d'une demande, téléchargement d'un export prêt, renouvellement) et
le parcours connexion → OTP → tableau de bord.

## Points à confirmer

- La spécification d'authentification indique un code de vérification valable **10 minutes**,
  alors que le cahier des charges et `.env.example` indiquent **5 minutes**. Le front utilise
  10 minutes en attendant l'arbitrage.
- Le nombre de tentatives OTP est fixé à 5 et le renvoi à 60 secondes côté interface ; le
  backend devra exposer ces valeurs.
- Les endpoints `/portal/profile`, `/portal/cameras`, `/portal/summary`, `/portal/offer`,
  `/portal/images`, `/portal/images/download`, `/portal/videos`,
  `/portal/videos/preview`, `/portal/videos/:id`, `/portal/videos/:id/download`,
  `/portal/exports`, `/portal/protections` et `/portal/protections/:id/renew` sont
  provisoires et devront être alignés avec l'API NestJS.
- Le téléchargement réel utilise un lien signé valable 5 minutes ; les archives ZIP d'images
  et d'export sont actuellement produites côté navigateur uniquement en mode démonstration.
  Le téléchargement d'un export prêt s'appuie sur `downloadUrl` fourni par
  `/portal/exports`. La lecture et le téléchargement des vidéos utilisent un fichier MP4 de
  démonstration CC0 en attendant les URLs signées de l'API.

## Documentation liée

- [Conventions](../../docs/conventions.md)
- [Sécurité](../../docs/security.md)
- [Tests](../../docs/testing.md)
