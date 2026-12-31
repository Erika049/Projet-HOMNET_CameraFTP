-- Suppression d'une notification par son destinataire : masquée de la cloche et de la page
-- Notifications, conservée dans l'historique des envois (NOT-02).
ALTER TABLE "notifications" ADD COLUMN "dismissed_at" TIMESTAMPTZ(6);
