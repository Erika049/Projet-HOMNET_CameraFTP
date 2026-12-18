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

## Cycle de vie (ABO-02)

| État           | Passage                                                                   | Conséquences                                                                                                |
| -------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `ACTIVE`       | attribution, renouvellement, reprise                                      | toutes les fonctionnalités de l'offre                                                                       |
| `GRACE_PERIOD` | automatique à l'échéance (`endsAt`)                                       | réception des images maintenue jusqu'à `graceEndsAt` = échéance + `GRACE_PERIOD_DAYS` (30 j)                |
| `EXPIRED`      | automatique à `graceEndsAt`                                               | réception des images (worker) et génération de vidéos arrêtées ; données consultables selon la conservation |
| `SUSPENDED`    | admin, motif obligatoire (`POST /admin/clients/:id/subscription/suspend`) | comme expiré, jusqu'à `.../resume` ; le renouvellement ne lève pas la suspension                            |
| `TERMINATED`   | résiliation (module `clients`)                                            | règles de fin de contrat                                                                                    |

- `SubscriptionLifecycleScheduler` exécute `SubscriptionLifecycleService.advance()` toutes les
  15 minutes, sous verrou Redis `lock:subscription-lifecycle`.
- Rappels `subscription.expiring` à J-30 et J-7 (`SUBSCRIPTION_EXPIRY_NOTICE_DAYS`) : un seul
  par seuil et par période (déduplication Redis).
- Notifications client : `subscription.grace_started`, `subscription.expired`,
  `subscription.suspended`, `subscription.resumed`. Chaque passage est audité (acteur
  « Système » pour les passages automatiques).
- Limites appliquées : caméras à la création, au transfert et à la remise en service
  (`assertCameraCapacity`) ; demandes d'export par mois calendaire (`EXPORT_MONTHLY_LIMIT`).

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
