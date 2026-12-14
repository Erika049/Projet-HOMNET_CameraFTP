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

## 4. Entités (schéma fusionné PH-61)

Le schéma complet est dans `prisma/schema.prisma` ; il fusionne le dictionnaire de données et le
socle déjà livré (migration `20261214150000_ph61_schema_fusion`).

| Entité                    | Table                        | Rôle                                                  |
| ------------------------- | ---------------------------- | ----------------------------------------------------- |
| `Client`                  | `clients`                    | Organisation propriétaire, espace logique, statut     |
| `User`                    | `users`                      | Compte client ou HOMNET, rôle (`Role`), statut        |
| `Session`                 | `sessions`                   | Jeton de rafraîchissement haché, rotation par famille |
| `PasswordResetToken`      | `password_reset_tokens`      | Activation, mot de passe oublié, lien administrateur  |
| `PasswordHistory`         | `password_history`           | 3 derniers mots de passe interdits                    |
| `AuditLog`                | `audit_logs`                 | Journal append-only (trigger SQL), identifiant BIGINT |
| `Notification`            | `notifications`              | Message envoyé, canal, destinataire, état             |
| `Camera`                  | `cameras`                    | Caméra, fabricant, résolution, protocole, état        |
| `TransferAccount`         | `transfer_accounts`          | Compte FTP/FTPS/SFTP propre à une caméra              |
| `CameraStatusHistory`     | `camera_status_history`      | Historique des changements d'état et interruptions    |
| `CameraOwnershipTransfer` | `camera_ownership_transfers` | Changement de propriétaire (PC-9)                     |
| `DayFolder`               | `day_folders`                | Dossier caméra / jour : visibilité et conservation    |
| `Image`                   | `images`                     | Métadonnées d'image, clé `(id, received_at)`          |
| `ReceptionLog`            | `reception_logs`             | Chaque fichier déposé, accepté ou rejeté              |
| `Plan`                    | `plans`                      | Offre commerciale paramétrable (quotas, conservation) |
| `Subscription`            | `subscriptions`              | Abonnement d'un client à une offre                    |
| `SubscriptionChange`      | `subscription_changes`       | Historique des changements d'offre                    |
| `TimelapseVideo`          | `timelapse_videos`           | Demande de timelapse et vidéo produite (une ligne)    |
| `ExportRequest`           | `export_requests`            | Demande d'export d'archive, validation, remise        |
| `EvidenceProtection`      | `evidence_protections`       | Protection des preuves liée à un incident             |
| `Setting`                 | `settings`                   | Paramètres modifiables sans redéploiement             |

Les valeurs d'énumération sont en anglais majuscules (`PENDING`, `ACTIVE`…), identiques dans la
base, l'API et `packages/shared`. Toute entité ajoutée doit être justifiée par une règle du cahier
des charges ou une décision validée.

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
