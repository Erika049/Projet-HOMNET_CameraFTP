# Module `ingestion`

Responsable : Erika DZEMAZO

## Périmètre

- Réception des notifications de dépôt envoyées par SFTPGo.
- Vérification que l'émetteur correspond à une caméra enregistrée et autorisée.
- Validation du fichier comme image exploitable.
- Application des limites de l'offre et de la configuration.
- Extraction des métadonnées de capture lorsqu'elles sont disponibles.
- Enregistrement de la date de réception.
- Détection et signalement des doublons.
- Rejet ou isolement des fichiers non conformes.
- Classement logique par client, caméra, année, mois et jour.

## Règles

- Un fichier incomplet ou non conforme n'est jamais présenté comme une image disponible.
- Taille maximale : 5 Mo, valeur configurable.
- Formats obligatoires : JPEG et PNG. BMP et WebP sont optionnels.
- Les rejets sont inscrits dans le journal de réception.
- Les originaux sont préservés.
- La première réception valide fait passer la caméra à l'état `active`.
- La date de dernière réception est mise à jour à chaque réception valide.

## Entités principales

`Image`, `IngestionEvent`, `Incident`.

## Dépendances

SFTPGo, MinIO, Prisma, `sharp`, module `cameras`, module `audit`.
