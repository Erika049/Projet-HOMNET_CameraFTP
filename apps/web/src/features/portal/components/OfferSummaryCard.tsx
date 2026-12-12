import { Badge, Group, Paper, Stack, Text } from "@mantine/core";
import { formatDate, formatFrequencyLabel } from "../../../lib/format";
import type { Offer } from "../types";

function OfferRow({ label, value }: { label: string; value: string }) {
  return (
    <Group justify="space-between" gap="sm" wrap="nowrap">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text size="sm" fw={600} ta="right">
        {value}
      </Text>
    </Group>
  );
}

export function OfferSummaryCard({ offer }: { offer: Offer }) {
  return (
    <Paper withBorder radius="md" p="lg">
      <Group justify="space-between" mb="md">
        <Text fw={700}>Mon abonnement</Text>
        <Badge variant="light" color="blue">
          {offer.name}
        </Badge>
      </Group>
      <Stack gap="sm">
        <OfferRow label="Expire le" value={formatDate(offer.renewalAt)} />
        <OfferRow
          label="Conservation"
          value={`${offer.retentionStandardDays} jours + ${offer.retentionExtraDays} jours`}
        />
        <OfferRow
          label="Fréquence max."
          value={`${formatFrequencyLabel(offer.maxFrequencySeconds)} · ${offer.maxResolution}`}
        />
        <OfferRow label="Stockage" value={offer.storageLabel} />
        <OfferRow label="Assistance" value={offer.supportLabel} />
      </Stack>
    </Paper>
  );
}
