import { Paper, Text } from "@mantine/core";

/** Espace client sans abonnement (réponse 404 PORTAL_OFFER_NOT_FOUND de l'API). */
export function NoOfferCard({ title = "Mon abonnement" }: { title?: string }) {
  return (
    <Paper withBorder radius="md" p="lg">
      <Text fw={700} mb={6}>
        {title}
      </Text>
      <Text size="sm" c="dimmed">
        Aucune offre n'est encore associée à votre espace. Votre interlocuteur HOMNET l'activera dès
        la souscription.
      </Text>
    </Paper>
  );
}
