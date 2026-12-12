import { apiRequest, isMockModeEnabled } from "../../lib/api/client";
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
  return apiRequest<ClientProfile>("/portal/profile");
}

export function fetchCameras(): Promise<PortalCamera[]> {
  if (isMockModeEnabled()) return mockResponse(mockCameras);
  return apiRequest<PortalCamera[]>("/portal/cameras");
}

export function fetchSummary(): Promise<ClientSummary> {
  if (isMockModeEnabled()) {
    advanceMockVideoGenerations();
    const videosInProgress = mockVideos.filter(
      (video) => video.status === "en_attente" || video.status === "en_cours",
    ).length;
    return mockResponse({
      ...mockSummary,
      videosTotal: mockVideos.length,
      videosInProgress,
    });
  }
  return apiRequest<ClientSummary>("/portal/summary");
}

export function fetchOffer(): Promise<Offer> {
  if (isMockModeEnabled()) return mockResponse(mockOffer);
  return apiRequest<Offer>("/portal/offer");
}

export function fetchImages(query: ImageQuery = {}): Promise<ImagePage> {
  if (isMockModeEnabled()) return mockResponse(queryMockImages(query));

  const params = new URLSearchParams();
  if (query.cameraId) params.set("cameraId", query.cameraId);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.page) params.set("page", `${query.page}`);
  if (query.pageSize) params.set("pageSize", `${query.pageSize}`);
  if (query.order) params.set("order", query.order);

  const search = params.toString();
  return apiRequest<ImagePage>(`/portal/images${search ? `?${search}` : ""}`);
}

export function fetchVideos(): Promise<VideoRequest[]> {
  if (isMockModeEnabled()) {
    advanceMockVideoGenerations();
    return mockResponse([...mockVideos]);
  }
  return apiRequest<VideoRequest[]>("/portal/videos");
}

export function fetchVideoPreview(query: VideoPreviewQuery): Promise<VideoPreview> {
  if (isMockModeEnabled()) return mockResponse(buildMockVideoPreview(query));

  const params = new URLSearchParams({
    cameraId: query.cameraId,
    from: query.from,
    to: query.to,
    cadence: `${query.cadence}`,
  });
  return apiRequest<VideoPreview>(`/portal/videos/preview?${params.toString()}`);
}

export function createVideoRequest(input: CreateVideoInput): Promise<VideoRequest> {
  if (isMockModeEnabled()) return mockResponse(createMockVideoRequest(input));
  return apiRequest<VideoRequest>("/portal/videos", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function deleteVideo(id: string): Promise<void> {
  if (isMockModeEnabled()) {
    deleteMockVideo(id);
    return mockResponse<void>(undefined);
  }
  return apiRequest<void>(`/portal/videos/${id}`, { method: "DELETE" });
}

export function fetchExportRequests(): Promise<ExportRequest[]> {
  if (isMockModeEnabled()) return mockResponse([...mockExports]);
  return apiRequest<ExportRequest[]>("/portal/exports");
}

export function createExportRequest(input: CreateExportInput): Promise<ExportRequest> {
  if (isMockModeEnabled()) return mockResponse(createMockExportRequest(input));
  return apiRequest<ExportRequest>("/portal/exports", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function fetchEvidenceProtections(): Promise<EvidenceProtection[]> {
  if (isMockModeEnabled()) return mockResponse([...mockProtections]);
  return apiRequest<EvidenceProtection[]>("/portal/protections");
}

export function createEvidenceProtection(
  input: CreateEvidenceProtectionInput,
): Promise<EvidenceProtection> {
  if (isMockModeEnabled()) return mockResponse(createMockEvidenceProtection(input));
  return apiRequest<EvidenceProtection>("/portal/protections", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function renewEvidenceProtection(id: string): Promise<EvidenceProtection> {
  if (isMockModeEnabled()) return mockResponse(renewMockEvidenceProtection(id));
  return apiRequest<EvidenceProtection>(`/portal/protections/${id}/renew`, {
    method: "POST",
  });
}
