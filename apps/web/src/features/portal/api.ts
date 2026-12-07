import { apiRequest, isMockModeEnabled } from "../../lib/api/client";
import { mockCameras, mockClient, mockOffer, mockSummary } from "./mock-data";
import { queryMockImages } from "./mock-images";
import { buildMockVideoPreview, createMockVideoRequest, mockVideos } from "./mock-videos";
import type {
  ClientProfile,
  ClientSummary,
  CreateVideoInput,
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
    const videosInProgress = mockVideos.filter(
      (video) => video.status === "pending" || video.status === "processing",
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
  if (isMockModeEnabled()) return mockResponse([...mockVideos]);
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
