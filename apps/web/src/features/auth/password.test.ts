import { describe, expect, it } from "vitest";
import { getPasswordChecks, isPasswordValid } from "./password";

describe("password", () => {
  it("valide un mot de passe conforme", () => {
    expect(isPasswordValid("Chantier1!")).toBe(true);
  });

  it("rejette un mot de passe sans majuscule, chiffre ou symbole", () => {
    expect(isPasswordValid("chantier1!")).toBe(false);
    expect(isPasswordValid("Chantier!!")).toBe(false);
    expect(isPasswordValid("Chantier1")).toBe(false);
  });

  it("rejette un mot de passe trop court", () => {
    const checks = getPasswordChecks("Ab1!");
    expect(checks.minLength).toBe(false);
    expect(checks.lowercase).toBe(true);
    expect(checks.uppercase).toBe(true);
    expect(checks.digit).toBe(true);
    expect(checks.symbol).toBe(true);
  });
});
