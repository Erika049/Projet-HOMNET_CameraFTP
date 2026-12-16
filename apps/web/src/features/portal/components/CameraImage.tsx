import { Box, Skeleton, Stack, Text, UnstyledButton } from "@mantine/core";
import { useEffect, useState } from "react";
import { IconAlert } from "../../../components/icons";
import { API_BASE, refreshSession } from "../../../lib/api-client";

interface CameraImageProps {
  imageId: string;
  alt: string;
  /** `cover` pour les vignettes de la galerie, `contain` pour la visionneuse. */
  fit?: "cover" | "contain";
  /** Vignettes : chargement différé hors de l'écran ; visionneuse : immédiat. */
  lazy?: boolean;
}

type LoadState = "loading" | "loaded" | "error";

export function portalImageUrl(imageId: string, attempt = 0): string {
  const url = `${API_BASE}/portal/images/${encodeURIComponent(imageId)}/content`;
  return attempt === 0 ? url : `${url}?essai=${attempt}`;
}

/**
 * Image telle que reçue de la caméra, servie par l'API (session et droits vérifiés à chaque
 * image). Une session expirée (401) est rafraîchie une fois avant d'afficher l'erreur.
 */
export function CameraImage({ imageId, alt, fit = "cover", lazy = true }: CameraImageProps) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LoadState>("loading");

  useEffect(() => {
    setAttempt(0);
    setState("loading");
  }, [imageId]);

  // Un <img> ne donne pas le statut HTTP de l'échec : on le lit une fois avant d'agir. La session
  // n'est rafraîchie que si elle a réellement expiré (401) ; un rafraîchissement à l'aveugle
  // consommerait le jeton pour rien, et sa réutilisation révoquerait toute la session.
  const handleError = async () => {
    if (attempt > 0) {
      setState("error");
      return;
    }
    const status = await fetch(portalImageUrl(imageId), { method: "HEAD", credentials: "include" })
      .then((response) => response.status)
      .catch(() => 0);
    if (status === 401 && (await refreshSession())) {
      setAttempt(1);
      return;
    }
    // Échec passager (image servie normalement au second essai) : une seule nouvelle tentative.
    if (status >= 200 && status < 300) {
      setAttempt(1);
      return;
    }
    setState("error");
  };

  const retry = () => {
    setState("loading");
    setAttempt((value) => value + 1);
  };

  return (
    <Box style={{ position: "absolute", inset: 0, background: "#0b1220" }}>
      {state === "loading" ? (
        <Skeleton radius={0} height="100%" style={{ position: "absolute", inset: 0 }} aria-hidden />
      ) : null}
      {state === "error" ? (
        <Stack
          gap={4}
          align="center"
          justify="center"
          style={{ position: "absolute", inset: 0, color: "#94A3B8" }}
        >
          <IconAlert size={18} />
          <Text size="xs" c="#94A3B8">
            Image indisponible
          </Text>
          <UnstyledButton
            onClick={(event) => {
              event.stopPropagation();
              retry();
            }}
          >
            <Text size="xs" c="#2563EB" fw={600}>
              Réessayer
            </Text>
          </UnstyledButton>
        </Stack>
      ) : (
        <img
          key={attempt}
          src={portalImageUrl(imageId, attempt)}
          alt={alt}
          loading={lazy ? "lazy" : "eager"}
          decoding="async"
          draggable={false}
          onLoad={() => setState("loaded")}
          onError={() => void handleError()}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: fit,
            display: "block",
          }}
        />
      )}
    </Box>
  );
}
