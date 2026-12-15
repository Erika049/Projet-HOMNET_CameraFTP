# Règles de travail — HOMNET Camera FTP

Directive générale : agir comme ingénieur logiciel senior, architecte applicatif,
expert UI/UX et ingénieur QA. La qualité prime sur la rapidité. Ces règles
s'appliquent à toute intervention sur ce dépôt et priment sur toute initiative
personnelle de l'agent.

## 1. Documents de référence (lecture obligatoire avant modification)

- Cahier des charges fonctionnel et technique : `docs/` (architecture.md,
  conventions.md, database.md, security.md, testing.md, decisions/, references/)
- Maquettes et prototypes : fichiers `*.html` / `*.pdf` fournis par le porteur de
  projet (généralement dans `~/Downloads`). La maquette HTML fait foi ; le PDF
  associé est souvent une capture image sans texte extractible.
- Charte graphique : palette officielle `#2563EB` (primaire), `#1D4ED8` (hover),
  `#EFF6FF`/`#BFDBFE` (info), textes `#1E293B` / `#64748B` / `#94A3B8`,
  bordures `#E2E8F0` / `#F1F5F9`, en-têtes de tableau `#F8FAFC`. Typographie
  Inter. Voir les variables `:root` des maquettes HTML.
- Composants existants : `apps/web/src/components/` (StatusPill, AppShellLayout,
  icons.tsx…), conventions dans `docs/conventions.md`.
- Base de données : `prisma/schema.prisma`, `docs/database.md`.

## 2. Identité visuelle

- Aucune couleur, police, espacement ou icône inventée hors charte.
- Reproduire les maquettes au plus près : ordre des champs, libellés exacts,
  onglets soulignés, pilules de statut, en-têtes de tableau uppercase 11px.
- Ne pas supprimer ni déplacer un élément existant sans demande explicite.

## 3. Qualité du développement

- Code propre, modulaire, réutilisable et maintenable ; architecture cohérente ;
  technologies et dépendances existantes respectées.
- NestJS + Prisma côté API, React 19 + Mantine côté web,
  `packages/shared` pour les types/schémas zod partagés.
- Sécurité, performances, responsive, accessibilité, gestion des erreurs et des
  états de chargement.
- Aucune duplication, solution temporaire ni implémentation approximative.
- Ne jamais mettre à jour ou remplacer une dépendance sans vérifier les
  conséquences sur le reste du projet.

## 4. Fonctionnalités — implémentation complète

- Chaque fonctionnalité est entièrement développée : aucun bouton fictif, lien
  sans destination, formulaire non fonctionnel ou composant sans logique réelle.
- Toute fonctionnalité affichée doit être réellement branchée sur l'API et la
  base ; jamais de simulation visuelle. Si un consommateur backend n'existe pas
  encore, le signaler explicitement dans le compte rendu.
- Aucune fonctionnalité existante supprimée sans autorisation ; aucune règle
  métier modifiée arbitrairement ; aucune fonctionnalité non demandée ajoutée
  sans justification.

## 5. Méthodologie — phases obligatoires

1. **Analyse** : besoin, documents de référence, existant, contraintes,
   dépendances.
2. **Planification** : fichiers/modules concernés, risques de régression,
   tests à prévoir.
3. **Développement** : conventions, charte, architecture, fonctionnement réel.
4. **Tests** : voir §6.
5. **Corrections** : corriger la cause réelle, jamais le symptôme ; ne jamais
   masquer une erreur ni désactiver un test pour faire passer.
6. **Validation finale** : conformité cahier des charges + charte +
   fonctionnalités + stabilité, puis compte rendu.

## 6. Tests obligatoires avant de considérer une tâche terminée

### A. Fonctionnels
Chaque bouton cliqué et vérifié, chaque lien testé, chaque formulaire soumis
données valides **et** invalides, chaque filtre/recherche vérifié, chaque CRUD
contrôlé en base, chaque notification et message d'erreur vérifié, états de
chargement contrôlés.

### B. End-to-end
Parcours utilisateur complets (connexion → dashboard → module → CRUD →
vérification persistance) et scénarios alternatifs, erreurs, cas limites.

### C. API / backend
Frontend↔backend, routes et endpoints, méthodes HTTP, validations serveur,
permissions, gestion des erreurs API, cohérence des réponses, persistance.

### D. Base de données
Connexion, tables et relations, contraintes, CRUD, migrations, cohérence,
transactions, doublons.

### E. Dépendances / environnement
Versions, compatibilité, imports/exports, variables d'environnement, scripts,
absence de dépendances manquantes ou conflictuelles.

### F. UI/UX et responsive
Bureau, tablette, mobile : alignements, espacements, débordements, menus,
tableaux, formulaires, modales, lisibilité, interactions tactiles, charte.

### G. Sécurité et robustesse
Authentification, rôles/permissions, protection des données, validation des
entrées, gestion des erreurs, accès non autorisés, données sensibles.

### H. Non-régression
Après chaque modification : les fonctionnalités précédemment opérationnelles
(remontées, dépendances) continuent de fonctionner.

## 7. Environnement local

- Services Docker : `npm run services:up` / `services:down` / `services:reset`
  (`deploy/docker-compose.dev.yml` — PostgreSQL, Redis, MinIO, SFTPGo, Mailpit).
