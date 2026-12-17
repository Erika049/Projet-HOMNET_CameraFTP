import { Anchor, Paper, Stack, Text, TextInput } from "@mantine/core";
import {
  CLIENT_STATUS_LABELS,
  type ClientStatus,
  type GlobalSearchResult,
} from "@camera-ftp/shared";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ErrorState } from "../../../components/feedback/ErrorState";
import { LoadingState } from "../../../components/feedback/LoadingState";
import { PageHeader } from "../../../components/layout/PageHeader";
import { IconSearch } from "../../../components/ui-icons";
import { consoleApi } from "../../../lib/api/console";
import { formatDate, formatDateTime } from "../../../lib/identity-format";

const REQUEST_KIND = { EXPORT: "Export", EVIDENCE: "Protection des preuves" } as const;

interface Row {
  key: string;
  to: string;
  title: string;
  detail: string;
}

function Section({ title, rows }: { title: string; rows: Row[] | null }) {
  // null : catégorie non autorisée pour ce profil, elle n'est pas affichée.
  if (rows === null) return null;
  return (
    <Paper withBorder radius="md" p="lg">
      <Text size="xs" fw={600} tt="uppercase" c="dimmed" mb="sm" style={{ letterSpacing: 0.5 }}>
        {title} ({rows.length})
      </Text>
      {rows.length === 0 ? (
        <Text size="sm" c="dimmed">
          Aucun résultat.
        </Text>
      ) : (
        <Stack gap={0}>
          {rows.map((r) => (
            <div
              key={r.key}
              style={{ padding: "10px 0", borderTop: "1px solid var(--mantine-color-gray-1)" }}
            >
              <Anchor component={Link} to={r.to} fw={600} size="sm">
                {r.title}
              </Anchor>
              <Text size="xs" c="dimmed">
                {r.detail}
              </Text>
            </div>
          ))}
        </Stack>
      )}
    </Paper>
  );
}

const archiveLink = (clientId: string, cameraId: string) =>
  `/admin/archivage?clientId=${clientId}&cameraId=${cameraId}`;

/** Lignes affichées par catégorie, avec le lien vers l'écran qui détaille l'élément. */
export function searchSections(r: GlobalSearchResult): { title: string; rows: Row[] | null }[] {
  return [
    {
      title: "Clients",
      rows:
        r.clients?.map((c) => ({
          key: c.id,
          to: `/admin/clients/${c.id}`,
          title: c.name,
          detail: `${c.code} · ${c.login} · ${CLIENT_STATUS_LABELS[c.status as ClientStatus] ?? c.status}`,
        })) ?? null,
    },
    {
      title: "Caméras",
      rows:
        r.cameras?.map((c) => ({
          key: c.id,
          to: `/admin/cameras?q=${encodeURIComponent(c.serialNumber)}`,
          title: c.name,
          detail: [c.serialNumber, c.clientName ?? "Sans client"].join(" · "),
        })) ?? null,
    },
    {
      title: "Dossiers",
      rows:
        r.folders?.map((f) => ({
          key: f.id,
          to: archiveLink(f.clientId, f.cameraId),
          title: `${formatDate(f.day)} · ${f.cameraName}`,
          detail: `${f.clientName} · ${f.imageCount} image${f.imageCount > 1 ? "s" : ""}`,
        })) ?? null,
    },
    {
      title: "Images",
      rows:
        r.images?.map((i) => ({
          key: i.id,
          to: archiveLink(i.clientId, i.cameraId),
          title: i.originalFilename,
          detail: `${i.clientName} · ${i.cameraName} · ${formatDateTime(i.capturedAt)}`,
        })) ?? null,
    },
    {
      title: "Vidéos",
      rows:
        r.videos?.map((v) => ({
          key: v.id,
          to: `/admin/clients/${v.clientId}`,
          title: v.name,
          detail: `${v.clientName} · ${v.cameraName} · ${formatDate(v.createdAt)}`,
        })) ?? null,
    },
    {
      title: "Demandes",
      rows:
        r.requests?.map((d) => ({
          key: `${d.kind}-${d.id}`,
          to: `/admin/demandes?tab=${d.tab}&id=${d.kind}-${d.id}`,
          title: `${REQUEST_KIND[d.kind]} · ${d.clientName}`,
          detail: [d.cameraName, `reçue le ${formatDate(d.receivedAt)}`]
            .filter(Boolean)
            .join(" · "),
        })) ?? null,
    },
  ];
}

/**
 * Recherche rapide de la console (ADM-03, §11.3) : clients, caméras, dossiers, images, vidéos et
 * demandes. Seules les catégories autorisées pour le profil sont cherchées par l'API.
 */
export function GlobalSearchPage() {
  const [params, setParams] = useSearchParams();
  const q = (params.get("q") ?? "").trim();
  const [term, setTerm] = useState(q);
  useEffect(() => setTerm(q), [q]);

  const result = useQuery({
    queryKey: ["admin", "search", q],
    queryFn: () => consoleApi.search(q),
    enabled: q.length >= 2,
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setParams(term.trim() ? { q: term.trim() } : {});
  };

  let body: ReactNode;
  if (q.length < 2) {
    body = (
      <Text size="sm" c="dimmed">
        Saisissez au moins 2 caractères : nom ou code client, caméra, numéro de série, nom de
        fichier, date d&apos;un dossier (JJ/MM/AAAA), référence d&apos;incident…
      </Text>
    );
  } else if (result.isLoading) {
    body = <LoadingState />;
  } else if (result.isError) {
    body = <ErrorState message={result.error.message} onRetry={() => void result.refetch()} />;
  } else if (result.data) {
    body = (
      <Stack gap="md">
        {searchSections(result.data).map((s) => (
          <Section key={s.title} title={s.title} rows={s.rows} />
        ))}
      </Stack>
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader
        title="Recherche"
        subtitle={q.length >= 2 ? `Résultats pour « ${q} »` : "Recherche dans la console"}
      />
      <form onSubmit={submit} role="search">
        <TextInput
          type="search"
          aria-label="Terme recherché"
          placeholder="Client, caméra, fichier, date, incident…"
          leftSection={<IconSearch size={16} />}
          value={term}
          onChange={(e) => setTerm(e.currentTarget.value)}
          maw={480}
        />
      </form>
      {body}
    </Stack>
  );
}
