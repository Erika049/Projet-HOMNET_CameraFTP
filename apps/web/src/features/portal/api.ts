import type { PortalFormerCameraItem } from "@camera-ftp/shared";
import { api } from "../../lib/api-client";
import { isMockModeEnabled } from "../../lib/api/client";
import { mockCameras, mockClient, mockOffer, mockSummary } from "./mock-data";
import {
  createMockEvidenceProtection,
  createMockExportRequest,
  mockExports,
  mockProtections,
  renewMockEvidenceProtection,
} from "./mock-exports";
import { queryMockImages } from "./mock-images";
import {
  advanceMockVideoGenerations,
  buildMockVideoPreview,
  createMockVideoRequest,
  deleteMockVideo,
  mockVideos,
} from "./mock-videos";
import type {
  ClientProfile,
  ClientSummary,
  CreateEvidenceProtectionInput,
  CreateExportInput,
  CreateVideoInput,
  EvidenceProtection,
  ExportRequest,
  ImagePage,
  ImageQuery,
  Offer,
  PortalCamera,
  VideoPreview,
  VideoPreviewQuery,
  VideoRequest,
} from "./types";

const MOCK_LATENCY_MS = 120;

function mockResponse<T>(value: T): Promise<T> {
  return new Promise((resolve) => {
    globalThis.setTimeout(() => resolve(value), MOCK_LATENCY_MS);
  });
}

export function fetchClientProfile(): Promise<ClientProfile> {
  if (isMockModeEnabled()) return mockResponse(mockClient);
  return api<ClientProfile>("/portal/profile");
}

export function fetchCameras(): Promise<PortalCamera[]> {
  if (isMockModeEnabled()) return mockResponse(mockCameras);
  return api<PortalCamera[]>("/portal/cameras");
}

/** Caméras cédées à un autre client : anciennes images visibles jusqu'à J+30 (CAM-07, PC-9). */
export function fetchFormerCameras(): Promise<PortalFormerCameraItem[]> {
  if (isMockModeEnabled()) return mockResponse([]);
  return api<PortalFormerCameraItem[]>("/portal/cameras/former");
}

export function fetchSummary(): Promise<ClientSummary> {
  if (isMockModeEnabled()) {
    advanceMockVideoGenerations();
    const videosInProgress = mockVideos.filter(
      (video) => video.status === "PENDING" || video.status === "PROCESSING",
    ).length;
    return mockResponse({
      ...mockSummary,
      videosTotal: mockVideos.length,
      videosInProgress,
    });
  }
  return api<ClientSummary>("/portal/summary");
}

export function fetchOffer(): Promise<Offer> {
  if (isMockModeEnabled()) return mockResponse(mockOffer);
  return api<Offer>("/portal/offer");
}

export function fetchImages(query: ImageQuery = {}): Promise<ImagePage> {
  if (isMockModeEnabled()) return mockResponse(queryMockImages(query));

  return api<ImagePage>("/portal/images", {
    query: {
      cameraId: query.cameraId,
      from: query.from,
      to: query.to,
      // page et pageSize sont « coercibles » côté schéma (type d’entrée unknown).
      page: query.page === undefined ? undefined : Number(query.page),
      pageSize: query.pageSize === undefined ? undefined : Number(query.pageSize),
      order: query.order,
    },
  });
}

export function fetchVideos(): Promise<VideoRequest[]> {
  if (isMockModeEnabled()) {
    advanceMockVideoGenerations();
    return mockResponse([...mockVideos]);
  }
  return api<VideoRequest[]>("/portal/videos");
}

export function fetchVideoPreview(query: VideoPreviewQuery): Promise<VideoPreview> {
  if (isMockModeEnabled()) return mockResponse(buildMockVideoPreview(query));

  return api<VideoPreview>("/portal/videos/preview", {
    query: { cameraId: query.cameraId, from: query.from, to: query.to, cadence: query.cadence },
  });
}

export function createVideoRequest(input: CreateVideoInput): Promise<VideoRequest> {
  if (isMockModeEnabled()) return mockResponse(createMockVideoRequest(input));
  return api<VideoRequest>("/portal/videos", { method: "POST", body: input });
}

export function deleteVideo(id: string): Promise<void> {
  if (isMockModeEnabled()) {
    deleteMockVideo(id);
    return mockResponse<void>(undefined);
  }
  return api<void>(`/portal/videos/${id}`, { method: "DELETE" });
}

export function fetchExportRequests(): Promise<ExportRequest[]> {
  if (isMockModeEnabled()) return mockResponse([...mockExports]);
  return api<ExportRequest[]>("/portal/exports");
}

export function createExportRequest(input: CreateExportInput): Promise<ExportRequest> {
  if (isMockModeEnabled()) return mockResponse(createMockExportRequest(input));
  return api<ExportRequest>("/portal/exports", { method: "POST", body: input });
}

export function fetchEvidenceProtections(): Promise<EvidenceProtection[]> {
  if (isMockModeEnabled()) return mockResponse([...mockProtections]);
  return api<EvidenceProtection[]>("/portal/protections");
}

export function createEvidenceProtection(
  input: CreateEvidenceProtectionInput,
): Promise<EvidenceProtection> {
  if (isMockModeEnabled()) return mockResponse(createMockEvidenceProtection(input));
  return api<EvidenceProtection>("/portal/protections", { method: "POST", body: input });
}

export function renewEvidenceProtection(id: string): Promise<EvidenceProtection> {
  if (isMockModeEnabled()) return mockResponse(renewMockEvidenceProtection(id));
  return api<EvidenceProtection>(`/portal/protections/${id}/renew`, { method: "POST" });
}
