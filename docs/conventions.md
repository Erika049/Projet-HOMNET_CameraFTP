# Conventions de développement

## 1. Langue

- Le code, les noms de variables, de fonctions, de fichiers et de branches sont en anglais.
- Les messages destinés aux utilisateurs, la documentation et les libellés d'interface sont en
  français.
- Les messages d'erreur techniques destinés aux logs sont en anglais.
- Les dates affichées respectent le format français et le fuseau horaire du client.

## 2. TypeScript

- Mode `strict` obligatoire.
- Pas de `any` implicite ni explicite sans justification écrite dans la pull request.
- Préférer les types explicites aux assertions de type.
- Les types partagés entre le front-end et le back-end vivent dans `packages/shared`.
- Les schémas de validation sont définis une seule fois, dans `packages/shared`, avec Zod.
- Les identifiants d'API et de base de données sont des UUID, jamais des entiers incrémentaux.

## 3. Back-end NestJS

### Structure d'un module

```text
modules/<domaine>/
├── <domaine>.module.ts
├── <domaine>.controller.ts
├── <domaine>.service.ts
├── dto/
├── guards/
├── policies/
└── tests/
```

### Règles

- Un contrôleur ne contient aucune règle métier : il valide l'entrée et délègue au service.
- Un service ne dépend jamais directement de `Request` ou `Response`.
- Les accès à la base passent par le service Prisma commun.
- Les contrôleurs sont protégés par les gardes d'authentification et de rôles.
- Chaque requête client est filtrée par l'identifiant du client connecté.
- Aucune route ne retourne une entité brute sans contrôle de propriété.
- Les erreurs sont levées avec les exceptions NestJS et transformées par le filtre global.
- Les transactions Prisma sont utilisées lorsque plusieurs écritures doivent être atomiques.

### Nommage

| Élément   | Convention                     | Exemple                                     |
| --------- | ------------------------------ | ------------------------------------------- |
| Fichier   | kebab-case avec suffixe        | `camera-transfer.service.ts`                |
| Classe    | PascalCase avec suffixe        | `CameraTransferService`                     |
| Méthode   | camelCase, verbe à l'infinitif | `createTransferAccount`                     |
| Route     | kebab-case, pluriel            | `/api/v1/cameras`, `/api/v1/video-requests` |
| Constante | UPPER_SNAKE_CASE               | `OTP_MAX_ATTEMPTS`                          |

## 4. API REST

- Préfixe global : `/api/v1`.
- Contenu JSON uniquement, sauf téléchargements binaires.
- Dates au format ISO 8601 UTC : `2026-11-18T08:00:00.000Z`.
- Les listes sont paginées : `page`, `limit`, tri et filtres documentés dans Swagger.
- Tri (PH-14) : paramètres `sort` (colonne parmi une liste fermée, `sortSchema` de
  `packages/shared/src/sorting.ts`) et `order` (`asc` / `desc`), appliqués par l'API avant la
  pagination, avec un départage stable (identifiant). Côté écran : `SortableTh` (en-tête
  cliquable, `aria-sort`) et `sortRows` pour les listes chargées en entier. Colonnes texte
  triables en collation `fr_natural` (ICU, insensible à la casse, nombres comparés numériquement).
- Les réponses d'erreur utilisent une enveloppe commune :

```json
{
  "code": "CAMERA_NOT_FOUND",
  "message": "Caméra introuvable.",
  "details": null,
  "requestId": "01J..."
}
```

- Codes HTTP :

| Code | Usage                                                  |
| ---- | ------------------------------------------------------ |
| 200  | Lecture ou mise à jour réussie                         |
| 201  | Création réussie                                       |
| 204  | Suppression sans contenu                               |
| 400  | Requête invalide                                       |
| 401  | Non authentifié                                        |
| 403  | Droits insuffisants                                    |
| 404  | Ressource introuvable ou non accessible                |
| 409  | Conflit métier (login ou numéro de série déjà utilisé) |
| 422  | Règle métier non satisfaite                            |
| 429  | Trop de tentatives ou quota dépassé                    |
| 500  | Erreur interne                                         |

