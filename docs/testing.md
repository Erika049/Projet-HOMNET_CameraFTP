# Stratégie de tests et recette

## 1. Objectif

Les tests doivent démontrer que la plateforme respecte le cahier des charges et les décisions
validées. La recette finale déroule les 26 critères REC-001 à REC-026 sur le serveur de recette
avec des comptes de test, plusieurs clients, une caméra Hikvision et des jeux d'images couvrant
les cas normaux et les cas limites.

## 2. Pyramide de tests

| Niveau       | Outils                                   | Périmètre                                 |
| ------------ | ---------------------------------------- | ----------------------------------------- |
| Unitaire     | Jest (API et worker), Vitest (front)     | Règles métier, services, utilitaires      |
| Intégration  | Jest, Supertest, base PostgreSQL de test | Routes, droits, Prisma, isolation client  |
| Composants   | Vitest, Testing Library                  | Formulaires, galerie, états de chargement |
| Bout en bout | Playwright                               | Parcours client et administration         |
| Recette      | Jeux de données et caméra réelle         | REC-001 à REC-026                         |

## 3. Commandes

```bash
npm run lint
npm test
npm run test:e2e
npm run test:integration
npm run build
```

La CI exécute le lint, les tests et le build. Les tests d’intégration base réelle nécessitent
PostgreSQL, Redis et MinIO démarrés via `npm run services:up`, puis `npm run seed` et
`OTP_DEBUG=true` pour les parcours d’authentification. Les commandes Playwright seront activées
lorsque les parcours seront implémentés.

## 4. Données de test

- Un client de démonstration et un administrateur via `npm run seed`.
- Un compte client avec mot de passe temporaire pour vérifier le changement forcé.
- Deux caméras avec des fréquences différentes.
- Des images valides, des fichiers trop volumineux, des fichiers corrompus et des doublons.
- Des images couvrant J0, J7, J8, J37, J38 et J97.
- Des demandes de vidéo avec images complètes, images manquantes et aucune image.
- Un client sans option d'archivage et un client avec option.
- Des tentatives d'accès croisé entre deux clients.

## 5. Critères de recette

| ID      | Fonction              | Résultat attendu                                          |
| ------- | --------------------- | --------------------------------------------------------- |
| REC-001 | Création client       | Compte actif et espace logique propre                     |
| REC-002 | Unicité login         | Un login déjà utilisé est refusé                          |
| REC-003 | Ajout caméra          | Caméra associée à un client par numéro de série           |
| REC-004 | Unicité S/N           | Un numéro de série déjà associé est refusé                |
| REC-005 | Compte caméra         | Un compte de transfert distinct par caméra                |
| REC-006 | Isolation transfert   | Une caméra ne dépose pas dans l'espace d'une autre        |
| REC-007 | Réception image       | Image valide rattachée au bon client et à la bonne caméra |
| REC-008 | Fichier invalide      | Fichier non conforme jamais présenté comme disponible     |
| REC-009 | Fréquence             | Fréquence définie indépendamment par caméra               |
| REC-010 | État caméra           | Caméra inactive signalée au-delà du délai applicable      |
| REC-011 | Connexion OTP         | OTP obligatoire avant ouverture de session                |
| REC-012 | Isolation client      | Aucune donnée d'un autre client accessible                |
| REC-013 | Historique            | Recherche par caméra et période dans les droits           |
| REC-014 | Téléchargement image  | Image autorisée téléchargeable                            |
| REC-015 | Génération vidéo      | Timelapse télchargeable sur une période disponible        |
| REC-016 | Images absentes       | Message explicite, pas de vidéo vide valide               |
| REC-017 | Images manquantes     | Vidéo partielle signalée                                  |
| REC-018 | Bibliothèque vidéo    | Vidéo terminée visible par son propriétaire               |
| REC-019 | Conservation standard | Accès courant limité à 7 jours sans option                |
| REC-020 | Archivage premium     | Conservation totale de 97 jours avec option               |
| REC-021 | Masquage              | Masquer ne supprime pas les données                       |
| REC-022 | Désactivation client  | Session et transferts bloqués                             |
| REC-023 | Réactivation          | Historique existant conservé                              |
| REC-024 | Export archive        | Demande enregistrée et soumise à validation               |
| REC-025 | Journalisation        | Actions sensibles retrouvables dans l'audit               |
| REC-026 | Suppression contrôlée | Règles de conservation et protections respectées          |

## 6. Cas limites à couvrir

- Caméra jamais connectée : état `en attente`.
- Caméra silencieuse au-delà du délai : état `hors ligne`.
- Fichier de plus de 5 Mo.
- Format non autorisé.
- Nom de fichier malveillant ou chemin relatif.
- Doublon d'image.
- Fréquence supérieure à celle de l'offre : images ignorées et alerte.
- Demande de vidéo sur une période sans image.
- Demande de vidéo sur une période hors conservation.
- Demande de vidéo avec des images manquantes.
- Coupure réseau pendant un transfert.
- Reprise après coupure.
- Tentative d'accès à une ressource d'un autre client.
- OTP expiré, OTP invalide, cinquième tentative, renvoi avant le délai.
- Client désactivé puis réactivé.
- Changement d'offre et conséquences sur les archives.
- Résiliation et export dans le délai de grâce.
- Protection des preuves et levée de la protection.
- Suppression définitive après J97.

## 7. Recette finale

1. Déployer la version candidate sur le serveur de recette.
2. Créer les comptes et les caméras de test.
3. Brancher la caméra Hikvision et vérifier la transmission automatique.
4. Dérouler REC-001 à REC-026.
5. Consigner les résultats, les écarts et les réserves.
6. Corriger les anomalies bloquantes.
7. Livrer la version `v1.0` depuis `main`.

Dahua et Uniview ne seront pas vérifiés en profondeur dans cette version. Ils seront marqués
« non vérifiés » dans la liste des écarts.

Le PV de la recette technique interne du Sprint 6 et sa liste d’écarts sont disponibles dans
[`recette/sprint-6-pv.md`](recette/sprint-6-pv.md) et
[`recette/sprint-6-ecarts.md`](recette/sprint-6-ecarts.md).
