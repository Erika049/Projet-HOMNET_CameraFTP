import type {
  AdminExportResult,
  ArchiveFolder,
  ArchiveFolderPage,
  ArchiveFolderQuery,
  ArchiveVisibilityAction,
  ArchiveVisibilityActionInput,
  FolderDeletionCheck,
  FolderPurgeInput,
  CameraItem,
  CameraListPage,
  CameraManagedStatus,
  CameraTransferCredentials,
  CameraTransferInput,
  ClientStorageSummary,
  CreateAdminExportInput,
  CreateCameraInput,
  CreateCameraResult,
  DashboardResponse,
  OwnershipTransferItem,
  DemandeKind,
  DownloadLink,
  DemandePage,
  DemandeQuery,
  EvidenceValidateInput,
  GlobalSearchResults,
  PlanCreateInput,
  PlanSummary,
  PlanUpdateInput,
  ClientSubscription,
  QuotaReport,
  SettingItem,
  SubscriptionActionInput,
  SubscriptionAssignInput,
  SubscriptionChangePlanInput,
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
}

export const consoleApi = {
  dashboard: () => api<DashboardResponse>("/admin/dashboard"),

  search: (q: string) =>
    api<GlobalSearchResults>("/admin/search", { query: { q } }),
  clientStorage: (clientId: string) =>
    api<ClientStorageSummary>(`/admin/clients/${clientId}/storage`),

  cameras: (params: CameraListParams) =>
    api<CameraListPage>("/admin/cameras", {
      query: {
        page: params.page,
        limit: params.limit,
        search: params.search || undefined,
        status: params.status || undefined,
        clientId: params.clientId || undefined,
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
  transferCamera: (id: string, body: CameraTransferInput) =>
    api<CameraItem>(`/admin/cameras/${id}/transfer`, { method: "POST", body }),
  cameraTransfers: (id: string) =>
    api<OwnershipTransferItem[]>(`/admin/cameras/${id}/transfers`),

  plans: () => api<PlanSummary[]>("/admin/plans"),
  createPlan: (body: PlanCreateInput) =>
    api<PlanSummary>("/admin/plans", { method: "POST", body }),
  duplicatePlan: (id: string) =>
    api<PlanSummary>(`/admin/plans/${id}/duplicate`, { method: "POST" }),
  updatePlan: (id: string, body: PlanUpdateInput) =>
    api<PlanSummary>(`/admin/plans/${id}`, { method: "PATCH", body }),

  clientSubscription: (clientId: string) =>
    api<ClientSubscription | null>(`/admin/clients/${clientId}/subscription`),
  assignSubscription: (clientId: string, body: SubscriptionAssignInput) =>
    api<ClientSubscription>(`/admin/clients/${clientId}/subscription`, {
      method: "POST",
      body,
    }),
  changePlan: (subscriptionId: string, body: SubscriptionChangePlanInput) =>
    api<ClientSubscription>(`/admin/subscriptions/${subscriptionId}/change-plan`, {
      method: "POST",
      body,
    }),
  suspendSubscription: (subscriptionId: string, body: SubscriptionActionInput) =>
    api<ClientSubscription>(`/admin/subscriptions/${subscriptionId}/suspend`, {
      method: "POST",
      body,
    }),
  reactivateSubscription: (subscriptionId: string, body: SubscriptionActionInput) =>
    api<ClientSubscription>(`/admin/subscriptions/${subscriptionId}/reactivate`, {
      method: "POST",
      body,
    }),
  quotaExceedances: () => api<QuotaReport>("/admin/quotas/exceedances"),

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
      },
    }),
  setFolderVisibility: (id: string, action: ArchiveVisibilityAction) =>
    api<unknown>(`/admin/archives/folders/${id}/visibility`, {
      method: "PATCH",
      body: { action } satisfies ArchiveVisibilityActionInput,
    }),
  folderDeletionCheck: (id: string) =>
    api<FolderDeletionCheck>(`/admin/archives/folders/${id}/deletion-check`),
  purgeFolder: (id: string, body: FolderPurgeInput) =>
    api<ArchiveFolder>(`/admin/archives/folders/${id}/purge`, { method: "POST", body }),

  requests: (params: DemandeQuery) =>
    api<DemandePage>("/admin/requests", {
      query: {
        kind: params.kind || undefined,
        status: params.status || undefined,
        tab: params.tab || undefined,
        page: params.page,
        limit: params.limit,
      },
    }),
  createAdminExport: (body: CreateAdminExportInput) =>
    api<AdminExportResult>("/admin/exports", { method: "POST", body }),
  adminExportDownload: (id: string) =>
    api<DownloadLink>(`/admin/exports/${id}/download`),

  approveExport: (id: string) =>
    api<void>(`/admin/requests/exports/${id}/approve`, { method: "POST" }),
  rejectExport: (id: string, reason: string) =>
    api<void>(`/admin/requests/exports/${id}/reject`, { method: "POST", body: { reason } }),
  validateEvidence: (id: string, body: EvidenceValidateInput) =>
    api<void>(`/admin/requests/evidence/${id}/validate`, { method: "POST", body }),
  rejectEvidence: (id: string, reason: string) =>
    api<void>(`/admin/requests/evidence/${id}/reject`, { method: "POST", body: { reason } }),
  renewEvidence: (id: string, protectedDays: number) =>
    api<void>(`/admin/requests/evidence/${id}/renew`, {
      method: "POST",
      body: { protectedDays },
    }),
  liftEvidence: (id: string, reason: string) =>
    api<void>(`/admin/requests/evidence/${id}/lift`, { method: "POST", body: { reason } }),

  supervision: () => api<SupervisionResponse>("/admin/supervision"),

  settings: () => api<SettingItem[]>("/admin/settings"),
  updateSetting: (key: string, value: unknown) =>
    api<SettingItem>(`/admin/settings/${key}`, { method: "PATCH", body: { value } }),
};

export type { CameraItem };
