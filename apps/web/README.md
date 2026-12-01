# Portail Web Camera FTP

Interface React du portail client et de la console d'administration.

## Pile

- React et TypeScript.
- Vite pour le développement et le build.
- Mantine pour les composants et le thème.
- React Router pour la navigation.
- TanStack Query pour les appels API, le cache et les états de chargement.
- Vitest et Testing Library pour les tests.

## Structure prévue

```text
apps/web/
├── src/
│   ├── components/   composants réutilisables
│   ├── features/     logique et composants par domaine
│   ├── lib/          client API, authentification, requêtes, formatage
│   ├── pages/        écrans assemblés
│   ├── routes/       définition des routes et protections
│   └── styles/       thème et styles globaux
├── vite.config.ts
├── tsconfig.json
└── package.json
```

Le squelette inclut `index.html`, `src/main.tsx`, `src/App.tsx`, le provider Mantine, TanStack
Query et React Router. Le build Vercel est préparé avec `vercel.json`.

## Écrans prévus

### Public

- `/login` : connexion.
- `/otp` : validation du code WhatsApp ou SMS.
- `/mot-de-passe-oublie` : demande de réinitialisation.

### Client

- `/` : tableau de bord.
- `/cameras` : liste des caméras.
- `/cameras/:id` : historique d'une caméra.
- `/images` : galerie chronologique et filtres.
- `/videos` : bibliothèque de vidéos.
- `/videos/:id` : lecture et téléchargement.
- `/profil` : informations du compte et mot de passe.

### Administration

- `/admin` : tableau de bord global.
- `/admin/clients` et `/admin/clients/:id`.
- `/admin/cameras`.
- `/admin/archives`.
- `/admin/exports`.
- `/admin/offres`.
- `/admin/journal`.
- `/admin/incidents`.

## Principes d'implémentation

- Aucun composant ne contacte l'API directement : passer par un hook de `features/` ou `lib/`.
- Le client API centralise l'URL de base, les cookies, les erreurs et les téléchargements.
- Les données serveur sont gérées par TanStack Query. Pas de duplication dans un store global.
- Aucun jeton sensible n'est stocké dans `localStorage`. Les sessions reposent sur des cookies
  `httpOnly`.
- Les routes client et administration sont protégées par un garde de session et de rôle.
- L'interface est en français au lancement.
- Les actions irréversibles demandent une confirmation explicite.
- Les listes utilisent filtre, tri et pagination.
- Les erreurs affichées sont compréhensibles par un utilisateur non technique.
- Les images sont chargées via l'API avec des URLs signées, jamais depuis un bucket public.

## Commandes

```bash
npm run dev -w @camera-ftp/web
npm run build -w @camera-ftp/web
npm run preview -w @camera-ftp/web
npm run typecheck -w @camera-ftp/web
npm test -w @camera-ftp/web
```

## Documentation liée

- [Conventions](../../docs/conventions.md)
- [Sécurité](../../docs/security.md)
- [Tests](../../docs/testing.md)
