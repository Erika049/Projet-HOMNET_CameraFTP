# Module `subscriptions`

Responsable : Yvan TCHAKAM

## Périmètre

- Définition et paramétrage des offres commerciales.
- Gestion des abonnements et de leurs états.
- Application des droits associés : nombre de caméras, stockage, vidéos, exports, support.
- Historique des changements d'offre avec date d'effet.
- Détection des dépassements de limites.
- Conséquences des changements d'offre et des résiliations.

## États d'un abonnement

`actif`, `en_periode_de_grace`, `expire`, `suspendu`, `resilie`.

## Règles

- Aucune valeur commerciale n'est codée en dur : offres, quotas et limites sont paramétrables.
- Offre Standard : 5 Go de stockage, 2 MP maximum.
- Offre Premium : stockage illimité, 4 MP maximum.
- Offre Entreprise : sur devis.
- Une caméra qui envoie plus vite que son offre : les images en trop sont ignorées et une alerte
  est émise au client et à l'administrateur.
- Une montée en gamme applique les nouveaux droits.
- Une baisse de gamme ou une résiliation informe clairement des conséquences sur les archives.
- Les changements sont historisés avec leur date d'effet.

## Entités principales

`Plan` ou `Offer`, `Subscription`, `SubscriptionChange`, `Quota`.
