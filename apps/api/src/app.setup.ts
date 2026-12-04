import type { NestExpressApplication } from "@nestjs/platform-express";
import cookieParser from "cookie-parser";

/** Réglages HTTP communs au serveur et aux tests de bout en bout. */
export function configureHttp(app: NestExpressApplication): void {
  // Derrière Caddy : l'adresse IP réelle du client est lue dans X-Forwarded-For (audit).
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(cookieParser());
  app.setGlobalPrefix("api/v1");
}
