import { Controller, Headers, HttpCode, Inject, Post, Query } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { sftpgoUploadEventSchema } from "@camera-ftp/shared";
import { createHash, timingSafeEqual } from "node:crypto";
import { unauthorized } from "../../common/errors";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { Public } from "../identity/auth.decorators";
import { UPLOAD_HOOK_USERNAME } from "../cameras/sftpgo.gateway";
import { INGESTION_HOOK_CONFIG, type IngestionHookConfig } from "./ingestion.config";
import { type IngestionEventResult, IngestionService } from "./ingestion.service";

/**
 * Route interne appelée par SFTPGo (pas par les navigateurs) : authentifiée par le secret
 * partagé SFTPGO_WEBHOOK_SECRET, sans session. Réponse immédiate (202), traitement en file.
 */
@ApiExcludeController()
@Controller("internal/ingestion")
export class IngestionController {
  private readonly validate = new ZodValidationPipe(sftpgoUploadEventSchema);

  constructor(
    private readonly ingestion: IngestionService,
    @Inject(INGESTION_HOOK_CONFIG) private readonly config: IngestionHookConfig,
  ) {}

  @Public()
  @Post("sftpgo-events")
  @HttpCode(202)
  async sftpgoEvent(
    @Headers("authorization") authorization: string | undefined,
    @Query() query: unknown,
  ): Promise<{ result: IngestionEventResult }> {
    if (!this.authorized(authorization)) {
      throw unauthorized("INGESTION_UNAUTHORIZED", "Appel de réception non autorisé.");
    }
    return { result: await this.ingestion.handleUploadEvent(this.validate.transform(query)) };
  }

  /** Comparaison en temps constant (empreintes de même longueur) du couple attendu. */
  private authorized(header: string | undefined): boolean {
    if (!header?.startsWith("Basic ")) return false;
    const expected = Buffer.from(`${UPLOAD_HOOK_USERNAME}:${this.config.secret}`).toString(
      "base64",
    );
    const digest = (value: string) => createHash("sha256").update(value).digest();
    return timingSafeEqual(digest(header.slice(6).trim()), digest(expected));
  }
}
