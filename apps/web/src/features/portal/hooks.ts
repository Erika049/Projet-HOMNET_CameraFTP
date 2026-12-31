import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PORTAL_RETENTION_STANDARD_DAYS } from "@camera-ftp/shared";
import { ApiError } from "../../lib/api-client";
import {
  POLL_ACTIVE_MS,
  POLL_IDLE_MS,
  POLL_LIVE_MS,
  POLL_WAITING_MS,
  pollWhile,
} from "../../lib/polling";
import {
  createEvidenceProtection,
  createExportRequest,
  createVideoRequest,
  deleteVideo,
  fetchCameras,
  fetchFormerCameras,
  fetchClientProfile,
  fetchEvidenceProtections,
  fetchExportRequests,
  fetchImages,
  fetchOffer,
  fetchSummary,
  fetchVideoPreview,
  fetchVideos,
  renewEvidenceProtection,
} from "./api";
import type {
  CreateEvidenceProtectionInput,
  CreateExportInput,
  CreateVideoInput,
  ImageQuery,
  Offer,
  VideoPreviewQuery,
} from "./types";

export const portalQueryKeys = {
  profile: ["portal", "profile"] as const,
  cameras: ["portal", "cameras"] as const,
  formerCameras: ["portal", "cameras", "former"] as const,
  summary: ["portal", "summary"] as const,
  offer: ["portal", "offer"] as const,
  images: (query: ImageQuery) => ["portal", "images", query] as const,
  videos: ["portal", "videos"] as const,
  videoPreview: (query: VideoPreviewQuery) => ["portal", "videos", "preview", query] as const,
  exports: ["portal", "exports"] as const,
  protections: ["portal", "protections"] as const,
};

export function useClientProfile() {
  return useQuery({ queryKey: portalQueryKeys.profile, queryFn: fetchClientProfile });
}

export function useCameras() {
  // En ligne / hors ligne et dernière image reçue.
  return useQuery({
    queryKey: portalQueryKeys.cameras,
    queryFn: fetchCameras,
    refetchInterval: POLL_LIVE_MS,
  });
}

export function useFormerCameras() {
  return useQuery({ queryKey: portalQueryKeys.formerCameras, queryFn: fetchFormerCameras });
}

export function useSummary() {
  return useQuery({
    queryKey: portalQueryKeys.summary,
    queryFn: fetchSummary,
    refetchInterval: pollWhile(
      (summary) => summary.videosInProgress > 0,
      POLL_ACTIVE_MS,
      POLL_LIVE_MS,
    ),
  });
}

/** Vrai quand le client n'a aucun abonnement (404 PORTAL_OFFER_NOT_FOUND) : état normal, pas une panne. */
export function isNoOfferError(error: unknown): boolean {
  return error instanceof ApiError && error.code === "PORTAL_OFFER_NOT_FOUND";
}

/** Erreur réelle de chargement de l'offre (l'absence d'abonnement n'en est pas une). */
export function isOfferLoadFailure(offer: { isError: boolean; error: unknown }): boolean {
  return offer.isError && !isNoOfferError(offer.error);
}

/** Durée de conservation des images : celle de l'offre, sinon la règle par défaut de l'API. */
export function retentionDaysOf(offer: Offer | undefined): number {
  return offer
    ? offer.retentionStandardDays + offer.retentionExtraDays
    : PORTAL_RETENTION_STANDARD_DAYS;
}

export function useOffer() {
  return useQuery({
    queryKey: portalQueryKeys.offer,
    queryFn: fetchOffer,
    // Inutile de réessayer quand l'offre n'existe pas : la réponse ne changera pas.
    retry: (failureCount, error) => !isNoOfferError(error) && failureCount < 3,
  });
}

export function useImages(query: ImageQuery = {}, enabled = true) {
  return useQuery({
    queryKey: portalQueryKeys.images(query),
    queryFn: () => fetchImages(query),
    enabled,
    // Nouvelles images reçues des caméras ; la page affichée reste en place pendant le rechargement.
    refetchInterval: POLL_IDLE_MS,
    placeholderData: keepPreviousData,
  });
}

export function useVideos() {
  // Génération en cours : statut et progression suivis toutes les 5 s jusqu'au résultat.
  return useQuery({
    queryKey: portalQueryKeys.videos,
    queryFn: fetchVideos,
    refetchInterval: pollWhile((videos) =>
      videos.some((video) => video.status === "PENDING" || video.status === "PROCESSING"),
    ),
  });
}

export function useVideoPreview(query: VideoPreviewQuery, enabled = true) {
  return useQuery({
    queryKey: portalQueryKeys.videoPreview(query),
    queryFn: () => fetchVideoPreview(query),
    enabled,
  });
}

export function useCreateVideoRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateVideoInput) => createVideoRequest(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: portalQueryKeys.videos });
      void queryClient.invalidateQueries({ queryKey: portalQueryKeys.summary });
    },
  });
}

export function useDeleteVideo() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => deleteVideo(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: portalQueryKeys.videos });
      void queryClient.invalidateQueries({ queryKey: portalQueryKeys.summary });
    },
  });
}

export function useExportRequests() {
  return useQuery({
    queryKey: portalQueryKeys.exports,
    queryFn: fetchExportRequests,
    // Archive en préparation : suivie de près ; demande en attente de validation : régulièrement.
    refetchInterval: (query) => {
      const requests = query.state.data ?? [];
      if (requests.some((request) => request.status === "preparing")) return POLL_ACTIVE_MS;
      if (requests.some((request) => request.status === "pending_validation")) {
        return POLL_WAITING_MS;
      }
      return POLL_IDLE_MS;
    },
  });
}

export function useEvidenceProtections() {
  return useQuery({
    queryKey: portalQueryKeys.protections,
    queryFn: fetchEvidenceProtections,
    refetchInterval: pollWhile(
      (protections) =>
        protections.some(
          (p) => p.status === "pending_validation" || p.status === "renewal_pending",
        ),
      POLL_WAITING_MS,
      POLL_IDLE_MS,
    ),
  });
}

export function useCreateExportRequest() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateExportInput) => createExportRequest(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: portalQueryKeys.exports });
    },
  });
}

export function useCreateEvidenceProtection() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateEvidenceProtectionInput) => createEvidenceProtection(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: portalQueryKeys.protections });
    },
  });
}

export function useRenewEvidenceProtection() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => renewEvidenceProtection(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: portalQueryKeys.protections });
    },
  });
}
