# Dossier `.github`

Ce dossier centralise la configuration GitHub du projet.

| Élément                    | Rôle                                                            |
| -------------------------- | --------------------------------------------------------------- |
| `CODEOWNERS`               | Désigne les relecteurs obligatoires par dossier                 |
| `pull_request_template.md` | Modèle commun des pull requests                                 |
| `workflows/ci.yml`         | Intégration continue : installation, Prisma, lint, tests, build |

## CODEOWNERS

Le fichier utilise les identifiants GitHub de l'équipe : `@Erika049`, `@wilDjems` et
`@lionel-youassa`. L'identifiant d'Yvan n'étant pas encore connu, ses dossiers (`prisma/`,
`retention`, `subscriptions`, `admin`, `audit`) sont confiés à `@Erika049` en attendant : les remplacer
par son identifiant dès qu'il est connu et qu'il a accès au dépôt.

Pour que ces relectures soient **obligatoires**, activer dans les réglages de la branche `develop`
(Settings › Branches) l'option « Require review from Code Owners ».

## CI

La CI se déclenche sur les pull requests vers `develop` et `main`, ainsi que sur les push vers
`develop`. Elle exécute :

1. installation des dépendances : `npm ci` si `package-lock.json` existe, sinon `npm install` ;
2. `npx prisma generate` : génération du client Prisma ;
3. `npm run lint --if-present` ;
4. `npm test --if-present` ;
5. `npm run build --if-present`.

Le `package-lock.json` n'est pas encore présent dans le squelette initial. La première personne
qui exécute `npm install` doit le committer. À partir de ce moment, la CI et tous les postes
utilisent `npm ci`.

Les options `--if-present` permettent au squelette de passer la CI tant que les scripts ne sont
pas encore implémentés. Elles pourront être retirées lorsque les trois applications disposeront
de leurs scripts définitifs.

## Protection des branches

Configuration recommandée sur GitHub :

- `main` : fusion uniquement par pull request depuis `develop`, une approbation obligatoire,
  CI verte, historique linéaire.
- `develop` : fusion uniquement par pull request, une approbation obligatoire, CI verte.
- Interdire le force-push et la suppression des deux branches.
- Exiger la mise à jour de la branche avant fusion.