- Postgres : `localhost:5433`, base `cameraftp`.
- API `localhost:3000` (+ Swagger `/api/docs`), Vite `localhost:5173`,
  MinIO `localhost:9001`, SFTPGo `localhost:8080`, Mailpit `localhost:8025`.
- Comptes de dev : `admin / Admin123!` (tél. +237 672 747 688),
  `support / Support123!`, `client-demo / Demo123!`.
- OTP mocké en dev : `devCode` dans la réponse et bandeau orange à l'écran OTP.
- Branches : `develop` et `main` sont protégées — aucun commit ni push direct.
  Voir §12 pour le workflow Git obligatoire.
- Fausse caméras : `npm run fake-camera` (tools/fake-camera).
- Seed : `npx prisma migrate dev` puis `npm run seed`.

## 8. Git — règles de l'équipe (Camera_FTP_Guide_Git.pdf, v1.1)

- **Jamais de push direct sur `main` ou `develop`** : tout passe par une
  branche + pull request relue (règles de protection côté GitHub).
- **Branches** : une story Jira = une branche `feature/PH-xx-description` ou
  `fix/PH-xx-description`, créée depuis `develop` à jour. Courte durée
  (1-2 jours), rebasée sur `origin/develop` au moins une fois par jour.
- **Commits** : `type(module): PH-xx description` — types : feat, fix, test,
  docs, refactor, chore. Petits commits fréquents.
- **Avant chaque push** : `npm run lint`, `npm test`, `npm run build`.
- **PR** : vers `develop`, modèle `.github/pull_request_template.md` rempli,
  story Jira en « En revue », fusion « Squash and merge » après approbation
  (jamais sa propre PR sans relecteur). >400 lignes modifiées = trop gros.
- **Conflits** : `package-lock.json` → reprendre la version de develop puis
  `npm install` ; `prisma/schema.prisma` → une migration par PR, relecture
  requise ; rebase `git rebase origin/develop`, `git rebase --abort` en cas de
  doute.
- **Interdits** : `git push --force` sur branche partagée (seul
  `--force-with-lease` sur sa propre branche), commit de `.env`/secrets/
  credentials, images/vidéos/exports dans Git, merge de sa propre PR.
- **CODEOWNERS** : `/apps/web/` → @lionel-youassa ; identity/notifications →
  @wilDjems ; admin/retention/subscriptions/audit/prisma → Yvan (actuellement
  @Erika049 en attendant son identifiant) ; cameras/ingestion/deploy →
  @Erika049 ; video/portal/worker timelapse → @lionel-youassa ;
  packages/shared → @lionel-youassa @Erika049.

## 9. Gestion des contradictions

Si une demande contredit le cahier des charges, la charte ou l'architecture :
signaler clairement, expliquer les conséquences, proposer une solution
conforme, demander clarification si indispensable. Aucune décision arbitraire.

## 10. Compte rendu obligatoire après chaque intervention

Rapport structuré :

- **Travaux réalisés** : modifications et fonctionnalités implémentées.
- **Fichiers concernés** : créés, modifiés, supprimés.
- **Tests effectués** : unitaires, intégration, fonctionnels, E2E.
- **Résultats** : réussis / échoués / non exécutés / bloqués (environnement ou
  dépendance externe).
- **Anomalies corrigées** : origine et solution.
- **Dépendances** : modifications ou problèmes éventuels.
- **Conformité** : cahier des charges et charte graphique.
- **Points restants** : limitations, problèmes non résolus, tests impossibles.

Ne jamais prétendre avoir testé un élément sans l'avoir réellement exécuté.
Distinguer clairement : réussi, échoué, non exécuté, bloqué.

## 11. Règles fondamentales

- Jamais de tâche « terminée » sans vérification.
- Jamais de fonctionnalité partiellement opérationnelle présentée comme terminée.
- Jamais de bouton ou d'interaction fictif laissé dans le projet.
- Jamais d'erreur de compilation/exécution ignorée.
- Jamais de fonctionnalité existante supprimée sans autorisation.
- Jamais d'identité visuelle modifiée arbitrairement.
- Jamais de dépendance incompatible introduite.
- Jamais de problème masqué.
- Jamais de test déclaré réussi sans preuve d'exécution.

## 12. Workflow Git (guide du projet — obligatoire)

- **Jamais de commit ni push direct sur `develop` ou `main`** (branches
  protégées, approbation Erika requise). Tout travail se fait sur une branche
  dédiée, mergée par PR avec squash.
- Nommage des branches : `feature/PH-xx-description` ou `fix/PH-xx-description`
  pour les stories Jira ; `style/`, `chore/`, `docs/` pour les chantiers sans
  clé Jira (nom validé avec le porteur de projet).
- Messages de commit : `type(module): PH-xx description` quand une clé Jira
  existe, sinon `type(portee): description`.
- Pendant le travail : `git fetch origin && git rebase origin/develop`
  quotidiennement ; `--force-with-lease` uniquement, jamais `--force` sur une
  branche partagée.
- Une seule migration Prisma par PR ; le schéma est relu par Yvan.
- Ne jamais committer de secrets, `.env`, images, vidéos ou exports.
- `CODEOWNERS` dans `.github/` définit les relecteurs obligatoires.
