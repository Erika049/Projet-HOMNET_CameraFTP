import type {
  AuditSortField,
  ClientSortField,
  SortOrder,
  AdminPasswordResetInput,
  AdminPasswordResetResult,
  AuditLogEntry,
  AuditCategory,
  ClientCreated,
  ClientCreateInput,
  ClientDetail,
  ClientStatus,
  ClientSummary,
  ClientUpdateInput,
  LoginRequest,
  MyAccount,
  OtpChallengeResponse,
  OtpChannel,
  Paginated,
  NotificationsDeleted,
  NotificationsReadAll,
  PortalNotification,
  SessionUser,
  StaffCreateInput,
  StaffMember,
  StaffUpdateInput,
  SubscriptionAssignInput,
  SubscriptionChangeInput,
  SubscriptionRenewInput,
} from "@camera-ftp/shared";
import { api, API_BASE } from "../api-client";

export interface ClientListParams {
  page: number;
  limit: number;
  search?: string;
  status?: ClientStatus;
  sort?: ClientSortField;
  order?: SortOrder;
}

export interface AuditParams {
  page: number;
  limit: number;
  clientId?: string;
  actorUserId?: string;
  action?: string;
  category?: AuditCategory;
  result?: "SUCCESS" | "FAILURE";
  from?: Date;
  to?: Date;
  search?: string;
  sort?: AuditSortField;
  order?: SortOrder;
}

/** Routes du module identité, clients, audit et notifications (Dév. 2). */

export const authApi = {
  login: (body: LoginRequest) => api<OtpChallengeResponse>("/auth/login", { method: "POST", body }),
  verifyOtp: (challengeId: string, code: string) =>
    api<SessionUser>("/auth/otp/verify", { method: "POST", body: { challengeId, code } }),
  resendOtp: (challengeId: string, channel?: OtpChannel) =>
    api<OtpChallengeResponse>("/auth/otp/resend", {
      method: "POST",
      body: { challengeId, channel },
    }),
  me: () => api<SessionUser>("/auth/me"),
  logout: () => api<void>("/auth/logout", { method: "POST" }),
  changePassword: (currentPassword: string, newPassword: string) =>
    api<SessionUser>("/auth/password/change", {
      method: "POST",
      body: { currentPassword, newPassword },
    }),
  forgot: (identifier: string, channel: OtpChannel) =>
    api<OtpChallengeResponse>("/auth/password/forgot", {
      method: "POST",
      body: { identifier, channel },
    }),
  forgotResend: (challengeId: string, channel?: OtpChannel) =>
    api<OtpChallengeResponse>("/auth/password/forgot/resend", {
      method: "POST",
      body: { challengeId, channel },
    }),
  forgotVerify: (challengeId: string, code: string) =>
    api<{ token: string; expiresAt: string }>("/auth/password/forgot/verify", {
      method: "POST",
      body: { challengeId, code },
    }),
  inspectReset: (token: string) =>
    api<{
      valid: boolean;
      kind: "ACTIVATION" | "ADMIN_LINK" | "SELF_SERVICE" | null;
      login: string | null;
      expiresAt: string | null;
    }>("/auth/password/reset", { query: { token } }),
  reset: (token: string, newPassword: string) =>
    api<{ login: string; changedAt: string; sessionsClosed: number }>("/auth/password/reset", {
      method: "POST",
      body: { token, newPassword },
    }),
};

