import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureHttp } from "../src/app.setup";

describe("Health (e2e)", () => {
  let app: NestExpressApplication | undefined;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureHttp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it("GET /api/v1/health", async () => {
    await request(app!.getHttpServer()).get("/api/v1/health").expect(200).expect({ status: "ok" });
  });
});
