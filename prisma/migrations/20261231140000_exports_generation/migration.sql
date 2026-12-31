-- CON-05 : motif d'échec de génération d'une archive d'export.
ALTER TABLE "export_requests" ADD COLUMN "failure_reason" VARCHAR(255);

-- PC-9 : date de suppression des images d'un client résilié, à la fin de sa fenêtre d'export.
ALTER TABLE "clients" ADD COLUMN "images_purged_at" TIMESTAMPTZ(6);
