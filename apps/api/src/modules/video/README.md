# Module `video`

Responsable : Lionel YOUASSA

## Périmètre

- Formulaire de demande : caméra, date, heure de début, heure de fin, cadence, nom.
- Vérification de la propriété de la caméra et des droits sur la période.
- Vérification de la disponibilité des images.
- Détection d'une vidéo déjà générée pour la même caméra et la même période.
- Création et suivi des demandes de génération.
- Bibliothèque « Mes vidéos ».
- Lecture, téléchargement, suppression et régénération.
- Notification à la fin de la génération ou en cas d'échec.

## États d'une demande

`en_attente`, `en_cours`, `terminee`, `terminee_avec_avertissement`, `echec`, `annulee`.

## Règles

- Aucune image disponible : génération refusée avec un message explicite.
- Images manquantes : génération possible avec avertissement.
- Période déjà traitée : proposer la vidéo existante ou une nouvelle génération.
- Demande trop longue ou trop volumineuse : informer le client et appliquer les limites.
- Échec : conserver le statut et le motif, permettre une nouvelle tentative si possible.
- La suppression d'une vidéo ne supprime jamais les images originales.
- Le nombre de générations simultanées et les quotas dépendent de l'offre.

## Contrôles et erreurs

- Erreurs renvoyées par `AppException` : le portail reçoit le code et le message exacts
  (ex. `NO_IMAGES`, `PERIOD_TOO_LONG`, `VIDEO_ALREADY_EXISTS` avec `details.videoId`).
- Période maximale : `maxVideoPeriodHours` de l'offre, plafonnée à 24 h (une date, une heure
  de début, une heure de fin, §9.2) ; exposée au portail dans `/portal/offer`.
- Période accessible : conservation courante + prolongation de l'offre, à partir de minuit
  (heure de Douala), comme la galerie.
- Fin de génération : `VideoEventsConsumer` lit la file `video-events` du worker et
  `VideoNotifierService` prévient le client (`video.ready` avec l'avertissement des images
  manquantes, `video.failed` avec le motif ; console HOMNET pour les échecs).

## Cadences

5, 10, 15 (défaut) et 25 images par seconde. La cadence est indépendante de la fréquence de
capture de la caméra.

## Entités principales

`VideoRequest`, `Video`.

## Routes HTTP

Préfixe : `/api/v1/portal/videos`. Toutes les routes exigent un acteur client authentifié
(`request.user` avec le rôle `client`).

| Méthode  | Route           | Usage                                        |
| -------- | --------------- | -------------------------------------------- |
| `GET`    | `/preview`      | Aperçu d’une période et détection de doublon |
| `POST`   | `/`             | Création d’une demande de génération         |
| `GET`    | `/`             | Bibliothèque vidéo du client                 |
| `GET`    | `/:id`          | Détail d’une vidéo                           |
| `POST`   | `/:id/download` | Lien signé de téléchargement                 |
| `DELETE` | `/:id`          | Suppression logique de la vidéo              |

Les routes, paramètres, corps, schémas de réponse et erreurs principales sont documentés dans
Swagger sur `/api/docs`.

## Dépendances

BullMQ, MinIO, modules `images`, `cameras`, `subscriptions`, `notifications`, `audit`.
