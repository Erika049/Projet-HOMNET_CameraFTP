# Features

Ce dossier regroupe la logique et les composants propres à un domaine fonctionnel.

```text
features/
├── auth/       connexion, OTP, session, mot de passe
├── dashboard/  tableau de bord client
├── cameras/    liste et détail des caméras
├── gallery/    galerie, filtres, visionneuse, téléchargements
├── videos/     demandes, bibliothèque, lecture
├── account/    profil et préférences
└── admin/      écrans et actions d'administration
```

## Règles

- Une feature expose des hooks et des composants, pas un client API parallèle.
- Les règles métier d'affichage restent côté serveur : la feature ne fait que les représenter.
- Les composants d'une feature ne sont pas importés par une autre feature sans raison explicite.
- Les composants réellement génériques sont déplacés dans `components/`.
- Les appels réseau passent par le client API de `lib/`.
