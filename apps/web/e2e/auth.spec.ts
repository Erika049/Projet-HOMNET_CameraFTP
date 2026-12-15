import { expect, test } from "@playwright/test";

test("un visiteur non connecté est redirigé vers la connexion commune", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveURL(/\/connexion$/);
  await expect(page.getByRole("heading", { name: "Connexion" })).toBeVisible();
  await expect(page.getByLabel(/^Identifiant/)).toBeVisible();
  await expect(page.getByLabel(/^Mot de passe/)).toBeVisible();
});

test("les anciennes adresses de connexion mènent au même écran", async ({ page }) => {
  for (const legacy of ["/login", "/admin/connexion"]) {
    await page.goto(legacy);
    await expect(page).toHaveURL(/\/connexion$/);
    await expect(page.getByRole("heading", { name: "Connexion" })).toBeVisible();
  }
});

test("le parcours de connexion demande un code après le mot de passe", async ({ page }) => {
  await page.goto("/connexion");
  await page.getByLabel(/^Identifiant/).fill("e2e-portal");
  await page.getByLabel(/^Mot de passe/).fill("Chantier1!");
  await page.getByRole("button", { name: "Continuer" }).click();

  await expect(page.getByRole("heading", { name: "Vérification" })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(6);
  await expect(page.getByRole("button", { name: "Valider" })).toBeVisible();
});
