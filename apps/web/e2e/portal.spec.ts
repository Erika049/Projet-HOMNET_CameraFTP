import { expect, test } from "@playwright/test";

test("affiche le tableau de bord alimenté par l'API réelle", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: /Bonjour Awa/ })).toBeVisible();
  await expect(page.getByText(/Chantier E2E/).first()).toBeVisible();
  await expect(page.getByText("Premium").first()).toBeVisible();

  const profile = await page.request.get("/api/v1/portal/profile");
  expect(profile.status()).toBe(200);
  expect(await profile.json()).toMatchObject({
    clientName: "Chantier E2E",
    displayName: "Awa Kamga",
  });
});

test("liste les images et les demandes d'export du client", async ({ page }) => {
  await page.goto("/galerie");

  await expect(page.getByRole("heading", { name: "Galerie" })).toBeVisible();
  await expect(page.getByText(/3 images/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Ouvrir l'image du/ }).first()).toBeVisible();

  await page.goto("/exports");
  await expect(
    page.getByRole("heading", { name: "Exports et protection des preuves" }),
  ).toBeVisible();

  const exports = await page.request.get("/api/v1/portal/exports");
  expect(exports.status()).toBe(200);
  expect(await exports.json()).toEqual([]);
});
