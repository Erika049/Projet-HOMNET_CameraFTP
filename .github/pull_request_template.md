## Story Jira

<!-- Remplacer XX par le numéro du ticket. Exemple : PH-17 -->
PH-XX — 

## Ce qui a été fait

-
-

## Comment tester

<!-- Les étapes que le relecteur doit suivre sur sa machine. -->
1. `npm run services:up`
2.
3.

## Captures d'écran (front-end)

<!-- Glisser les images ici, ou supprimer cette section si la PR ne touche pas l'interface. -->

## Vérifications avant de demander une relecture

- [ ] La branche est à jour avec `develop` (`git fetch && git rebase origin/develop`)
- [ ] `npm run lint` et `npm test` passent en local
- [ ] Les critères de la story Jira sont respectés (et le critère de recette REC-xxx lié, s'il y en a un)
- [ ] Pas de secret, mot de passe ou fichier `.env` dans le code
- [ ] Si le schéma Prisma change : une seule migration, et Yvan est en relecteur
- [ ] La documentation est à jour si nécessaire (README, Swagger, CONTRIBUTING)