export const clientsApi = {
  list: (query: ClientListParams) =>
    api<Paginated<ClientSummary>>("/admin/clients", { query: { ...query } }),
  get: (id: string) => api<ClientDetail>(`/admin/clients/${id}`),
  activity: (id: string) => api<AuditLogEntry[]>(`/admin/clients/${id}/activity`),
  create: (body: ClientCreateInput) =>
    api<ClientCreated>("/admin/clients", { method: "POST", body }),
  update: (id: string, body: ClientUpdateInput) =>
    api<ClientDetail>(`/admin/clients/${id}`, { method: "PATCH", body }),
  disable: (id: string, reason: string) =>
    api<ClientDetail & { warnings: string[] }>(`/admin/clients/${id}/disable`, {
      method: "POST",
      body: { reason },
    }),
  reactivate: (id: string) =>
    api<ClientDetail & { warnings: string[] }>(`/admin/clients/${id}/reactivate`, {
      method: "POST",
    }),
  resetPassword: (id: string, body: AdminPasswordResetInput) =>
    api<AdminPasswordResetResult>(`/admin/clients/${id}/password-reset`, { method: "POST", body }),
  resendActivation: (id: string) =>
    api<{ expiresAt: string }>(`/admin/clients/${id}/activation/resend`, { method: "POST" }),
  terminate: (id: string, reason: string) =>
    api<ClientDetail>(`/admin/clients/${id}/termination`, { method: "POST", body: { reason } }),
  cancelTermination: (id: string) =>
    api<ClientDetail>(`/admin/clients/${id}/termination/cancel`, { method: "POST" }),
  assignSubscription: (id: string, body: SubscriptionAssignInput) =>
    api<ClientDetail>(`/admin/clients/${id}/subscription`, { method: "POST", body }),
  renewSubscription: (id: string, body: SubscriptionRenewInput) =>
    api<ClientDetail>(`/admin/clients/${id}/subscription/renew`, { method: "POST", body }),
  changeSubscription: (id: string, body: SubscriptionChangeInput) =>
    api<ClientDetail>(`/admin/clients/${id}/subscription/change`, { method: "POST", body }),
  suspendSubscription: (id: string, reason: string) =>
    api<ClientDetail>(`/admin/clients/${id}/subscription/suspend`, {
      method: "POST",
      body: { reason },
    }),
  resumeSubscription: (id: string) =>
    api<ClientDetail>(`/admin/clients/${id}/subscription/resume`, { method: "POST" }),
};

export const accountApi = {
  get: () => api<MyAccount>("/account"),
  terminate: (reason: string) =>
    api<MyAccount>("/account/termination", { method: "POST", body: { reason } }),
  cancelTermination: () => api<MyAccount>("/account/termination/cancel", { method: "POST" }),
};

export const auditApi = {
  search: (query: AuditParams) =>
    api<Paginated<AuditLogEntry>>("/admin/audit", {
      query: { ...query, from: query.from?.toISOString(), to: query.to?.toISOString() },
    }),
  actors: () => api<{ id: string; label: string }[]>("/admin/audit/actors"),
  exportUrl: (query: AuditParams) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === "" || k === "page" || k === "limit") continue;
      params.set(k, v instanceof Date ? v.toISOString() : String(v));
    }
    return `${API_BASE}/admin/audit/export.csv?${params.toString()}`;
  },
};

export const staffApi = {
  list: () => api<StaffMember[]>("/admin/staff"),
  create: (body: StaffCreateInput) => api<StaffMember>("/admin/staff", { method: "POST", body }),
  update: (id: string, body: StaffUpdateInput) =>
    api<StaffMember>(`/admin/staff/${id}`, { method: "PATCH", body }),
  setActive: (id: string, active: boolean) =>
    api<StaffMember>(`/admin/staff/${id}/${active ? "reactivate" : "disable"}`, { method: "POST" }),
};

export const notificationsApi = {
  /** `unreadOnly` : seulement les non lues ; `unread` (réponse) : total des non lues. */
  list: (page = 1, limit = 10, unreadOnly = false) =>
    api<Paginated<PortalNotification> & { unread: number }>("/notifications", {
      query: { page, limit, ...(unreadOnly ? { unread: "true" } : {}) },
    }),
  markRead: (id: string) => api<void>(`/notifications/${id}/read`, { method: "POST" }),
  markAllRead: () => api<NotificationsReadAll>("/notifications/read-all", { method: "POST" }),
  remove: (id: string) => api<void>(`/notifications/${id}`, { method: "DELETE" }),
  removeAll: () => api<NotificationsDeleted>("/notifications", { method: "DELETE" }),
};
