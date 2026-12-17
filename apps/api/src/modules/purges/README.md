# Module `purges`

Purges automatiques des données arrivées à échéance. `PurgesScheduler` les lance chaque heure
(premier passage une minute après le démarrage), sous un verrou Redis (`lock:purges`) : une
seule instance de l'API purge à la fois. Chaque purge est idempotente et reprend là où la
précédente s'est arrêtée ; un échec est journalisé et repris au passage suivant.

## Images d'avant transfert : J+30 (CON-08, PC-9)

`FormerImagesPurgeService` traite les transferts de caméra (CAM-07) dont
`old_images_delete_at` (transfert + 30 jours) est passé et `old_images_purged_at` vide.

- Concerne les images de l'**ancien propriétaire** de la caméra reçues **avant** le transfert ;
  celles du nouveau propriétaire ne sont jamais touchées.
- Supprime les fichiers MinIO (original, vignette, version compressée) **puis** les lignes
  `images` : si MinIO échoue, aucune ligne n'est retirée. Les dossiers du jour sont recalculés ;
  un dossier vidé passe à `retention_stage = DELETED` avec `deleted_at` (historique conservé).
- Suppression contrôlée (CON-04) :
  - export de l'ancien propriétaire non terminé sur la caméra (demandé, approuvé, en cours) :
    rien n'est supprimé, nouvel essai au passage suivant ;
  - protection des preuves demandée ou en vigueur : les images de sa période (date de capture,
    à défaut de réception) sont gardées ; le transfert reste ouvert et ses images sont purgées au
    passage qui suit la fin de la protection.
- Caméra revenue à l'ancien propriétaire avant J+30 : ses images restent les siennes et suivent
  la conservation ordinaire de son offre.
- Audit `camera.former_images_purged` (acteur « Système ») : transfert, résultat, images
  supprimées et gardées.
- Côté portail, l'ancien propriétaire perd l'accès à J+30 (« Caméras transférées »), même si
  des images protégées restent en attente.

## Quarantaine (CAM-04)

`QuarantinePurgeService` supprime les fichiers refusés à la réception (`quarantine/<caméra>/…`)
déposés depuis plus de `reception.quarantine_retention_days` jours (Paramètres → Réception,
30 jours par défaut, de 1 à 365). La date de dépôt dans MinIO fait foi : un fichier sans ligne
de journal est purgé aussi. Le journal de réception est conservé ; seul son lien
`quarantine_key` vers le fichier supprimé est effacé. Audit `reception.quarantine_purged`.
