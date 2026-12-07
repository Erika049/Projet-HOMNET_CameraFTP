import { apiRequest, isMockModeEnabled } from "../../lib/api/client";
import { formatDateTime } from "../../lib/format";
import type { DownloadLink, ExportRequest, PortalImage, VideoRequest } from "./types";
import { createZip } from "./zip";

export const MAX_DOWNLOAD_SELECTION = 50;

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (character) => {
    const entities: Record<string, string> = {
      "<": "&lt;",
      ">": "&gt;",
      "&": "&amp;",
      "'": "&apos;",
      '"': "&quot;",
    };
    return entities[character] ?? character;
  });
}

function slug(value: string): string {
  return (
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "camera"
  );
}

function timestamp(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  const hours = `${date.getHours()}`.padStart(2, "0");
  const minutes = `${date.getMinutes()}`.padStart(2, "0");
  const seconds = `${date.getSeconds()}`.padStart(2, "0");
  return `${year}${month}${day}-${hours}${minutes}${seconds}`;
}

function imageFileName(image: PortalImage): string {
  return `image-${slug(image.cameraName)}-${timestamp(new Date(image.capturedAt))}.svg`;
}

function buildPreviewSvg(image: PortalImage): string {
  const camera = escapeXml(image.cameraName);
  const captured = escapeXml(formatDateTime(image.capturedAt));

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#7fb7ea"/>
      <stop offset="1" stop-color="#dcecfb"/>
    </linearGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#sky)"/>
  <circle cx="1030" cy="150" r="70" fill="#ffe7a8" opacity="0.92"/>
  <g fill="#ffffff" opacity="0.35">
    <ellipse cx="280" cy="150" rx="120" ry="28"/>
    <ellipse cx="350" cy="128" rx="80" ry="22"/>
    <ellipse cx="930" cy="230" rx="100" ry="24"/>
  </g>
  <rect y="520" width="1280" height="200" fill="#7d705d"/>
  <rect x="90" y="330" width="230" height="190" fill="#55606d" opacity="0.85"/>
  <rect x="390" y="270" width="170" height="250" fill="#55606d" opacity="0.7"/>
  <rect x="840" y="360" width="290" height="160" fill="#55606d" opacity="0.8"/>
  <g fill="#f6e6b4" opacity="0.55">
    <rect x="120" y="360" width="22" height="22"/>
    <rect x="190" y="360" width="22" height="22"/>
    <rect x="420" y="310" width="22" height="22"/>
    <rect x="900" y="390" width="22" height="22"/>
  </g>
  <rect y="620" width="1280" height="100" fill="#000000" opacity="0.55"/>
  <text x="40" y="660" font-family="Arial, sans-serif" font-size="30" fill="#ffffff" font-weight="700">${camera}</text>
  <text x="40" y="700" font-family="Arial, sans-serif" font-size="22" fill="#e5e7eb">${captured}</text>
  <text x="1240" y="700" text-anchor="end" font-family="Arial, sans-serif" font-size="18" fill="#e5e7eb">Aperçu de démonstration</text>
</svg>`;
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") {
    return;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function triggerUrlDownload(url: string, fileName?: string) {
  if (typeof document === "undefined") return;
  const anchor = document.createElement("a");
  anchor.href = url;
  if (fileName) {
    anchor.download = fileName;
  } else {
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
  }
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}

export async function downloadImage(image: PortalImage): Promise<void> {
  if (isMockModeEnabled()) {
    triggerBlobDownload(
      new Blob([buildPreviewSvg(image)], { type: "image/svg+xml;charset=utf-8" }),
      imageFileName(image),
    );
    return;
  }

  const link = await apiRequest<DownloadLink>("/portal/images/download", {
    method: "POST",
    body: JSON.stringify({ imageIds: [image.id] }),
  });
  if (!link.url) {
    throw new Error("Le lien de téléchargement est indisponible.");
  }
  triggerUrlDownload(link.url);
}

export async function downloadImages(images: PortalImage[]): Promise<void> {
  if (images.length === 0) return;

  if (isMockModeEnabled()) {
    const files = images.map((image) => ({
      name: imageFileName(image),
      content: buildPreviewSvg(image),
    }));
    files.push({
      name: "manifest.json",
      content: JSON.stringify(
        images.map((image) => ({
          id: image.id,
          camera: image.cameraName,
          capturedAt: image.capturedAt,
          format: image.format,
        })),
        null,
        2,
      ),
    });
    const archive = createZip(files);
    const first = images[0];
    triggerBlobDownload(
      new Blob([archive], { type: "application/zip" }),
      `images-${first ? slug(first.cameraName) : "camera"}.zip`,
    );
    return;
  }

  const link = await apiRequest<DownloadLink>("/portal/images/download", {
    method: "POST",
    body: JSON.stringify({ imageIds: images.map((image) => image.id) }),
  });
  if (!link.url) {
    throw new Error("Le lien de téléchargement est indisponible.");
  }
  triggerUrlDownload(link.url);
}

export async function downloadVideo(video: VideoRequest): Promise<void> {
  if (isMockModeEnabled()) {
    if (video.videoUrl) {
      triggerUrlDownload(video.videoUrl, `video-${slug(video.name)}.mp4`);
      return;
    }

    const manifest = JSON.stringify(
      {
        id: video.id,
        name: video.name,
        camera: video.cameraName,
        from: video.from,
        to: video.to,
        cadence: video.cadence,
        durationSeconds: video.durationSeconds,
        sizeBytes: video.sizeBytes,
        status: video.status,
        generatedAt: video.createdAt,
        note: "Téléchargement de démonstration. Le fichier vidéo binaire est fourni par l'API en production.",
      },
      null,
      2,
    );
    triggerBlobDownload(
      new Blob([manifest], { type: "application/json;charset=utf-8" }),
      `video-${slug(video.name)}-${timestamp(new Date(video.createdAt))}.json`,
    );
    return;
  }

  const link = await apiRequest<DownloadLink>(`/portal/videos/${video.id}/download`, {
    method: "POST",
  });
  if (!link.url) {
    throw new Error("Le lien de téléchargement est indisponible.");
  }
  triggerUrlDownload(link.url);
}

export async function downloadExport(request: ExportRequest): Promise<void> {
  const fileName = `export-${slug(request.reference ?? request.id)}.zip`;
  if (request.downloadUrl) {
    triggerUrlDownload(request.downloadUrl, fileName);
    return;
  }

  if (!isMockModeEnabled()) {
    throw new Error("Le lien de téléchargement de l'export est indisponible.");
  }

  const manifest = JSON.stringify(
    {
      id: request.id,
      reference: request.reference,
      camera: request.cameraName,
      from: request.from,
      to: request.to,
      reason: request.reason,
      status: request.status,
      requestedAt: request.requestedAt,
      archiveSizeBytes: request.archiveSizeBytes,
      note: "Archive de démonstration. Les images archivées et l'archive finale sont fournies par l'API en production.",
    },
    null,
    2,
  );
  const archive = createZip([
    { name: "manifest.json", content: manifest },
    {
      name: "LISEZ-MOI.txt",
      content:
        "Cette archive est une démonstration. Elle contient le manifeste de la demande d'export, mais pas les images archivées.",
    },
  ]);
  triggerBlobDownload(new Blob([archive], { type: "application/zip" }), fileName);
}
