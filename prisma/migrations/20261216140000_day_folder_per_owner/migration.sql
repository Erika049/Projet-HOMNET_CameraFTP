-- CAM-07 (§6.4, PC-9) : transfert de propriété d'une caméra.
-- Un dossier du jour appartient à un seul client. Le jour d'un transfert, les images du
-- nouveau propriétaire ouvrent leur propre dossier au lieu de rejoindre celui de l'ancien
-- (qu'il ne doit pas voir et qui sera supprimé 30 jours après le transfert).
-- Aucune donnée existante ne viole la nouvelle contrainte : (camera_id, day) était déjà unique.
-- Aucune donnée supprimée. Retour arrière (seulement si aucun transfert n'a eu lieu le jour
-- même, sinon deux dossiers existent pour une caméra et un jour) :
--   DROP INDEX "public"."day_folders_camera_id_client_id_day_key";
--   CREATE UNIQUE INDEX "day_folders_camera_id_day_key" ON "public"."day_folders"("camera_id", "day");

-- DropIndex
DROP INDEX "public"."day_folders_camera_id_day_key";

-- CreateIndex
CREATE UNIQUE INDEX "day_folders_camera_id_client_id_day_key" ON "public"."day_folders"("camera_id", "client_id", "day");