- Une ressource d'un autre client doit renvoyer `404`, pas `403`, afin de ne pas révéler son
  existence.
- Les endpoints de téléchargement renvoient une URL signée de courte durée ou un flux protégé.
- Toute route est documentée dans Swagger avec ses rôles autorisés.

## 5. Front-end React

### Structure

```text
src/
├── components/     composants réutilisables
├── features/       logique et écrans par domaine
├── lib/            client API, authentification, requêtes
├── pages/          assemblage des écrans et routes
├── routes/         définition des routes et protections
└── styles/         thème et styles globaux
```

### Règles

- Un composant ne contacte jamais l'API directement : il utilise un hook de `features/` ou de
  `lib/`.
- TanStack Query gère le cache, le chargement et les erreurs réseau.
- Les formulaires valident les données avec les schémas partagés.
- Les écrans sont utilisables sur ordinateur, tablette et smartphone.
- Les actions irréversibles demandent une confirmation explicite.
- Les listes proposent filtre, tri et pagination lorsque le volume le justifie.
- Aucune image sensible n'est intégrée dans un e-mail ou une notification.
- Les erreurs affichées sont compréhensibles par un utilisateur non technique.

## 6. Base de données et Prisma

- Modèles Prisma en PascalCase, champs en camelCase.
- Tables et colonnes mappées en snake_case avec `@@map` et `@map`.
- Clés primaires UUID.
- Champs de date explicites : `capturedAt`, `receivedAt`, `archivedAt`, `deletedAt`.
- Index obligatoire sur les colonnes de filtrage fréquent : `clientId`, `cameraId`,
  `receivedAt`, `status`.
- Contraintes d'unicité : login client, numéro de série de caméra, identifiant de compte de
  transfert.
- Suppression logique et statuts métier distincts. Une suppression physique n'est jamais
  déclenchée par un simple changement de visibilité.
- Une seule migration par pull request. Toute migration est relue par Yvan.

## 7. Journalisation et audit

- Logs techniques structurés en JSON, avec `requestId`, `userId`, `clientId`, `route` et
  `durationMs` lorsque pertinent.
- Interdiction de journaliser un mot de passe, un OTP, un jeton, une URL signée complète ou un
  contenu binaire.
- Le journal d'audit est distinct des logs techniques. Il est en base, append-only, et conserve
  l'acteur, l'action, la cible, la date et le résultat.
- Actions à auditer : connexion, échec de connexion, création ou désactivation de compte,
  ajout ou suppression de caméra, modification de droits, consultation administrative
  d'archives, génération vidéo, téléchargement, exportation, archivage et suppression.

## 8. Tests

- Un correctif ou une fonctionnalité arrive avec ses tests.
- Les tests unitaires sont proches du code testé.
- Les tests d'intégration couvrent les routes et les règles d'accès.
- Les tests de bout en bout couvrent les parcours critiques.
- Le nom d'un test décrit le comportement attendu, pas l'implémentation.
- Les critères de recette REC-001 à REC-026 servent de référence fonctionnelle.

## 9. Qualité et formatage

- Prettier est la référence de formatage.
- ESLint est la référence de qualité statique.
- La CI exécute lint, tests et build sur chaque pull request.
- Le code généré ou les migrations ne sont pas reformatés à la main.
- Aucun `console.log` ne reste dans le code livré.

## 10. Accessibilité et ergonomie

- Libellés explicites sur tous les champs.
- Navigation clavier et contrastes suffisants.
- Messages d'erreur associés au champ concerné.
- Confirmation obligatoire pour les actions irréversibles.
- Pagination et filtres sur les volumes importants.
- Interface disponible en français au lancement.
