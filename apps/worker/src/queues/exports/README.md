# File `exports`

Responsable : Yvan TCHAKAM

## Emplacement

La génération des exports (CON-05, cahier des charges §10.6, PC-9) ne tourne pas dans le
worker : c'est une tâche planifiée de l'API, protégée par un verrou Redis
(`apps/api/src/modules/exports/`, passage chaque minute). Il n'y a pas de file BullMQ `exports`.

## Cycle d'une demande

| Statut       | Signification                                                                  |
| ------------ | ------------------------------------------------------------------------------ |
| `REQUESTED`  | Demande du client, à valider par HOMNET (console → Demandes)                   |
| `APPROVED`   | Validée (ou créée par HOMNET, validée d'office), en file de génération         |
| `PROCESSING` | Archive en cours de construction                                               |
| `READY`      | Archive disponible 7 jours (`download_until`), par lien signé                  |
| `EXPIRED`    | Délai de 7 jours écoulé : archive supprimée de MinIO                           |
| `FAILED`     | Aucune image conservée sur la période, ou erreur : motif dans `failure_reason` |
| `REJECTED`   | Refusée par HOMNET, avec motif                                                 |

## Fenêtres d'export (PC-9)

`export-window.service.ts` détermine le cadre (`origin`) et refuse la création comme la
validation hors fenêtre :

- caméra transférée : anciennes images exportables par l'ancien propriétaire jusqu'à J+30 ;
- client résilié : jusqu'à `clients.export_ends_at` (30 jours après la fermeture de l'accès) ;
- abonnement expiré : 90 jours après l'expiration ;
- sinon, client actif : demande du client ou export créé par HOMNET.

## Génération

`export-generation.service.ts` :

1. Reprend les générations interrompues (`PROCESSING` sans signe de vie depuis une heure).
2. Réserve la plus ancienne demande `APPROVED` (mise à jour conditionnelle).
3. Lit les images disponibles de la période (originaux ou copies compressées), y compris celles
   qui ne sont plus dans l'espace courant du client, et les ajoute une à une à un ZIP construit
   en flux vers MinIO : `<espace client>/exports/<demande>.zip`, entrées
   `<caméra>/<jour>/<horodatage>-<id>.<ext>` (heure de Douala), sans recompression.
4. Ajoute `manifeste.csv` (séparateur `;`, UTF-8) : fichier, caméra, capture, réception, format,
   dimensions, taille, empreinte SHA-256 de l'original reçu, copie compressée ou non.
5. Passe la demande à `READY` (taille, `ready_at`, `download_until` = +7 jours).
6. Supprime les archives arrivées au terme des 7 jours (`EXPIRED`).

## Traçabilité et notifications

- Audit : `export.created`, `export.approved`, `export.rejected`, `export.generated`,
  `export.failed`, `export.expired`, `file.link_issued` (chaque lien émis).
- Notifications : `export.ready` et `export.failed` pour les demandes du client et les exports
  créés par HOMNET pour un client actif ; un client résilié n'a plus d'accès, HOMNET lui remet
  l'archive téléchargée depuis la console.

## Règles

- Les données d'un autre client ne peuvent jamais entrer dans l'archive (filtre par client).
- L'export ne modifie ni ne supprime les images.
- Une demande en cours d'export reporte la suppression des images concernées (réglage
  « Vérifier les exports et preuves avant suppression »).
