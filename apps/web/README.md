# Portail Web Camera FTP

Interface React du portail client et de la console d'administration.

## État actuel

Les Sprints 1 et 2 de la partie portail client sont implémentés en mode démonstration :

- **POR-01** : socle front-end, thème Mantine, layout client, navigation, composants communs.
- **POR-02** : tableau de bord avec salutation, alerte de caméra hors ligne, synthèse
  (caméras, images, stockage, vidéos), tableau des caméras, offre et dernières images.
- **POR-03** : liste des caméras avec recherche et filtres par état.
- **POR-04** : galerie chronologique par caméra et période, filtres temporels de base,
  pagination, visionneuse grand format avec navigation précédente/suivante et informations.
- **POR-08** : page « Mon offre » avec quotas, conservation et détails de la formule.
- Écrans d'authentification : connexion, code de vérification, mot de passe oublié,
  réinitialisation par lien et changement obligatoire du mot de passe temporaire.

Les écrans Vidéos, Nouvelle vidéo et Exports sont présents sous forme d'écrans d'attente
et seront implémentés dans les prochains sprints (POR-05 à POR-07, VID-01 à VID-06).
Le téléchargement des images et les filtres avancés seront ajoutés avec POR-05 et POR-06.

## Démarrage

```bash
npm install
npm run dev -w @camera-ftp/web
```

Le portail est disponible sur `http://localhost:5173`.

## Mode démonstration

Le portail utilise des données simulées par défaut. Pour brancher l'API réelle, définir
`VITE_USE_MOCKS=false` et `VITE_API_URL` dans le `.env` à la racine du monorepo.

Compte de démonstration :

- Identifiant : `awa.kamga` (ou tout autre identifiant non vide).
- Mot de passe : n'importe quelle valeur non vide.
- Code de vérification : `123456`.
- Pour tester le changement obligatoire : identifiant `awa.kamga.temporaire`.

Les données simulées couvrent le client **BTP Ndjock / Awa Kamga**, quatre caméras et
l'offre **Premium** (7 + 30 jours de conservation, 10 caméras). La galerie génère un jeu
d'images déterministe sur 30 jours, avec une image toutes les 3 secondes, une rétention
de 37 jours et une pagination de 24 images. Les visuels sont des scènes SVG simulées en
attendant les URLs signées de l'API.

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

### Public

- `/login` : connexion.
- `/otp` : validation du code WhatsApp ou SMS.
- `/mot-de-passe-oublie` : demande de réinitialisation.
- `/reinitialisation?token=...` : nouveau mot de passe via lien administrateur.
- `/changement-mot-de-passe` : remplacement obligatoire d'un mot de passe temporaire.

### Client (protégé)

- `/` : tableau de bord.
- `/cameras` : liste des caméras.
- `/galerie` : galerie des images par caméra et période.
- `/offre` : offre et quotas.
- `/videos`, `/videos/nouvelle`, `/exports` : écrans à venir.

## Principes d'implémentation

- Aucun composant ne contacte l'API directement : passer par un hook de `features/` ou `lib/`.
- Le client API centralise l'URL de base, les erreurs et les appels.
- Les données serveur sont gérées par TanStack Query. Pas de duplication dans un store global.
- Aucun jeton sensible n'est stocké dans `localStorage`. Les sessions reposeront sur des cookies
  `httpOnly`.
- Les routes client sont protégées par `RequireAuth` et le changement de mot de passe forcé.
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
offre, le tableau de bord, la galerie (ouverture de la visionneuse, navigation et pagination)
et le parcours connexion → OTP → tableau de bord.

## Points à confirmer

- La spécification d'authentification indique un code de vérification valable **10 minutes**,
  alors que le cahier des charges et `.env.example` indiquent **5 minutes**. Le front utilise
  10 minutes en attendant l'arbitrage.
- Le nombre de tentatives OTP est fixé à 5 et le renvoi à 60 secondes côté interface ; le
  backend devra exposer ces valeurs.
- Les endpoints `/portal/profile`, `/portal/cameras`, `/portal/summary`, `/portal/offer` et
  `/portal/images` sont provisoires et devront être alignés avec l'API NestJS.

## Documentation liée

- [Conventions](../../docs/conventions.md)
- [Sécurité](../../docs/security.md)
- [Tests](../../docs/testing.md)
