import { Box, Paper, Text, TextInput, UnstyledButton } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import type { GlobalSearchResults } from "@camera-ftp/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { IconSearch } from "../../../components/ui-icons";
import { consoleApi } from "../../../lib/api/console";

interface Hit {
  key: string;
  title: string;
  subtitle: string;
  to: string;
}

const GROUPS: { prefix: string; label: string }[] = [
  { prefix: "client-", label: "Clients" },
  { prefix: "camera-", label: "Caméras" },
  { prefix: "folder-", label: "Dossiers" },
  { prefix: "request-", label: "Demandes" },
  { prefix: "video-", label: "Vidéos" },
];

function hitsOf(results: GlobalSearchResults | undefined): Hit[] {
  if (!results) return [];
  return [
    ...results.clients.map((c) => ({
      key: `client-${c.id}`,
      title: c.companyName,
      subtitle: `${c.code} · ${c.login}`,
      to: `/admin/clients/${c.id}`,
    })),
    ...results.cameras.map((c) => ({
      key: `camera-${c.id}`,
      title: c.name,
      subtitle: `${c.serialNumber}${c.clientName ? ` · ${c.clientName}` : ""}`,
      to: `/admin/cameras?search=${encodeURIComponent(c.name)}`,
    })),
    ...results.folders.map((f) => ({
      key: `folder-${f.id}`,
      title: `${f.cameraName ?? "Dossier"} · ${f.day}`,
      subtitle: `${f.clientName ?? "-"} · ${f.imageCount} image${f.imageCount > 1 ? "s" : ""}`,
      to: "/admin/archivage",
    })),
    ...results.requests.map((r) => ({
      key: `request-${r.kind}-${r.id}`,
      title: `${r.kind === "EXPORT" ? "Export" : "Preuves"} · ${r.clientName ?? "-"}`,
      subtitle: `${r.cameraName ?? "Toutes les caméras"} · ${r.status}`,
      to: "/admin/demandes",
    })),
    ...results.videos.map((v) => ({
      key: `video-${v.id}`,
      title: v.name,
      subtitle: `${v.clientName ?? "-"} · ${v.cameraName ?? "-"}`,
      to: v.clientId ? `/admin/clients/${v.clientId}` : "/admin/cameras",
    })),
  ];
}

/** Recherche globale de la console (ADM-03) : saisie dans l'en-tête, résultats groupés par type. */
export function GlobalSearch() {
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [debounced] = useDebouncedValue(value.trim(), 300);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  const { data, isFetching } = useQuery({
    queryKey: ["admin", "search", debounced],
    queryFn: () => consoleApi.search(debounced),
    enabled: debounced.length >= 2,
    placeholderData: keepPreviousData,
  });

  const hits = hitsOf(data);
  const show = open && debounced.length >= 2;

  const go = (to: string) => {
    setOpen(false);
    setValue("");
    navigate(to);
  };

  return (
    <Box ref={rootRef} pos="relative" style={{ flex: "0 1 340px", minWidth: 180 }}>
      <TextInput
        placeholder="Rechercher un client, une caméra, une demande…"
        leftSection={<IconSearch size={16} />}
        aria-label="Recherche globale"
        radius="md"
        value={value}
        onChange={(e) => {
          setValue(e.currentTarget.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
          if (e.key === "Enter" && hits[0]) go(hits[0].to);
        }}
      />
      {show && (
        <Paper
          withBorder
          radius="md"
          shadow="md"
          pos="absolute"
          top="calc(100% + 6px)"
          left={0}
          right={0}
          style={{ zIndex: 300, overflow: "hidden" }}
        >
          <Box mah={420} style={{ overflowY: "auto" }}>
            {GROUPS.map((group) => {
              const rows = hits.filter((h) => h.key.startsWith(group.prefix));
              if (!rows.length) return null;
              return (
                <Box key={group.prefix}>
                  <Text
                    size="xs"
                    fw={700}
                    tt="uppercase"
                    c="dimmed"
                    px="md"
                    pt="sm"
                    pb={4}
                    style={{ letterSpacing: 0.5 }}
                  >
                    {group.label}
                  </Text>
                  {rows.map((hit) => (
                    <UnstyledButton
                      key={hit.key}
                      w="100%"
                      px="md"
                      py={8}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => go(hit.to)}
                      style={{ display: "block", textAlign: "left" }}
                    >
                      <Text size="sm" fw={600} c="#1E293B" lh={1.3} truncate>
                        {hit.title}
                      </Text>
                      <Text size="xs" c="#94A3B8" truncate>
                        {hit.subtitle}
                      </Text>
                    </UnstyledButton>
                  ))}
                </Box>
              );
            })}
            {!isFetching && hits.length === 0 && (
              <Text size="sm" c="dimmed" ta="center" py="lg">
                Aucun résultat pour « {debounced} ».
              </Text>
            )}
            {isFetching && hits.length === 0 && (
              <Text size="sm" c="dimmed" ta="center" py="lg">
                Recherche en cours…
              </Text>
            )}
          </Box>
        </Paper>
      )}
    </Box>
  );
}
