import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import type { Request, Response } from "express";

/**
 * Erreur métier avec un code stable et un message destiné à l'utilisateur (en français).
 * Transformée en enveloppe commune par {@link HttpErrorFilter} (docs/conventions.md §4).
 */
export class AppException extends HttpException {
  constructor(
    readonly code: string,
    message: string,
    status: HttpStatus,
    readonly details: unknown = null,
  ) {
    super({ code, message, details }, status);
  }
}

export const notFound = (code: string, message: string) =>
  new AppException(code, message, HttpStatus.NOT_FOUND);
export const conflict = (code: string, message: string) =>
  new AppException(code, message, HttpStatus.CONFLICT);
export const unprocessable = (code: string, message: string, details: unknown = null) =>
  new AppException(code, message, HttpStatus.UNPROCESSABLE_ENTITY, details);
export const unauthorized = (code: string, message: string, details: unknown = null) =>
  new AppException(code, message, HttpStatus.UNAUTHORIZED, details);
export const forbidden = (code: string, message: string) =>
  new AppException(code, message, HttpStatus.FORBIDDEN);
/** Dépendance indisponible (stockage, SFTPGo…) : l'action peut être retentée. */
export const unavailable = (code: string, message: string) =>
  new AppException(code, message, HttpStatus.SERVICE_UNAVAILABLE);
export const tooMany = (code: string, message: string, details: unknown = null) =>
  new AppException(code, message, HttpStatus.TOO_MANY_REQUESTS, details);

const DEFAULT_CODES: Record<number, [string, string]> = {
  400: ["BAD_REQUEST", "Requête invalide."],
  401: ["UNAUTHENTICATED", "Veuillez vous connecter."],
  403: ["FORBIDDEN", "Vous n'avez pas les droits nécessaires."],
  404: ["NOT_FOUND", "Ressource introuvable."],
  409: ["CONFLICT", "Conflit avec l'état actuel."],
  422: ["UNPROCESSABLE", "Règle métier non satisfaite."],
  429: ["TOO_MANY_REQUESTS", "Trop de tentatives. Réessayez plus tard."],
  503: ["SERVICE_UNAVAILABLE", "Service momentanément indisponible. Réessayez plus tard."],
};

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger("HttpError");

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const requestId = (request.headers["x-request-id"] as string | undefined) ?? null;

    if (exception instanceof AppException) {
      response.status(exception.getStatus()).json({
        code: exception.code,
        message: exception.message,
        details: exception.details,
        requestId,
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const [code, message] = DEFAULT_CODES[status] ?? ["HTTP_ERROR", "Erreur."];
      response.status(status).json({ code, message, details: null, requestId });
      return;
    }

    this.logger.error(
      JSON.stringify({
        msg: "Unhandled exception",
        requestId,
        route: request.url,
        error: exception instanceof Error ? exception.message : String(exception),
      }),
      exception instanceof Error ? exception.stack : undefined,
    );
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      code: "INTERNAL_ERROR",
      message: "Une erreur inattendue est survenue. Réessayez ou contactez le support HOMNET.",
      details: null,
      requestId,
    });
  }
}
