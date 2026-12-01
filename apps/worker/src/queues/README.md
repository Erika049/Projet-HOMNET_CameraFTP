# Files de tâches

Chaque sous-dossier correspond à une file BullMQ.

| File            | Responsable | Déclenchement          | Résultat                                   |
| --------------- | ----------- | ---------------------- | ------------------------------------------ |
| `timelapse`     | Lionel      | Demande client         | Vidéo dans MinIO, statut mis à jour        |
| `retention`     | Yvan        | Planification nocturne | Archivage, masquage, suppression contrôlée |
| `notifications` | Wilfried    | Événement métier       | Message WhatsApp, SMS, e-mail ou portail   |
| `exports`       | Yvan        | Demande validée        | Archive préparée et mise à disposition     |

## Règles communes

- Nom de job explicite et versionné.
- Charge utile minimale : identifiants et paramètres, jamais de contenu binaire.
- Idempotence obligatoire.
- Nombre de tentatives et backoff définis par file.
- Les échecs définitifs sont conservés avec un motif.
- Les jobs sont tracés dans les logs et, pour les actions sensibles, dans l'audit.
