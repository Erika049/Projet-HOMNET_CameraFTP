import "reflect-metadata";
import "./load-env";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix("api/v1");
  app.enableCors({
    origin: process.env.APP_URL ?? "http://localhost:5173",
    credentials: true,
  });
  app.enableShutdownHooks();

  const swaggerConfig = new DocumentBuilder()
    .setTitle("Camera FTP API")
    .setDescription("API du portail client et de la console d'administration Camera FTP")
    .setVersion("1.0")
    .addCookieAuth("session")
    .build();
  SwaggerModule.setup("api/docs", app, SwaggerModule.createDocument(app, swaggerConfig));

  const port = Number(process.env.API_PORT ?? 3000);
  await app.listen(port);
  console.log(`API Camera FTP écoute sur http://localhost:${port}/api/v1`);
}

void bootstrap();
