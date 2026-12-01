# Migrations

Ce dossier contient les migrations Prisma versionnées.

## Règles

- Une migration correspond à un changement de schéma clairement identifié.
- Le nom de la migration est explicite : `add_camera_transfer_account`, `add_image_received_at`.
- Le SQL généré est relu avant commit.
- Une migration déjà fusionnée n'est jamais modifiée.
- Les migrations destructives sont accompagnées d'une sauvegarde et d'une procédure de retour.
- La CI exécute `prisma generate`, pas les migrations sur une base partagée.
- Sur le serveur de recette et en production, les migrations sont appliquées avec
  `prisma migrate deploy`.
