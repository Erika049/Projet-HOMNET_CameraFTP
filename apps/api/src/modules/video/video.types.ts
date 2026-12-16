import type { VideoCadence, VideoStatus } from "@camera-ftp/shared";

export type VideoCamera = {
  id: string;
  clientId: string;
  name: string;
  captureIntervalSeconds: number;
};

export type VideoImage = {
  id: string;
  capturedAt: Date;
  available: boolean;
};

export type ExistingVideo = {
  id: string;
  name: string;
  from: Date;
  to: Date;
  cadence: VideoCadence;
  status: VideoStatus;
};

export type VideoQuota = {
  maxConcurrentGenerations: number | null;
  activeGenerations: number;
  maxVideos: number | null;
  totalVideos: number;
};

export type VideoPolicyContext = {
  clientId: string;
  camera: VideoCamera;
  images: readonly VideoImage[];
  existingVideo: ExistingVideo | null;
  quota: VideoQuota;
  /** Début de la période conservée accessible au client (accès courant + prolongation). */
  retentionStart: Date;
  /** Période maximale d'une vidéo pour l'offre, en heures (§9.9). */
  maxPeriodHours: number;
  now: Date;
};
