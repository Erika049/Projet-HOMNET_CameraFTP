import { Controller, Get, Param, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { notFound } from "../../common/errors";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { type AuthUser, CurrentUser } from "./auth.decorators";
import { FileAccessService } from "./file-access.service";

/** Téléchargement protégé : session valide + lien temporaire personnel + droits revérifiés. */
@ApiTags("Fichiers")
@Controller("files")
export class FilesController {
  constructor(private readonly files: FileAccessService) {}

  @Get(":token")
  @ApiOperation({ summary: "Télécharge un fichier à partir d'un lien temporaire émis par l'API" })
  async download(
    @CurrentUser() user: AuthUser,
    @Param("token") token: string,
    @ReqMeta() meta: RequestMeta,
    @Res() res: Response,
  ): Promise<void> {
    const link = await this.files.resolve(user, token);
    if (!link)
      throw notFound("LINK_EXPIRED", "Ce lien a expiré. Rouvrez le fichier depuis votre espace.");
    const file = await this.files.open(link);
    await this.files.recordDownload(user, link, meta);
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("Content-Length", String(file.size));
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Disposition",
      `${link.disposition}; filename*=UTF-8''${encodeURIComponent(link.filename)}`,
    );
    file.stream.pipe(res);
  }
}
