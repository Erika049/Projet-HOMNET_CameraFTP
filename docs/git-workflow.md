# Workflow Git et collaboration

## 1. Principe

Un seul dépôt pour le front-end, le back-end, le worker et le déploiement. Une branche par story
Jira, une pull request par story, une relecture par un collègue.

## 2. Pourquoi pas une branche par personne

Une branche longue par personne retarde l'intégration et provoque des conflits importants. Des
branches courtes, intégrées chaque jour, font apparaître les problèmes quand ils sont encore
petits. C'est pour cette raison que le dépôt est un monorepo et que les branches suivent les
stories, pas les personnes.

## 3. Branches

| Branche                     | Rôle                               | Qui écrit                                           |
| --------------------------- | ---------------------------------- | --------------------------------------------------- |
| `main`                      | Version livrable à HOMNET          | Personne directement, pull request depuis `develop` |
| `develop`                   | Code intégré et déployé en recette | Personne directement, pull request uniquement       |
| `feature/PH-xx-description` | Une story Jira                     | Personne assignée                                   |
| `fix/PH-xx-description`     | Correction d'un bug                | Personne qui corrige                                |

Chaque story part de `develop` et revient dans `develop` par une pull request.

## 4. Nommage

| Élément      | Règle                             | Exemple                                        |
| ------------ | --------------------------------- | ---------------------------------------------- |
| Branche      | Clé Jira obligatoire              | `feature/PH-17-galerie`                        |
| Commit       | `type(module): PH-xx description` | `feat(portal): PH-17 galerie chronologique`    |
| Pull request | `[PH-xx] Titre`                   | `[PH-17] Galerie chronologique et visionneuse` |
| Version      | Fin de sprint                     | `v0.1`, `v0.2`, `v0.3`, `v1.0`                 |

Types de commit : `feat`, `fix`, `test`, `docs`, `refactor`, `chore`.

## 5. Cycle quotidien

```bash
git switch develop
git pull
git switch -c feature/PH-17-galerie
git add .
git commit -m "feat(portal): PH-17 galerie chronologique"
git fetch origin
git rebase origin/develop
git push -u origin feature/PH-17-galerie
```

Après un rebase sur une branche déjà poussée :

```bash
git push --force-with-lease
```

## 6. Cycle d'une story

1. Passer la story à `En cours` dans Jira.
2. Créer la branche depuis `develop`.
3. Développer et tester en local.
4. Pousser et ouvrir une pull request vers `develop`.
5. Remplir le modèle de pull request et passer la story à `En revue`.
6. La CI s'exécute. Le relecteur commente ou approuve.
7. Corriger si besoin, puis fusionner en `Squash and merge` et supprimer la branche.
8. Vérifier sur le serveur de recette, puis passer la story à `Terminé`.

## 7. Règles de revue

- Relire dans les 24 heures : une pull request en attente bloque son auteur.
- Vérifier le critère de recette, l'isolation entre clients, l'absence de secrets et les tests.
- Préférer les petites pull requests. Plus de 400 lignes modifiées, c'est trop.
- Ne jamais fusionner sa propre pull request sans approbation.
- La CI doit être verte avant fusion.

## 8. Configuration Git

```bash
git config --global user.name "Prénom Nom"
git config --global user.email "email-du-compte-github"
git config --global pull.rebase true
git config --global init.defaultBranch main
git config --global core.autocrlf input
```

Sous Windows, `core.autocrlf true` peut être utilisé. Le fichier `.gitattributes` force les fins
de ligne LF pour les fichiers texte du dépôt.

Utiliser une clé SSH ou `gh auth login` pour éviter de saisir un mot de passe à chaque push.

## 9. Conflits

| Source                           | Règle                                                                                                          |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `prisma/schema.prisma`           | Une migration par pull request, relecture par Yvan, rebase avant migration                                     |
| `package-lock.json`              | Ne jamais corriger à la main. Reprendre la version de `develop`, relancer `npm install`, committer le résultat |
| `packages/shared`, routes, menus | Prévenir l'équipe avant modification et garder les changements petits                                          |
| Branche ancienne                 | Rebase quotidien. Une branche de plus de 3 jours doit être découpée                                            |

Résolution pendant un rebase :

```bash
git fetch origin
git rebase origin/develop
git add <fichier>
git rebase --continue
git rebase --abort
```

## 10. Interdictions

- Pousser directement sur `main` ou `develop`.
- Committer `.env`, un mot de passe, une clé d'API ou un jeton WhatsApp ou SMS.
- Utiliser `git push --force` sur une branche partagée.
- Garder une branche ouverte plusieurs jours sans la pousser ni la rebaser.
- Committer des images, des vidéos ou des exports : ils vont dans MinIO, jamais dans Git.

## 11. Versions

| Version | Moment                        |
| ------- | ----------------------------- |
| `v0.1`  | Fin du Sprint 1               |
| `v0.2`  | Fin du Sprint 2               |
| `v0.3`  | Fin du Sprint 3               |
| `v1.0`  | Livraison du 18 décembre 2026 |

La version `v1.0` est livrée depuis `main` après déroulement des 26 critères de recette sur le
serveur de recette.
