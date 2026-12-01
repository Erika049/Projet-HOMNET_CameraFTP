# Module `images`

Responsable : Erika DZEMAZO

## Périmètre

- Gestion des métadonnées d'image : client, caméra, dates, nom, format, dimensions, taille,
  statut.
- Recherche chronologique par caméra et par période.
- Accès contrôlé aux fichiers stockés dans MinIO.
- Génération d'URLs signées de courte durée.
- Téléchargement individuel ou groupé dans les limites autorisées.
- Distinction entre original, copie compressée et éléments dérivés.

## Règles

- Aucune image n'est publique par défaut.
- Chaque consultation et chaque téléchargement vérifient les droits.
- Un client ne peut jamais accéder à une image d'un autre client.
- Les dates de capture, de réception, d'archivage et de suppression sont distinctes.
- Les statuts possibles sont : disponible, en contrôle, archivée, masquée, supprimée.
- Les listes sont paginées et filtrables.
- Le volume et la durée de conservation dépendent de l'offre.

## Entités principales

`Image`, `ImageFolder` ou `DailyFolder`.

## Dépendances

MinIO, Prisma, module `cameras`, module `subscriptions`, module `audit`.
