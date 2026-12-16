# File `timelapse`

Responsable : Lionel YOUASSA

## Rôle

Transformer une demande de vidéo en timelapse téléchargeable.

## Étapes

1. Charger la demande et vérifier qu'elle est toujours valide.
2. Récupérer les images de la caméra et de la période dans MinIO.
3. Ordonner les images chronologiquement.
4. Générer la vidéo avec FFmpeg à la cadence demandée.
5. Stocker la vidéo dans MinIO.
6. Mettre à jour la demande : terminée ou terminée avec avertissement.
7. Signaler la fin dans la file `video-events` (`READY` ou `FAILED`) : l'API prévient le
   client (`video.ready`, `video.failed`, cahier des charges §9.4).

## Règles

- Aucune image : la demande échoue avec un motif explicite.
- Images manquantes : la vidéo est produite et signalée comme partielle.
- Les images originales ne sont jamais modifiées ni supprimées.
- La cadence est indépendante de la fréquence de capture.
- Une nouvelle exécution du même job ne crée pas de doublon.
- Tentatives (`TIMELAPSE_ATTEMPTS`, 3) : entre deux tentatives la demande redevient « en
  attente » ; l'échec n'est enregistré et notifié qu'à la dernière.
- FFmpeg absent (`ENOENT`) : échec définitif immédiat, sans nouvelle tentative, motif
  `VIDEO_ENGINE_UNAVAILABLE`. Le démarrage du worker vérifie FFmpeg (`FFMPEG_PATH`).
- Motifs présentés au client : `NO_IMAGES`, `IMAGES_UNREADABLE`, `TIMELAPSE_FAILED`,
  `VIDEO_ENGINE_UNAVAILABLE` ; le détail technique (stderr FFmpeg) reste dans les journaux.
