import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createEvidenceProtection,
  createExportRequest,
  createVideoRequest,
  deleteVideo,
  fetchCameras,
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
  VideoPreviewQuery,
} from "./types";

export const portalQueryKeys = {
  profile: ["portal", "profile"] as const,
  cameras: ["portal", "cameras"] as const,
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
  return useQuery({ queryKey: portalQueryKeys.cameras, queryFn: fetchCameras });
}

export function useSummary() {
  return useQuery({ queryKey: portalQueryKeys.summary, queryFn: fetchSummary });
}

export function useOffer() {
  return useQuery({ queryKey: portalQueryKeys.offer, queryFn: fetchOffer });
}

export function useImages(query: ImageQuery = {}, enabled = true) {
  return useQuery({
    queryKey: portalQueryKeys.images(query),
    queryFn: () => fetchImages(query),
    enabled,
  });
}

export function useVideos() {
  return useQuery({ queryKey: portalQueryKeys.videos, queryFn: fetchVideos });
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
  });
}

export function useEvidenceProtections() {
  return useQuery({
    queryKey: portalQueryKeys.protections,
    queryFn: fetchEvidenceProtections,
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
