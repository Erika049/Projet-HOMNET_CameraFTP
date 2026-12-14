# PV de recette interne — Sprint 6

## 1. Identification

| Rubrique      | Valeur                                                                          |
| ------------- | ------------------------------------------------------------------------------- |
| Date          | 8 décembre 2026                                                                 |
| Type          | Recette technique interne, automatisée                                          |
| Version       | Branche `feature/socle-executable`, commit `6af08a4`, modifications locales     |
| Environnement | Windows, Node.js 24.14.0, npm 11.9.0, PostgreSQL 16, Redis 7, MinIO, FFmpeg 9.1 |
| Mode          | Portail en mode démonstration, API et worker validés localement hors Compose    |
| Statut        | Favorable sur le périmètre automatisé, recette finale non prononcée             |

Le présent procès-verbal couvre le périmètre vidéo timelapse et l’alignement du portail client. Il
ne remplace pas la recette fonctionnelle REC-001 à REC-026 prévue sur le serveur de recette.

## 2. Périmètre évalué

- Contrats partagés : demandes, aperçu, bibliothèque, statuts vidéo, lien de téléchargement et
  données de tâche timelapse.
- API vidéo : aperçu, création, bibliothèque, détail, téléchargement et suppression logique.
- Contrôle d’accès : acteur client, filtrage par `clientId`, refus sans identité.
- Worker timelapse : plan de montage, FFmpeg, stockage MinIO, persistance Prisma et reprise.
- Portail client : statuts vidéo français, alertes, lecture, téléchargement, suppression,
  régénération et simulation d’images manquantes.
- Documentation : architecture, routes vidéo, OpenAPI/Swagger, worker et README front.
- Stockage API : URLs signées, expiration et nom de fichier UTF-8 du téléchargement.

## 3. Preuves exécutées

| Commande                    | Périmètre              | Résultat                    |
| --------------------------- | ---------------------- | --------------------------- |
| `npm test`                  | API, portail et worker | 42 API, 36 web et 11 worker |
| `npm run test:e2e`          | Routes HTTP API        | 8 tests, 2 suites           |
| `npm run test:integration`  | API + PostgreSQL réel  | 5 tests, 1 suite            |
| `npm run typecheck`         | Cinq workspaces        | Succès                      |
| `npm run build`             | Cinq workspaces        | Succès                      |
| `npm run format:check`      | Dépôt                  | Succès                      |
| `npx prisma migrate deploy` | PostgreSQL local 5433  | Migration appliquée         |
| `GET /api/v1/health`        | API, PostgreSQL, Redis | `{"status":"ok"}`           |
| Worker timelapse réel       | 12 images, 5 fps       | `terminee`, MP4 2,4 s       |
| `statObject` et URL signée  | MinIO                  | 200, `video/mp4`, 14 652 o  |

Les tests API et worker utilisent des doubles de test pour Prisma, MinIO, Redis, FFmpeg et le
stockage. Les tests e2e HTTP remplacent le guard et les services par des doubles. Ils valident le
contrat des routes, pas une chaîne complète avec infrastructure réelle. Les 5 tests d’intégration
`test:integration` utilisent PostgreSQL réel, le repository vidéo réel et un guard simulé ; ils
valident l’isolation entre deux clients sur la liste, le détail, la suppression, la création et le
téléchargement.

Une validation locale complémentaire a été exécutée avec PostgreSQL 17, Redis et MinIO démarrés via
le Compose corrigé sur les ports `5433`, `6379` et `9000`, puis FFmpeg 9.1 avec `libx264`. La
migration `20261207130000_init_video_foundation` a été appliquée, l’API a répondu sur `/health`, le
worker a généré une vidéo H.264 640×480 `yuv420p` en 2,4 s à partir de 12 images, puis l’a stockée
dans MinIO. Les URLs de lecture et de téléchargement signées ont répondu `200`, avec le type
`video/mp4`, la taille attendue et un `Content-Disposition` UTF-8.

## 4. Scénarios validés

- Aperçu avec images complètes, images manquantes, période sans image, doublon et quotas.
- Création d’une demande, publication BullMQ et passage en échec si la publication échoue.
- Lecture de la bibliothèque filtrée par client et exclusion des demandes supprimées.
- Validation des paramètres, des statuts, des identifiants et des liens non disponibles.
- Rejet d’un acteur sans rôle client par le guard.
- Génération complète, partielle, sans image, cadence invalide et demande déjà finalisée.
- Nettoyage des fichiers temporaires et marquage en échec après erreur FFmpeg.
- Parcours portail : filtres de statut, avertissements, suppression, téléchargement et
  régénération.
- Affichage d’une alerte lorsqu’une période ne contient aucune image.
- Démarrage réel de l’API avec PostgreSQL et Redis, et réponse du contrôle de santé.
- Application réelle de la migration Prisma et création du bucket MinIO par le worker.
- Traitement BullMQ réel : téléchargement de 12 images, encodage FFmpeg, upload MinIO,
  finalisation Prisma et vidéo H.264 lisible.
- URLs signées de lecture et de téléchargement, expiration et en-têtes CORS/MinIO.
- Documentation Swagger des routes, paramètres, corps et schémas de réponse vidéo.
- Tests unitaires du stockage API pour les URLs signées et les noms de fichiers UTF-8.

## 5. Limites de la recette

- Docker Compose a été corrigé : l’init `minio/mc` est supprimé et les ports hôtes sont
  configurables. PostgreSQL 17, Redis et MinIO ont été démarrés et validés via Compose sur les ports
  `5433`, `6379` et `9000`. SFTPGo et Mailpit n’ont pas été démarrés dans cette validation vidéo.
- Le seed Prisma reste non implémenté ; les données de validation ont été créées par un script local
  hors dépôt.
- L’identité réelle, les sessions et les cookies JWT ne sont pas branchés.
- Le portail est validé en mode démonstration, pas avec l’API réelle.
- Aucun parcours navigateur de bout en bout ni test avec une caméra Hikvision n’a été exécuté.
- Les modules API autres que `video` ne sont pas livrés.
- La validation locale de la chaîne worker et des URLs signées n’est pas encore automatisée dans la
  CI ni reproduite sur le serveur de recette.

## 6. Décision

La recette technique du périmètre vidéo et de l’alignement du portail est favorable sous
réserves. La recette finale REC-001 à REC-026 n’est pas prononcée et la livraison `v1.0` reste
conditionnée à la levée des écarts bloquants et majeurs.

## 7. Note de suivi au 14 décembre 2026

Depuis cette recette, les PR #5, #7, #8, #6 et #1 ont été fusionnées : identité et notifications,
gestion des clients et caméras, comptes de transfert SFTPGo, Compose SFTPGo/Mailpit et guide
d’installation Docker. Le test d’intégration SFTPGo réel a été ajouté.

La recette finale REC-001 à REC-026 n’est toujours pas prononcée. Les écarts restants et leur état
sont suivis dans [`sprint-6-ecarts.md`](sprint-6-ecarts.md), section 7.

## 8. Signatures

| Rôle                    | Nom | Date | Visa |
| ----------------------- | --- | ---- | ---- |
| Développement portail   |     |      |      |
| Développement API/vidéo |     |      |      |
| Référent DevOps         |     |      |      |
| Validation HOMNET       |     |      |      |
