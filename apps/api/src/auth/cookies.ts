import { AUTH_ACCESS_COOKIE, AUTH_REFRESH_COOKIE } from "@camera-ftp/shared";
import type { AuthConfig } from "./auth.config";
import type { AuthHttpRequest, AuthHttpResponse } from "./auth.types";

const ACCESS_COOKIE_PATH = "/";
const REFRESH_COOKIE_PATH = "/api/v1/auth";

export function readCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;

  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    if (key !== name) continue;
    const value = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }

  return null;
}

export function readAccessToken(request: AuthHttpRequest): string | null {
  const authorization = request.headers.authorization;
  if (authorization?.startsWith("Bearer ")) {
    return authorization.slice("Bearer ".length).trim() || null;
  }
  return readCookie(request.headers.cookie, AUTH_ACCESS_COOKIE);
}

export function readRefreshToken(request: AuthHttpRequest): string | null {
  return readCookie(request.headers.cookie, AUTH_REFRESH_COOKIE);
}

export function setAuthCookies(
  response: AuthHttpResponse,
  tokens: {
    accessToken: string;
    refreshToken: string;
    accessMaxAgeSeconds: number;
    refreshMaxAgeSeconds: number;
  },
  config: AuthConfig,
): void {
  response.setHeader("Set-Cookie", [
    serializeCookie(AUTH_ACCESS_COOKIE, tokens.accessToken, {
      maxAgeSeconds: tokens.accessMaxAgeSeconds,
      path: ACCESS_COOKIE_PATH,
      config,
    }),
    serializeCookie(AUTH_REFRESH_COOKIE, tokens.refreshToken, {
      maxAgeSeconds: tokens.refreshMaxAgeSeconds,
      path: REFRESH_COOKIE_PATH,
      config,
    }),
  ]);
}

export function clearAuthCookies(response: AuthHttpResponse, config: AuthConfig): void {
  response.setHeader("Set-Cookie", [
    serializeCookie(AUTH_ACCESS_COOKIE, "", { maxAgeSeconds: 0, path: ACCESS_COOKIE_PATH, config }),
    serializeCookie(AUTH_REFRESH_COOKIE, "", {
      maxAgeSeconds: 0,
      path: REFRESH_COOKIE_PATH,
      config,
    }),
  ]);
}

function serializeCookie(
  name: string,
  value: string,
  options: { maxAgeSeconds: number; path: string; config: AuthConfig },
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path}`,
    `Max-Age=${Math.max(0, Math.trunc(options.maxAgeSeconds))}`,
    "HttpOnly",
    "SameSite=Lax",
  ];

  if (options.config.cookieSecure) parts.push("Secure");
  if (options.config.cookieDomain) parts.push(`Domain=${options.config.cookieDomain}`);

  return parts.join("; ");
}
