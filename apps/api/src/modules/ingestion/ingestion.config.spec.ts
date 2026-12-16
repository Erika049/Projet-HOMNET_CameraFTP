import { loadIngestionHookConfig } from "./ingestion.config";

describe("loadIngestionHookConfig", () => {
  const secret = "un-secret-de-dev-suffisant";

  it("URL par défaut vers le poste, installation active hors tests", () => {
    expect(
      loadIngestionHookConfig({ NODE_ENV: "development", SFTPGO_WEBHOOK_SECRET: secret }),
    ).toEqual({
      url: "http://host.docker.internal:3000/api/v1/internal/ingestion/sftpgo-events",
      secret,
      provision: true,
    });
  });

  it("n'installe rien pendant les tests ou si SFTPGO_WEBHOOK_PROVISION=false", () => {
    expect(
      loadIngestionHookConfig({ NODE_ENV: "test", SFTPGO_WEBHOOK_SECRET: secret }).provision,
    ).toBe(false);
    expect(
      loadIngestionHookConfig({ SFTPGO_WEBHOOK_SECRET: secret, SFTPGO_WEBHOOK_PROVISION: "false" })
        .provision,
    ).toBe(false);
  });

  it("refuse un secret court, un secret d'exemple en production ou une URL invalide", () => {
    expect(() => loadIngestionHookConfig({ SFTPGO_WEBHOOK_SECRET: "court" })).toThrow(
      /16 caractères/,
    );
    expect(() =>
      loadIngestionHookConfig({
        NODE_ENV: "production",
        SFTPGO_WEBHOOK_SECRET: "change-me-in-local-development",
      }),
    ).toThrow(/production/);
    expect(() =>
      loadIngestionHookConfig({ SFTPGO_WEBHOOK_SECRET: secret, SFTPGO_WEBHOOK_URL: "ftp://x" }),
    ).toThrow(/URL/);
  });
});
