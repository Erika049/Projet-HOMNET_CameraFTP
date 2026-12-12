# PV de recette interne — Sprint 6

## 1. Identification

| Rubrique      | Valeur                                                                      |
| ------------- | --------------------------------------------------------------------------- |
| Date          | 8 décembre 2026                                                             |
| Type          | Recette technique interne, automatisée                                      |
| Version       | Branche `feature/socle-executable`, commit `047506d`, modifications locales |
| Environnement | Poste Windows, Node.js 24.14.0, npm 11.9.0                                  |
| Mode          | Portail en mode démonstration, API et worker testés hors infrastructure     |
| Statut        | Favorable sur le périmètre automatisé, recette finale non prononcée         |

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
- Documentation : architecture, routes vidéo, worker et README front.

## 3. Preuves exécutées

| Commande               | Périmètre              | Résultat                    |
| ---------------------- | ---------------------- | --------------------------- |
| `npm test`             | API, portail et worker | 39 API, 36 web et 11 worker |
| `npm run test:e2e`     | Routes HTTP API        | 8 tests, 2 suites           |
| `npm run typecheck`    | Cinq workspaces        | Succès                      |
| `npm run build`        | Cinq workspaces        | Succès                      |
| `npm run format:check` | Dépôt                  | Succès                      |

Les tests API et worker utilisent des doubles de test pour Prisma, MinIO, Redis, FFmpeg et le
stockage. Les tests e2e HTTP remplacent le guard et les services par des doubles. Ils valident le
contrat des routes, pas une chaîne complète avec infrastructure réelle.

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

## 5. Limites de la recette

- PostgreSQL, Redis, MinIO et FFmpeg ne sont pas disponibles sur le poste de recette.
- La migration Prisma n’a pas été appliquée à une base réelle.
- L’identité réelle, les sessions et les cookies JWT ne sont pas branchés.
- Le portail est validé en mode démonstration, pas avec l’API réelle.
- Aucun parcours navigateur de bout en bout ni test avec une caméra Hikvision n’a été exécuté.
- Les modules API autres que `video` ne sont pas livrés.

## 6. Décision

La recette technique du périmètre vidéo et de l’alignement du portail est favorable sous
réserves. La recette finale REC-001 à REC-026 n’est pas prononcée et la livraison `v1.0` reste
conditionnée à la levée des écarts bloquants et majeurs.

## 7. Signatures

| Rôle                    | Nom | Date | Visa |
| ----------------------- | --- | ---- | ---- |
| Développement portail   |     |      |      |
| Développement API/vidéo |     |      |      |
| Référent DevOps         |     |      |      |
| Validation HOMNET       |     |      |      |
