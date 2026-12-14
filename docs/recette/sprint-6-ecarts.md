# Écarts et réserves — Sprint 6

## 1. Méthode

Cette liste reprend les constats de la recette technique interne du 8 décembre 2026. Un écart est
une non-conformité ou une fonctionnalité absente. Une réserve est un point non vérifié ou non
démontré dans l’environnement de recette.

Les sévérités sont définies ainsi :

- **Bloquant** : empêche la recette finale ou la livraison.
- **Majeur** : périmètre incomplet ou risque important avec contournement possible.
- **Mineur** : qualité, documentation ou confort sans blocage fonctionnel.

## 2. Synthèse

| Sévérité | Nombre | Ouverts |
| -------- | ------ | ------- |
| Bloquant | 4      | 4       |
| Majeur   | 5      | 3       |
| Mineur   | 4      | 3       |

## 3. Écarts bloquants

### E6-B01 — Authentification et identité réelles non branchées

- **Type** : écart.
- **Impact** : les routes vidéo exigent `request.user`, mais aucun module d’identité ne
  l’alimente. En mode réel, le portail reçoit donc `401 AUTH_REQUIRED`.
- **Contournement** : recette en mode démonstration.
- **Responsable** : Wilfried pour l’identité, Lionel pour l’intégration du guard.
- **Statut** : ouvert.

### E6-B02 — Infrastructure Compose et seed non finalisés

- **Type** : réserve.
- **Impact** : Compose a été corrigé avec des ports hôtes configurables et sans dépendance à
  l’image `minio/mc`. PostgreSQL 17, Redis et MinIO ont démarré via Compose sur les ports `5433`,
  `6379` et `9000` ; la migration `20261207130000_init_video_foundation` a été appliquée et la
  chaîne API → BullMQ → worker → MinIO a été exécutée avec FFmpeg 9.1. Le seed reste absent,
  SFTPGo et Mailpit n’ont pas été validés dans ce scénario vidéo.
- **Contournement** : seed absent, données de validation créées hors dépôt.
- **Responsable** : Erika pour l’infrastructure, Yvan pour la migration et le seed.
- **Statut** : partiellement levé.

### E6-B03 — Modules API hors vidéo non livrés

- **Type** : écart.
- **Impact** : les modules `identity`, `clients`, `cameras`, `ingestion`, `images`, `portal`,
  `retention`, `subscriptions`, `notifications` et `admin` ne contiennent pas leur implémentation
  API. Les critères REC-001 à REC-014 et REC-019 à REC-026 ne peuvent pas être déroulés.
- **Contournement** : portail client en mode démonstration uniquement.
- **Responsable** : propriétaires de modules définis dans `docs/organisation.md`.
- **Statut** : ouvert.

### E6-B04 — Audit et notifications absents

- **Type** : écart.
- **Impact** : aucune action sensible n’est journalisée et aucune notification de fin de
  génération ou d’échec n’est envoyée. REC-025 ne peut pas être validé.
- **Contournement** : aucun pour la recette finale.
- **Responsable** : Yvan pour l’audit, Wilfried pour les notifications.
- **Statut** : ouvert.

## 4. Écarts majeurs

### E6-M01 — Parcours navigateur réel non vérifié

- **Type** : réserve.
- **Impact** : le portail est testé en composants et en mode démonstration, sans Playwright ni
  appels réels à l’API.
- **Contournement** : tests Vitest et contrat TypeScript partagé.
- **Responsable** : Lionel.
- **Statut** : ouvert.

### E6-M02 — Chaîne worker réelle validée localement

- **Type** : réserve.
- **Impact** : un job BullMQ réel a téléchargé 12 images depuis MinIO, lancé FFmpeg 9.1 avec
  `libx264`, produit un MP4 H.264 640×480 `yuv420p`, l’a envoyé dans MinIO et finalisé la demande
  Prisma en `terminee`. La reprise après incident et le serveur de recette restent à vérifier.
- **Contournement** : validation locale manuelle hors Compose.
- **Responsable** : Lionel et Erika.
- **Statut** : levé localement.

### E6-M03 — URLs signées validées localement avec MinIO

- **Type** : réserve.
- **Impact** : les URLs de lecture et de téléchargement signées ont répondu `200` sur MinIO réel,
  avec `video/mp4`, la taille et l’expiration attendues. Le `Content-Disposition` UTF-8 et l’en-tête
  CORS pour `http://localhost:5173` ont été vérifiés. Le test reste manuel et hors CI.
- **Contournement** : validation locale avec le service API compilé.
- **Responsable** : Erika et Lionel.
- **Statut** : levé localement.

### E6-M04 — Recette caméra Hikvision non réalisée

- **Type** : réserve.
- **Impact** : aucun transfert réel depuis une caméra Hikvision n’a été observé. Dahua et
  Uniview restent non vérifiés.
