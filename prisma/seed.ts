/**
 * Données de test communes (docs/database.md §7). Idempotent : peut être rejoué sur une base
 * existante. Aucune donnée personnelle réelle, mots de passe de développement uniquement.
 *
 *   super-admin : admin / Admin123!      (+237 600 000 001)
 *   support     : support / Support123!  (+237 600 000 002)
 *   client      : client-demo / Demo123! (+237 600 000 010)
 *
 * En développement, les codes OTP s'affichent dans la console de l'API.
 * Les offres, caméras et images de démonstration sont ajoutées par leurs modules respectifs.
 */
import { PrismaClient, type UserRole } from "@prisma/client";
import argon2 from "argon2";

const prisma = new PrismaClient();

async function upsertStaff(
  login: string,
  displayName: string,
  role: UserRole,
  password: string,
  phone: string,
): Promise<void> {
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  await prisma.user.upsert({
    where: { login },
    update: {},
    create: {
      login,
      displayName,
      role,
      passwordHash,
      phone,
      email: `${login}@homnet.local`,
      passwordChangedAt: new Date(),
    },
  });
}

async function main(): Promise<void> {
  await upsertStaff("admin", "Admin HOMNET", "SUPER_ADMIN", "Admin123!", "+237600000001");
  await upsertStaff("support", "Support HOMNET", "SUPPORT", "Support123!", "+237600000002");

  const existing = await prisma.client.findUnique({ where: { login: "client-demo" } });
  if (!existing) {
    const seq = await prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('client_code_seq') AS n`;
    await prisma.client.create({
      data: {
        code: `CLI-${String(seq[0]?.n ?? 1).padStart(4, "0")}`,
        login: "client-demo",
        companyName: "Client Démo SARL",
        contactName: "Contact Démo",
        email: "client-demo@example.cm",
        phone: "+237600000010",
        address: "Akwa, Douala",
        storagePrefix: "clients/client-demo/",
        users: {
          create: {
            login: "client-demo",
            displayName: "Contact Démo",
            role: "CLIENT",
            email: "client-demo@example.cm",
            phone: "+237600000010",
            passwordHash: await argon2.hash("Demo123!", { type: argon2.argon2id }),
            passwordChangedAt: new Date(),
          },
        },
      },
    });
  }
  console.log("Seed identité : admin, support et client-demo prêts.");
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
