# Module `portal`

Responsable : Lionel YOUASSA

## Périmètre

- Tableau de bord client : caméras, états, dernières réceptions, volume, abonnement, vidéos.
- Liste des caméras autorisées.
- Galerie chronologique par caméra et par période.
- Filtres : aujourd'hui, hier, sept derniers jours, trente derniers jours, période personnalisée.
- Visionneuse d'image et navigation précédent/suivant.
- Téléchargement individuel et groupé.
- Signalement des périodes indisponibles ou hors droits.
- Compréhension des dossiers masqués ou archivés sans révéler les données d'autres clients.

## Règles

- Le client ne voit que ses propres caméras et images.
- Les dates indisponibles ou hors période autorisée sont clairement signalées.
- Les dossiers masqués ou archivés n'apparaissent pas dans la consultation ordinaire.
- Aucune information d'un autre client ne doit être déductible d'un message ou d'un identifiant.
- Les résultats respectent le fuseau horaire affiché.

## Dépendances

Modules `cameras`, `images`, `subscriptions`, `video`, `audit`.
