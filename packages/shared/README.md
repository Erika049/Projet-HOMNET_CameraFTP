# Paquet partagé `@camera-ftp/shared`

Ce paquet contient les contrats communs au front-end et au back-end.

## Contenu prévu

| Élément          | Rôle                                              |
| ---------------- | ------------------------------------------------- |
| Types            | Entités exposées par l'API et structures communes |
| Schémas Zod      | Validation des entrées et des sorties             |
| Constantes       | Statuts, rôles, codes d'erreur, limites connues   |
| Utilitaires purs | Formatage et calculs sans effet de bord           |

## Règles

- Aucune logique d'accès à la base, à MinIO, à Redis ou à un fournisseur externe.
- Aucun secret, aucune clé et aucune URL d'environnement.
- Aucun import de NestJS, React ou d'une bibliothèque serveur.
- Les schémas sont la source unique de vérité pour les contrats d'API.
- Toute modification impactant le front-end et le back-end doit être annoncée à l'équipe.
- Les types et schémas sont versionnés avec le monorepo.

## Utilisation

```ts
import { cameraStatusSchema, type CameraStatus } from "@camera-ftp/shared";
```

## Construction

```bash
npm run build -w @camera-ftp/shared
```

Le point d'entrée `src/index.ts` contient les premières constantes partagées. Les contrats
métier seront ajoutés story par story.

## Propriété

Lionel YOUASSA et Yvan TCHAKAM, avec relecture de l'auteur du module concerné.
