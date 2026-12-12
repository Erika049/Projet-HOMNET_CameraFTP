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

| Sévérité | Nombre |
| -------- | ------ |
| Bloquant | 4      |
| Majeur   | 5      |
| Mineur   | 4      |

## 3. Écarts bloquants

### E6-B01 — Authentification et identité réelles non branchées

- **Type** : écart.
- **Impact** : les routes vidéo exigent `request.user`, mais aucun module d’identité ne
  l’alimente. En mode réel, le portail reçoit donc `401 AUTH_REQUIRED`.
- **Contournement** : recette en mode démonstration.
- **Responsable** : Wilfried pour l’identité, Lionel pour l’intégration du guard.
- **Statut** : ouvert.

### E6-B02 — Infrastructure de recette indisponible et migration non appliquée

- **Type** : réserve.
- **Impact** : PostgreSQL, Redis, MinIO, FFmpeg et Docker ne sont pas démarrés. La migration
  `VideoRequest.deletedAt` n’a pas été appliquée et la chaîne API → BullMQ → worker → MinIO n’a
  jamais été exécutée avec les services réels.
- **Contournement** : tests unitaires et e2e avec doubles.
- **Responsable** : Erika pour l’infrastructure, Yvan pour la migration.
- **Statut** : ouvert.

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

### E6-M02 — Chaîne worker réelle non exécutée

- **Type** : réserve.
- **Impact** : FFmpeg, téléchargement MinIO, upload, transaction Prisma et reprise BullMQ ne sont
  validés que par des doubles.
- **Contournement** : tests unitaires du processeur et des adapters.
- **Responsable** : Lionel et Erika.
- **Statut** : ouvert.

### E6-M03 — URLs signées non validées avec MinIO

- **Type** : réserve.
- **Impact** : la lecture et le téléchargement dépendent d’URLs signées, de leur expiration et
  des règles CORS du bucket. Ces points n’ont pas été vérifiés sur MinIO réel.
- **Contournement** : présentateur testé avec un stockage simulé.
- **Responsable** : Erika et Lionel.
- **Statut** : ouvert.

### E6-M04 — Recette caméra Hikvision non réalisée

- **Type** : réserve.
- **Impact** : aucun transfert réel depuis une caméra Hikvision n’a été observé. Dahua et
  Uniview restent non vérifiés.
- **Contournement** : outils de simulation et jeux de données.
- **Responsable** : Erika et équipe de recette.
- **Statut** : ouvert.

### E6-M05 — Tests HTTP sans base réelle ni isolation croisée

- **Type** : réserve.
- **Impact** : les e2e utilisent des services simulés. L’isolation entre deux clients, les
  transactions Prisma et les contraintes de base ne sont pas démontrées par HTTP.
- **Contournement** : tests repository et service avec doubles.
- **Responsable** : Lionel et Yvan.
- **Statut** : ouvert.

## 5. Écarts mineurs

### E6-m01 — Aucun linter configuré

- **Type** : écart.
- **Impact** : `npm run lint` ne lance aucun contrôle. Le formatage et TypeScript sont vérifiés,
  mais pas les règles statiques.
- **Responsable** : Erika.
- **Statut** : ouvert.

### E6-m02 — Documentation OpenAPI vidéo absente

- **Type** : écart.
- **Impact** : les routes vidéo ne sont pas décrites dans Swagger. Le contrat est couvert par les
  types partagés et les tests, pas par une documentation OpenAPI.
- **Responsable** : Lionel.
- **Statut** : ouvert.

### E6-m03 — Tests du stockage MinIO API absents

- **Type** : réserve.
- **Impact** : `MinioStorageService` n’a pas de test unitaire dédié pour les URLs signées et les
  noms de fichiers.
- **Responsable** : Lionel.
- **Statut** : ouvert.

### E6-m04 — Avertissement de taille du bundle web

- **Type** : réserve.
- **Impact** : le build Vite signale un chunk principal supérieur à 500 kB après minification.
  Cela ne bloque pas la livraison mais dégrade le chargement initial.
- **Responsable** : Lionel.
- **Statut** : ouvert.

## 6. Plan de levée

1. Brancher l’identité et les sessions JWT, puis alimenter `request.user` pour le guard vidéo.
2. Démarrer Docker Compose, appliquer la migration Prisma, exécuter le seed et vérifier Redis,
   MinIO et FFmpeg.
3. Livrer les modules API manquants et l’audit, puis activer les notifications.
4. Ajouter les tests Playwright, l’intégration HTTP avec base réelle et la vérification MinIO.
5. Exécuter REC-001 à REC-026 sur le serveur de recette avec la caméra Hikvision, consigner les
   résultats et signer le PV final.
