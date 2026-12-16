/**
 * Client HTTP unique du portail. Les cookies de session (httpOnly) sont envoyés automatiquement ;
 * aucun jeton n'est lisible ni stocké côté navigateur. Sur une session expirée, une seule
 * tentative de rafraîchissement est faite avant de renvoyer l'erreur.
 */

export const API_BASE = "/api/v1";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: unknown = null,
  ) {
    super(message);
  }

  /** Message d'un champ précis renvoyé par la validation du serveur. */
  fieldError(field: string): string | undefined {
    const fields = (this.details as { fields?: { field: string; message: string }[] } | null)
      ?.fields;
    return fields?.find((f) => f.field === field)?.message;
  }
}

const NO_REFRESH = [
  "/auth/login",
  "/auth/otp/",
  "/auth/refresh",
  "/auth/password/",
  "/auth/logout",
];
let refreshing: Promise<boolean> | null = null;

export async function refreshSession(): Promise<boolean> {
  refreshing ??= fetch(`${API_BASE}/auth/refresh`, { method: "POST", credentials: "include" })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      setTimeout(() => (refreshing = null), 0);
    });
  return refreshing;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
}

export async function api<T>(
  path: string,
  options: RequestOptions = {},
  retried = false,
): Promise<T> {
  const url = new URL(`${API_BASE}${path}`, window.location.origin);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== null && value !== "")
      url.searchParams.set(key, String(value));
  }
  let response: Response;
  try {
    response = await fetch(url.toString().replace(window.location.origin, ""), {
      method: options.method ?? "GET",
      credentials: "include",
      headers: options.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Connexion au serveur impossible. Vérifiez votre réseau et réessayez.",
    );
  }

  if (response.status === 401 && !retried && !NO_REFRESH.some((p) => path.startsWith(p))) {
    if (await refreshSession()) return api<T>(path, options, true);
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  const data: unknown = text ? safeJson(text) : null;

  if (!response.ok) {
    const err = (data ?? {}) as { code?: string; message?: string; details?: unknown };
    throw new ApiError(
      response.status,
      err.code ?? "HTTP_ERROR",
      err.message ?? "Une erreur est survenue. Réessayez ou contactez le support HOMNET.",
      err.details ?? null,
    );
  }
  return data as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "Une erreur est survenue. Réessayez ou contactez le support HOMNET.";
}
