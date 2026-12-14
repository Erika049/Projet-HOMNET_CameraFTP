import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "node:crypto";

/** Contexte d'une requête, transmis explicitement aux services qui auditent. */
/** Longueurs bornées par les colonnes `user_agent` VarChar(255) et `ip_address` VarChar(45). */
export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export const SYSTEM_META: RequestMeta = { ip: null, userAgent: "system", requestId: null };

/** Attribue un identifiant à chaque requête (réutilise celui du proxy s'il est fourni). */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.headers["x-request-id"];
  const id =
    typeof incoming === "string" && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
  req.headers["x-request-id"] = id;
  res.setHeader("x-request-id", id);
  next();
}

export function extractRequestMeta(req: Request): RequestMeta {
  const userAgent = req.headers["user-agent"];
  return {
    ip: req.ip ?? null,
    userAgent: typeof userAgent === "string" ? userAgent.slice(0, 255) : null,
    requestId: (req.headers["x-request-id"] as string | undefined) ?? null,
  };
}

export const ReqMeta = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestMeta => {
    return extractRequestMeta(ctx.switchToHttp().getRequest<Request>());
  },
);
