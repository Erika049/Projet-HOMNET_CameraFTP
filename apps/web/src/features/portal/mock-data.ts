import type { ClientProfile, ClientSummary, Offer, PortalCamera } from "./types";

function secondsAgo(seconds: number): string {
  return new Date(Date.now() - seconds * 1000).toISOString();
}

export const mockClient: ClientProfile = {
  id: "b4f2c1d8-2f1a-4f6c-9d3e-7a1b2c3d4e5f",
  displayName: "Awa Kamga",
  clientName: "BTP Ndjock",
  initials: "AK",
  accountType: "Client · BTP Ndjock",
  support: { email: "support@homnet.cm", phone: "+237 6 90 00 00 00" },
};

export const mockCameras: PortalCamera[] = [
  {
    id: "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e01",
    name: "Chantier Bonapriso – Entrée",
    location: "Portail principal, côté rue",
    status: "active",
    frequencySeconds: 3,
    lastImageAt: secondsAgo(2),
    hasImages: true,
  },
  {
    id: "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02",
    name: "Chantier Bonapriso – Grue",
    location: "Grue à tour, vue plongeante",
    status: "active",
    frequencySeconds: 3,
    lastImageAt: secondsAgo(3),
    hasImages: true,
  },
  {
    id: "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e03",
    name: "Entrepôt Bassa",
    location: "Zone industrielle de Bassa",
    status: "offline",
    frequencySeconds: 3,
    lastImageAt: secondsAgo(2 * 3600 + 14 * 60),
    hasImages: true,
  },
  {
    id: "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e04",
    name: "Showroom Akwa",
    location: "Rue Joss, Akwa",
    status: "pending",
    frequencySeconds: 10,
    lastImageAt: null,
    hasImages: false,
  },
];

export const mockOffer: Offer = {
  code: "premium",
  name: "Premium",
  status: "active",
  startedAt: "2026-03-31T00:00:00.000Z",
  renewalAt: "2027-03-31T00:00:00.000Z",
  maxCameras: 10,
  maxFrequencySeconds: 1,
  maxResolution: "1280 × 720",
  retentionStandardDays: 7,
  retentionExtraDays: 30,
  storageLabel: "Illimité",
  supportLabel: "E-mail et téléphone",
  maxVideos: 50,
  concurrentGenerations: 2,
  maxVideoPeriodHours: 24,
  maxExportsPerMonth: 4,
  exportsThisMonth: 1,
};

export const mockSummary: ClientSummary = {
  camerasTotal: 4,
  camerasActive: 2,
  camerasOffline: 1,
  camerasPending: 1,
  imagesToday: 48312,
  imagesYesterday: 43135,
  storageUsedBytes: 186 * 1024 ** 3,
  videosTotal: 7,
  videosInProgress: 1,
  requestsInProgress: 1,
};
