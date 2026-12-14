import { hasPermission, passwordSchema, ROLE_PERMISSIONS } from "@camera-ftp/shared";
import { maskPhone } from "../notifications/notifications.service";
import { PasswordService } from "./password.service";

describe("Politique de mot de passe (8 caractères, majuscule, minuscule, chiffre, symbole)", () => {
  it.each([
    ["Abcdef1!", true],
    ["Été2026#", true],
    ["abcdef1!", false],
    ["ABCDEF1!", false],
    ["Abcdefg!", false],
    ["Abcdefg1", false],
    ["Ab1!", false],
  ])("%s → %s", (value, valid) => {
    expect(passwordSchema.safeParse(value).success).toBe(valid);
  });

  it("indique en français ce qui manque", () => {
    const result = passwordSchema.safeParse("abc");
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain("une majuscule");
  });

  it("génère des mots de passe temporaires conformes et différents", () => {
    const service = new PasswordService();
    const values = new Set(Array.from({ length: 50 }, () => service.generateTemporary()));
    expect(values.size).toBe(50);
    for (const value of values) {
      expect(passwordSchema.safeParse(value).success).toBe(true);
      expect(value).toMatch(/^Tmp-\w{4}-\w{4}-\w{2}$/);
    }
  });
});

describe("Profils et permissions (IAM-01, moindre privilège)", () => {
  it("le client n'a que l'accès au portail", () => {
    expect(ROLE_PERMISSIONS.CLIENT).toEqual(["portal.access"]);
  });

  it("le support consulte et récupère les comptes, sans créer ni désactiver", () => {
    expect(hasPermission("SUPPORT", "clients.read")).toBe(true);
    expect(hasPermission("SUPPORT", "clients.reset_credentials")).toBe(true);
    expect(hasPermission("SUPPORT", "clients.create")).toBe(false);
    expect(hasPermission("SUPPORT", "clients.disable")).toBe(false);
  });

  it("seul le super-administrateur gère l'équipe et les paramètres", () => {
    expect(hasPermission("SUPER_ADMIN", "staff.manage")).toBe(true);
    expect(hasPermission("ADMIN", "staff.manage")).toBe(false);
    expect(hasPermission("ADMIN", "settings.manage")).toBe(false);
  });

  it("aucun profil HOMNET n'a l'accès au portail client", () => {
    for (const role of ["SUPER_ADMIN", "ADMIN", "SUPPORT"] as const) {
      expect(hasPermission(role, "portal.access")).toBe(false);
    }
  });
});

describe("Masquage des numéros (maquettes : +237 6•• •• •• 42)", () => {
  it("masque un numéro camerounais", () => {
    expect(maskPhone("+237677412042")).toBe("+237 6•• •• •• 42");
  });
});
