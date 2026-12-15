# Dossier `.github`

Ce dossier centralise la configuration GitHub du projet.

| Élément                    | Rôle                                                            |
| -------------------------- | --------------------------------------------------------------- |
| `CODEOWNERS`               | Désigne les relecteurs obligatoires par dossier                 |
| `pull_request_template.md` | Modèle commun des pull requests                                 |
| `workflows/ci.yml`         | Intégration continue : installation, Prisma, lint, tests, build |

## CODEOWNERS et protection des branches

`@Erika049` est la seule propriétaire du code dans `CODEOWNERS`. Avec les rulesets ci-dessous,
toute fusion dans `develop` ou `main` demande donc son approbation. Les responsables de chaque
domaine (listés en commentaire dans `CODEOWNERS`) sont ajoutés à la main comme relecteurs de la PR.

Rulesets (Settings › Rules › Rulesets), un pour `develop` et un pour `main` :

| Réglage                               | Valeur                                                   |
| ------------------------------------- | -------------------------------------------------------- |
| Enforcement status                    | Active                                                   |
| Bypass list                           | Repository admin (permet à Erika de fusionner ses PR)    |
| Target branches                       | `develop` (ou `main`)                                    |
| Restrict deletions                    | Oui                                                      |
| Block force pushes                    | Oui                                                      |
| Require a pull request before merging | 1 approbation, « Require review from Code Owners » coché |
| Allowed merge methods                 | Squash                                                   |
| Require status checks to pass         | `build-test`                                             |

Les branches de travail (`feature/...`, `fix/...`, `chore/...`, `docs/...`) ne sont pas protégées :
chacun y pousse librement, puis ouvre une PR vers `develop`.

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
