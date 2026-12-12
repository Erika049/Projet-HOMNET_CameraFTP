import type { AuthRole, AuthUser } from "@camera-ftp/shared";

export type AuthPrincipal = {
  userId: string;
  sessionId: string;
  role: AuthRole;
  clientId: string | null;
  mustChangePassword: boolean;
  login: string;
  displayName: string;
};

export type AuthHttpRequest = {
  headers: {
    cookie?: string;
    authorization?: string;
    "user-agent"?: string;
  };
  ip?: string;
  user?: AuthPrincipal;
};

export type AuthHttpResponse = {
  setHeader(name: "Set-Cookie", value: string[]): void;
};

export type AuthUserRecord = AuthUser & {
  sessionId: string;
};

export type AuthRequestMeta = {
  ipAddress?: string;
  userAgent?: string;
};
