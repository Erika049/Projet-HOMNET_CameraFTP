import type {
  AdminExportCreateInput,
  CameraSortField,
  SortState,
  DownloadLink,
  ArchiveFolderPage,
  ArchiveFolderQuery,
  ArchiveVisibilityAction,
  ArchiveVisibilityActionInput,
  CameraItem,
  CameraInterruptionPage,
  CameraListPage,
  CameraOwnershipTransferInput,
  CameraOwnershipTransferItem,
  CameraOwnershipTransferResult,
  InterruptionQuery,
  CameraManagedStatus,
  CameraTransferCredentials,
  CreateCameraInput,
  CreateCameraResult,
  DashboardResponse,
  DemandeKind,
  DemandePage,
  DemandeQuery,
  EvidenceRenewalInput,
  EvidenceValidateInput,
  GlobalSearchResult,
  IncidentPage,
  IncidentQuery,
  PlanCreateInput,
  PlanSummary,
  PlanUpdateInput,
  SettingItem,
  SupervisionResponse,
} from "@camera-ftp/shared";
import { api } from "../api-client";

/** Routes de la console d'administration : dashboard, caméras, offres, archivage, demandes, supervision, paramètres. */

export interface CameraListParams {
  page: number;
  limit: number;
  search?: string;
  status?: string;
  clientId?: string;
  sort?: SortState<CameraSortField>;
}

export const consoleApi = {
  dashboard: () => api<DashboardResponse>("/admin/dashboard"),

  cameras: (params: CameraListParams) =>
    api<CameraListPage>("/admin/cameras", {
      query: {
        page: params.page,
        limit: params.limit,
        search: params.search || undefined,
        status: params.status || undefined,
        clientId: params.clientId || undefined,
        sort: params.sort?.sort,
        order: params.sort?.order,
      },
    }),

  createCamera: (body: CreateCameraInput) =>
    api<CreateCameraResult>("/admin/cameras", { method: "POST", body }),
  setCameraStatus: (id: string, status: CameraManagedStatus) =>
    api<CameraItem>(`/admin/cameras/${id}/status`, { method: "PATCH", body: { status } }),
  resetTransferPassword: (id: string) =>
    api<CameraTransferCredentials>(`/admin/cameras/${id}/transfer-account/reset-password`, {
      method: "POST",
    }),

  transferCameraOwnership: (id: string, body: CameraOwnershipTransferInput) =>
    api<CameraOwnershipTransferResult>(`/admin/cameras/${id}/ownership-transfer`, {
      method: "POST",
      body,
    }),

  ownershipTransfers: (id: string) =>
    api<CameraOwnershipTransferItem[]>(`/admin/cameras/${id}/ownership-transfers`),

  plans: () => api<PlanSummary[]>("/admin/plans"),
  createPlan: (body: PlanCreateInput) => api<PlanSummary>("/admin/plans", { method: "POST", body }),
  duplicatePlan: (id: string) =>
    api<PlanSummary>(`/admin/plans/${id}/duplicate`, { method: "POST" }),
  updatePlan: (id: string, body: PlanUpdateInput) =>
    api<PlanSummary>(`/admin/plans/${id}`, { method: "PATCH", body }),

  folders: (params: ArchiveFolderQuery) =>
    api<ArchiveFolderPage>("/admin/archives/folders", {
      query: {
        page: params.page,
        limit: params.limit,
        clientId: params.clientId || undefined,
        cameraId: params.cameraId || undefined,
        stage: params.stage || undefined,
        visibility: params.visibility || undefined,
        expiringWithinDays: params.expiringWithinDays,
        from: params.from || undefined,
        to: params.to || undefined,
        sort: params.sort,
        order: params.order,
      },
    }),
  setFolderVisibility: (id: string, action: ArchiveVisibilityAction) =>
    api<unknown>(`/admin/archives/folders/${id}/visibility`, {
      method: "PATCH",
      body: { action } satisfies ArchiveVisibilityActionInput,
    }),

  requests: (params: DemandeQuery) =>
    api<DemandePage>("/admin/requests", {
      query: {
        kind: params.kind || undefined,
        status: params.status || undefined,
        tab: params.tab || undefined,
        page: params.page,
        limit: params.limit,
        sort: params.sort,
        order: params.order,
      },
    }),
  approveExport: (id: string) =>
    api<void>(`/admin/requests/exports/${id}/approve`, { method: "POST" }),
  rejectExport: (id: string, reason: string) =>
    api<void>(`/admin/requests/exports/${id}/reject`, { method: "POST", body: { reason } }),
  createExport: (body: AdminExportCreateInput) =>
    api<{ id: string }>("/admin/requests/exports", { method: "POST", body }),
  exportDownloadLink: (id: string) => api<DownloadLink>(`/admin/requests/exports/${id}/download`),
  validateEvidence: (id: string, body: EvidenceValidateInput) =>
    api<void>(`/admin/requests/evidence/${id}/validate`, { method: "POST", body }),
  approveEvidenceRenewal: (id: string, body: EvidenceRenewalInput) =>
    api<void>(`/admin/requests/evidence/${id}/renewal/approve`, { method: "POST", body }),
  rejectEvidenceRenewal: (id: string, reason: string) =>
    api<void>(`/admin/requests/evidence/${id}/renewal/reject`, {
      method: "POST",
      body: { reason },
    }),
  markEvidencePaid: (id: string) =>
    api<void>(`/admin/requests/evidence/${id}/paid`, { method: "POST" }),
  liftEvidence: (id: string, reason: string) =>
    api<void>(`/admin/requests/evidence/${id}/lift`, { method: "POST", body: { reason } }),
  rejectEvidence: (id: string, reason: string) =>
    api<void>(`/admin/requests/evidence/${id}/reject`, { method: "POST", body: { reason } }),

  search: (q: string) => api<GlobalSearchResult>("/admin/search", { query: { q } }),

  supervision: () => api<SupervisionResponse>("/admin/supervision"),

  incidents: (params: IncidentQuery) =>
    api<IncidentPage>("/admin/supervision/incidents", {
      query: {
        category: params.category,
        period: params.period,
        page: params.page,
        limit: params.limit,
        order: params.order,
      },
    }),

  interruptions: (params: InterruptionQuery) =>
    api<CameraInterruptionPage>("/admin/supervision/interruptions", {
      query: {
        cameraId: params.cameraId,
        period: params.period,
        page: params.page,
        limit: params.limit,
        sort: params.sort,
        order: params.order,
      },
    }),

  settings: () => api<SettingItem[]>("/admin/settings"),
  updateSetting: (key: string, value: unknown) =>
    api<SettingItem>(`/admin/settings/${key}`, { method: "PATCH", body: { value } }),
};

export type { CameraItem };
