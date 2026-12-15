import { expect, test } from "@playwright/test";

test("un visiteur non connecté est redirigé vers la connexion", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Connexion" })).toBeVisible();
  await expect(page.getByLabel("Identifiant")).toBeVisible();
  await expect(page.getByLabel("Mot de passe")).toBeVisible();
});

test("le parcours de connexion demande un code après le mot de passe", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Identifiant").fill("e2e-portal");
  await page.getByLabel("Mot de passe").fill("Chantier1!");
  await page.getByRole("button", { name: "Continuer" }).click();

  await expect(page).toHaveURL(/\/otp$/);
  await expect(page.getByRole("heading", { name: "Vérification" })).toBeVisible();
  await expect(page.getByLabel(/Code de vérification/)).toBeVisible();
});
