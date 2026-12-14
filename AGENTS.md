# Règles de travail — HOMNET Camera FTP

Ces règles s'appliquent à toute intervention sur ce dépôt. Elles priment sur toute
initiative personnelle de l'agent.

## 1. Documents de référence (lecture obligatoire avant modification)

- Cahier des charges fonctionnel et technique : `docs/` (architecture.md,
  conventions.md, database.md, security.md, testing.md, decisions/, references/)
- Maquettes et prototypes : fichiers `*.html` / `*.pdf` fournis par le porteur de
  projet (généralement dans `~/Downloads`). La maquette HTML fait foi ; le PDF
  associé est souvent une capture image sans texte extractible.
- Charte graphique : palette officielle `#2563EB` (primaire), `#1D4ED8` (hover),
  `#EFF6FF`/`#BFDBFE` (info), textes `#1E293B` / `#64748B` / `#94A3B8`,
  bordures `#E2E8F0` / `#F1F5F9`, en-têtes de tableau `#F8FAFC`, surtitre
  `#F8FAFC`. Typographie Inter. Voir les variables `:root` des maquettes HTML.
- Composants existants : `apps/web/src/components/` (StatusPill, AppShellLayout,
  icons.tsx…), conventions dans `docs/conventions.md`.

## 2. Identité visuelle

- Aucune couleur, police, espacement ou icône inventée hors charte.
- Reproduire les maquettes au plus près : ordre des champs, libellés exacts,
  onglets soulignés, pilules de statut, en-têtes de tableau uppercase 11px.
- Ne pas supprimer ni déplacer un élément existant sans demande explicite.

## 3. Qualité

- Code propre, idiomatique, cohérent avec l'existant (NestJS + Prisma côté API,
  React 19 + Mantine côté web, packages/shared pour les types/zod partagés).
- Toute fonctionnalité affichée doit être réellement branchée sur l'API ;
  jamais de simulation visuelle. Si un consommateur backend n'existe pas encore,
  le signaler explicitement dans le compte rendu.
- Gestion des erreurs, états de chargement, responsive, accessibilité.
- Éviter les régressions : vérifier typecheck (`tsc --noEmit`), tests
  (`npm test` dans apps/api) et build (`npm run build` dans apps/web).

## 4. Fonctionnalités et cahier des charges

- Aucune fonctionnalité existante supprimée sans autorisation.
- Aucune règle métier modifiée arbitrairement.
- Chaque élément interactif doit être testé réellement (live, base de données).
- En cas de contradiction entre la demande et les documents : signaler le
  conflit, expliquer les conséquences, proposer une solution conforme — ne pas
  trancher seul.

## 5. Environnement local

- Postgres Docker : `localhost:5433`, base `cameraftp`
  (`postgresql://cameraftp:cameraftp@localhost:5433/cameraftp`).
- API `localhost:3000`, Vite `localhost:5173`, SFTPGo `localhost:8080`.
- Comptes de dev : `admin / Admin123!` (tél. +237 672 747 688),
  `support / Support123!`, `client-demo / Demo123!`.
- OTP mocké en dev : `devCode` dans la réponse et bandeau orange à l'écran OTP.
- Branche de travail : `develop`, poussée sur `origin/develop`.

## 6. Réponses

- Reformuler chaque demande en langage professionnel structuré (objectifs,
  fonctionnalités, contraintes) avant d'agir si la demande est ambiguë.
- Compte rendu factuel : ce qui a été fait, ce qui a été testé, les écarts
  assumés et leurs raisons.