- **Contournement** : outils de simulation et jeux de données.
- **Responsable** : Erika et équipe de recette.
- **Statut** : ouvert.

### E6-M05 — Tests HTTP avec base réelle partiels

- **Type** : réserve.
- **Impact** : les e2e HTTP utilisent des services simulés. Les 5 tests d’intégration PostgreSQL
  réel couvrent désormais l’isolation vidéo entre deux clients sur la liste, le détail, la
  suppression, la création et le téléchargement. Les transactions Prisma et les contraintes de
  base des autres modules restent non démontrées.
- **Contournement** : `npm run test:integration` avec Compose démarré ; guard simulé.
- **Responsable** : Lionel et Yvan.
- **Statut** : partiellement levé.

## 5. Écarts mineurs

### E6-m01 — Aucun linter configuré

- **Type** : écart.
- **Impact** : `npm run lint` ne lance aucun contrôle. Le formatage et TypeScript sont vérifiés,
  mais pas les règles statiques.
- **Responsable** : Erika.
- **Statut** : ouvert.

### E6-m02 — Documentation OpenAPI vidéo ajoutée

- **Type** : écart.
- **Impact** : Swagger décrit les six routes vidéo, les paramètres, les corps, les schémas de
  réponse, les erreurs principales et le cookie de session. Le document est servi sur `/api/docs`
  et son JSON est disponible sur `/api/docs-json`.
- **Responsable** : Lionel.
- **Statut** : levé.

### E6-m03 — Tests du stockage MinIO API ajoutés

- **Type** : réserve.
- **Impact** : `MinioStorageService` est couvert pour l’URL de lecture, le bucket configuré,
  l’expiration de 3 600 s et le `Content-Disposition` UTF-8 du téléchargement. La validation sur
  MinIO réel reste manuelle et n’est pas dans la CI.
- **Responsable** : Lionel.
- **Statut** : levé.

### E6-m04 — Avertissement de taille du bundle web

- **Type** : réserve.
- **Impact** : le build Vite signale un chunk principal supérieur à 500 kB après minification.
  Cela ne bloque pas la livraison mais dégrade le chargement initial.
- **Responsable** : Lionel.
- **Statut** : ouvert.

## 6. Plan de levée

1. Brancher l’identité et les sessions JWT, puis alimenter `request.user` pour le guard vidéo.
2. Rejouer le démarrage Docker Compose corrigé, implémenter le seed, puis reproduire
   l’environnement local sans services manuels ni surcharge de port.
3. Livrer les modules API manquants et l’audit, puis activer les notifications.
4. Ajouter les tests Playwright, l’intégration HTTP avec base réelle et automatiser la vérification
   MinIO/FFmpeg.
5. Exécuter REC-001 à REC-026 sur le serveur de recette avec la caméra Hikvision, consigner les
   résultats et signer le PV final.

## 7. Mise à jour après les livraisons du 14 décembre 2026

| Écart  | État au 14 décembre 2026 | Preuve                                                                                                                              |
| ------ | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| E6-B01 | Levé                     | Identité, sessions JWT, cookies et gardes livrés par la PR #5                                                                       |
| E6-B02 | Partiellement levé       | Compose SFTPGo/Mailpit fiabilisé par la PR #6 ; seed limité au socle identité                                                       |
| E6-B03 | Partiellement levé       | Identité, clients, caméras et comptes de transfert livrés ; ingestion, images, portail, conservation et abonnements restent à faire |
| E6-B04 | Levé côté implémentation | Audit et notifications livrés par la PR #5 ; parcours complet à vérifier en recette                                                 |
| E6-M01 | Ouvert                   | Tests Playwright non ajoutés                                                                                                        |
| E6-M02 | Levé localement          | Chaîne worker réelle validée, reprise sur incident à confirmer                                                                      |
| E6-M03 | Levé localement          | URLs signées MinIO validées manuellement                                                                                            |
| E6-M04 | Ouvert                   | Aucune caméra Hikvision testée                                                                                                      |
| E6-M05 | Partiellement levé       | E2E simulés et test SFTPGo réel ajoutés ; intégrations PostgreSQL des modules clients/caméras à compléter                           |
| E6-m01 | Ouvert                   | Aucun linter configuré                                                                                                              |
| E6-m02 | Levé                     | Documentation OpenAPI vidéo disponible                                                                                              |
| E6-m03 | Levé                     | Stockage MinIO couvert par tests unitaires                                                                                          |
| E6-m04 | Ouvert                   | Avertissement de taille du bundle web                                                                                               |

### Reste pour clôturer la recette

1. Livrer l’ingestion des images, l’API images/portail, la conservation, les abonnements et les
   exports.
2. Ajouter les tests d’intégration PostgreSQL des modules clients/caméras et les tests Playwright.
3. Valider une chaîne réelle avec SFTPGo et une caméra Hikvision sur le serveur de recette.
4. Dérouler REC-001 à REC-026, consigner les preuves et signer le PV final.
