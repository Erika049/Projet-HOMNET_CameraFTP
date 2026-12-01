# Organisation de l'équipe

## 1. Membres et périmètre

| Membre                 | Rôle principal                    | Modules et dossiers                                                                     |
| ---------------------- | --------------------------------- | --------------------------------------------------------------------------------------- |
| Erika DZEMAZO          | Développement 1, référente DevOps | `apps/api/src/modules/cameras`, `clients`, `ingestion`, `deploy/`, `tools/fake-camera/` |
| Wilfried DJEGUE-TANAWA | Développement 2                   | `apps/api/src/modules/identity`, `notifications`                                        |
| Lionel YOUASSA         | Développement 3, front-end        | `apps/web/`, `apps/api/src/modules/portal`, `video`, `apps/worker/src/queues/timelapse` |
| Yvan TCHAKAM           | Développement 4, données          | `apps/api/src/modules/retention`, `subscriptions`, `admin`, `audit`, `prisma/`          |

La propriété fine des fichiers est dans [`.github/CODEOWNERS`](../.github/CODEOWNERS).

## 2. Modules de l'API

| Module          | Responsabilité                                           | Dépendances principales        |
| --------------- | -------------------------------------------------------- | ------------------------------ |
| `identity`      | Authentification, OTP, sessions, utilisateurs, rôles     | Redis, notifications           |
| `clients`       | Comptes clients, espaces logiques, cycle de vie          | Prisma, audit                  |
| `cameras`       | Enregistrement, association, états, comptes de transfert | SFTPGo, audit                  |
| `ingestion`     | Réception, validation, métadonnées, classement           | SFTPGo, MinIO, Prisma          |
| `images`        | Recherche, galerie, métadonnées, téléchargement          | MinIO, Prisma                  |
| `portal`        | Tableau de bord et parcours client                       | images, cameras, subscriptions |
| `video`         | Demandes, bibliothèque, lecture et téléchargement        | BullMQ, MinIO                  |
| `retention`     | Conservation, archivage, masquage, suppression           | Prisma, MinIO, audit           |
| `subscriptions` | Offres, quotas, droits, changements d'offre              | Prisma, audit                  |
| `notifications` | WhatsApp, SMS, e-mail, notifications portail             | Fournisseurs externes          |
| `admin`         | Console d'administration, supervision, exports           | Tous les modules               |
| `audit`         | Journal des actions sensibles                            | Prisma                         |

## 3. Règles de collaboration

- Une story Jira est assignée à une seule personne.
- Une story peut toucher l'API et le front-end : les deux partent dans la même branche et la
  même pull request.
- Les modifications de `packages/shared`, des routes partagées et des menus sont annoncées dans
  le canal du projet avant d'être poussées.
- Le schéma Prisma est relu par Yvan. Une seule migration par pull request.
- Les pull requests dépassant 400 lignes modifiées doivent être découpées.
- Les relectures sont faites dans les 24 heures.

## 4. Cycle d'une story

1. Passer la story à `En cours` dans Jira.
2. Créer une branche `feature/PH-xx-description` depuis `develop`.
3. Développer et tester en local avec Docker Compose.
4. Pousser la branche et ouvrir une pull request vers `develop`.
5. Passer la story à `En revue`.
6. La CI s'exécute, le relecteur commente ou approuve.
7. Corriger si nécessaire, fusionner en `Squash and merge`, supprimer la branche.
8. Vérifier sur le serveur de recette, puis passer la story à `Terminé`.

## 5. Définition de terminé

Une story est terminée lorsque :

- le critère de recette associé est démontré ;
- les tests unitaires ou d'intégration pertinents sont ajoutés ;
- le lint et le build passent en local et en CI ;
- l'isolation entre clients est vérifiée si la story touche aux données ;
- la documentation ou le README concerné est mis à jour ;
- la pull request est approuvée et fusionnée ;
- le comportement est vérifié sur le serveur de recette.

## 6. Points de coordination

| Sujet                          | Responsable    | Règle                                                   |
| ------------------------------ | -------------- | ------------------------------------------------------- |
| Dépendances et lockfile        | Erika          | Toute installation passe par la racine                  |
| Schéma Prisma et migrations    | Yvan           | Une migration par pull request, relecture obligatoire   |
| Contrats API et types partagés | Lionel et Yvan | Annonce avant modification                              |
| Secrets et environnements      | Erika          | Jamais dans Git, toujours via variables d'environnement |
| Recette fonctionnelle          | Toute l'équipe | Critères REC-001 à REC-026                              |
