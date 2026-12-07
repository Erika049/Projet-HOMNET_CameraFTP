import { useQuery } from "@tanstack/react-query";
import { fetchCameras, fetchClientProfile, fetchImages, fetchOffer, fetchSummary } from "./api";
import type { ImageQuery } from "./types";

export const portalQueryKeys = {
  profile: ["portal", "profile"] as const,
  cameras: ["portal", "cameras"] as const,
  summary: ["portal", "summary"] as const,
  offer: ["portal", "offer"] as const,
  images: (query: ImageQuery) => ["portal", "images", query] as const,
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
