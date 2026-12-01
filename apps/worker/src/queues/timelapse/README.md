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
7. Notifier le client.

## Règles

- Aucune image : la demande échoue avec un motif explicite.
- Images manquantes : la vidéo est produite et signalée comme partielle.
- Les images originales ne sont jamais modifiées ni supprimées.
- La cadence est indépendante de la fréquence de capture.
- Une nouvelle exécution du même job ne crée pas de doublon.
