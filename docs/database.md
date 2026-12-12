# Base de données et Prisma

## 1. Principes

- PostgreSQL est la source de vérité des données structurées.
- Les fichiers image et vidéo ne sont pas stockés dans les tables : ils sont dans MinIO.
- Les tables contiennent les métadonnées, les statuts, les droits et les références de stockage.
- Les dates sont stockées en UTC.
- Les identifiants sont des UUID.
- Les suppressions physiques sont contrôlées et tracées. Un changement de visibilité ne
  déclenche jamais une suppression.

## 2. Emplacement

| Élément        | Emplacement                                                 |
| -------------- | ----------------------------------------------------------- |
| Schéma         | `prisma/schema.prisma`                                      |
| Migrations     | `prisma/migrations/`                                        |
| Seed           | `prisma/seed.ts`                                            |
| Version Prisma | 6.16.0 épinglée (ADR-0012 dans `docs/decisions/README.md`)  |
| Client généré  | `node_modules/.prisma/client` via `npm run prisma:generate` |
| Base locale    | Conteneur PostgreSQL de `deploy/docker-compose.dev.yml`     |

Prisma 6.16.0 est retenu pour la compatibilité avec la compilation CommonJS de NestJS et le
générateur `prisma-client-js`. La migration vers Prisma 7 (générateur `prisma-client`,
`moduleFormat = "cjs"`, `prisma.config.ts`, adaptateur `@prisma/adapter-pg`) fera l'objet
d'une story dédiée avec un client généré partagé entre l'API et le worker.

## 3. Conventions de modélisation

- Modèles Prisma en PascalCase, champs en camelCase.
- Tables et colonnes en snake_case via `@@map` et `@map`.
- Clé primaire UUID : `@id @default(uuid())`.
- Champs d'horodatage : `createdAt`, `updatedAt`, `capturedAt`, `receivedAt`, `archivedAt`,
  `deletedAt`.
- Statuts explicites plutôt que booléens implicites.
- Index sur `clientId`, `cameraId`, `receivedAt`, `status` et les colonnes de recherche.
- Contraintes d'unicité sur le login client, le numéro de série et l'identifiant de compte de
  transfert.
- Relations avec `onDelete` explicite.
- Aucune donnée binaire dans PostgreSQL.

## 4. Entités prévues

| Entité                         | Rôle                                                        |
| ------------------------------ | ----------------------------------------------------------- |
| `User`                         | Compte client ou administratif, rôle, statut                |
| `Role`                         | Profil et permissions                                       |
| `Session` ou `RefreshToken`    | Sessions révocables, hash du refresh et métadonnées         |
| `AuthEvent`                    | Journal d’authentification et d’actions sur le mot de passe |
| `SystemSetting`                | Paramètres système clé/valeur                               |
| `Client`                       | Organisation propriétaire, espace logique, statut           |
| `Plan` ou `Offer`              | Offre commerciale paramétrable                              |
| `Subscription`                 | Abonnement, dates, état, historique des changements         |
| `Camera`                       | Caméra, numéro de série, fabricant, modèle, état, fréquence |
| `CameraTransferAccount`        | Identifiant de transfert propre à une caméra                |
| `Image`                        | Métadonnées d'image, statut, référence MinIO, dates         |
| `ImageFolder` ou `DailyFolder` | Classement logique par client, caméra et jour               |
| `VideoRequest`                 | Demande de génération, paramètres, statut, motif d'échec    |
| `Video`                        | Vidéo générée, période, taille, durée, statut               |
| `ExportRequest`                | Demande d'export d'archive, validation, remise              |
| `EvidenceProtection`           | Protection des preuves liée à un incident                   |
| `Notification`                 | Notification envoyée, canal, destinataire, état             |
| `AuditLog`                     | Journal append-only des actions sensibles                   |
| `RetentionRule`                | Paramètres de conservation par offre                        |
| `Incident`                     | Anomalies de réception, rejets, échecs de génération        |

Le modèle détaillé sera construit story par story. Toute entité ajoutée doit être justifiée par
une règle du cahier des charges ou une décision validée. Les entités `Role`, `User`, `Session`,
`AuthEvent`, `SystemSetting`, `Client`, `Offer`, `Subscription`, `Camera`, `VideoRequest` et `Video`
sont implémentées. La migration `20261212113103_add_identity_sessions` ajoute l’identité et le seed
idempotent crée les rôles, comptes et données de démonstration.

## 5. Champs de date à distinguer

| Champ        | Signification                                              |
| ------------ | ---------------------------------------------------------- |
| `capturedAt` | Date et heure de capture, si disponibles et fiables        |
| `receivedAt` | Date et heure de réception par la plateforme, référence J0 |
| `archivedAt` | Date d'archivage                                           |
| `createdAt`  | Date de création de l'enregistrement                       |
| `updatedAt`  | Date de dernière modification                              |
| `deletedAt`  | Date de suppression logique, si applicable                 |

La règle de conservation utilise `receivedAt`. `capturedAt` est conservée à titre informatif.

## 6. Migrations

1. Modifier `prisma/schema.prisma` sur une branche à jour.
2. Exécuter `npx prisma migrate dev --name <nom_explicite>`.
3. Vérifier le SQL généré dans `prisma/migrations/`.
4. Tester la migration sur une base vide et sur une base contenant des données.
5. Faire relire la migration par Yvan.
6. Committer le schéma et la migration dans la même pull request.

Règles :

- Une seule migration par pull request.
- Ne jamais modifier une migration déjà fusionnée.
- Ne jamais utiliser `prisma db push` sur un environnement partagé.
- Les migrations destructives doivent être accompagnées d'une procédure de sauvegarde.
- La CI exécute `npx prisma generate` avant le build.

## 7. Seed

Le seed crée un jeu de données commun à toute l'équipe :

- un administrateur ;
- un client de démonstration ;
- deux caméras de démonstration ;
- les offres Standard et Premium ;
- des paramètres système cohérents avec `.env.example`.

Le seed ne doit jamais contenir de secret réel ni de donnée personnelle. Il doit pouvoir être
rejoué sur une base vide et rester idempotent.

## 8. Index et performances

- Index composite sur `(clientId, receivedAt)` pour la galerie.
- Index sur `(cameraId, receivedAt)` pour les vidéos.
- Index sur `status` pour les tâches de conservation.
- Index sur `serialNumber` avec contrainte d'unicité.
- Pagination obligatoire sur les listes d'images, de vidéos et d'audit.
- Les volumes de 1 à 100 caméras restent modestes, mais les requêtes doivent éviter les
  balayages complets.

## 9. Sauvegarde et restauration

- Sauvegarde quotidienne de PostgreSQL.
- Versionnement ou réplication du bucket MinIO.
- Test de restauration avant la mise en production.
- Les exports et les vidéos suivent la même politique de sauvegarde que les images.
- La suppression définitive est précédée d'une vérification des sauvegardes et des protections.

## 10. Accès

- Un seul utilisateur applicatif PostgreSQL par environnement.
- Aucun accès direct depuis le front-end.
- Les identifiants sont fournis par variables d'environnement.
- Les accès administratifs à la base sont tracés.
