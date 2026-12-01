import { HealthController } from "./health.controller";

describe("HealthController", () => {
  it("retourne le statut ok", () => {
    expect(new HealthController().check()).toEqual({ status: "ok" });
  });
});
