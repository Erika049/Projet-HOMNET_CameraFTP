import type TestAgent from "supertest/lib/agent";
import {
  createTestApp,
  createUser,
  signIn,
  type TestContext,
  uid,
  uniquePhone,
} from "./support/app";

/**
 * Page Notifications et compteur de la cloche (NOT-01) : filtre « non lues », « tout marquer
 * comme lu », cloisonnement entre clients et entre portail et console.
 */
describe("Notifications : page et compteur de la cloche (e2e)", () => {
  let ctx: TestContext;
  let alice: TestAgent;
  let bob: TestAgent;
  let staff: TestAgent;
  let aliceId: string;
  let bobId: string;
  const clientIds: string[] = [];
  const consoleIds: string[] = [];

  async function clientUser() {
    const login = `notif-${uid()}`;
    const client = await ctx.prisma.client.create({
      data: {
        code: `CLI-${uid().toUpperCase()}`,
        login,
        name: "Notifications E2E",
        email: `${login}@example.cm`,
        phone: uniquePhone(),
        status: "ACTIVE",
        storagePrefix: `clients/${login}/`,
      },
    });
    clientIds.push(client.id);
    const user = await createUser(ctx.prisma, "CLIENT", { clientId: client.id });
    return {
      user,
      clientId: client.id,
      agent: await signIn(ctx, user.login, user.password, user.phone),
    };
  }

  const portal = (userId: string, clientId: string, subject: string, read = false) =>
    ctx.prisma.notification.create({
      data: {
        userId,
        clientId,
        event: "video.ready",
        channel: "PORTAL",
        subject,
        body: `${subject} : détail`,
        status: read ? "READ" : "SENT",
        readAt: read ? new Date() : null,
      },
    });

  beforeAll(async () => {
    ctx = await createTestApp();
    const a = await clientUser();
    const b = await clientUser();
    alice = a.agent;
    bob = b.agent;
    aliceId = a.user.id;
    bobId = b.user.id;
    await portal(aliceId, a.clientId, "Alice 1");
    await portal(aliceId, a.clientId, "Alice 2");
    await portal(aliceId, a.clientId, "Alice lue", true);
    await portal(bobId, b.clientId, "Bob 1");
    const support = await createUser(ctx.prisma, "SUPPORT");
    staff = await signIn(ctx, support.login, support.password, support.phone);
    const row = await ctx.prisma.notification.create({
      data: {
        event: "camera.offline",
        channel: "CONSOLE",
        subject: `Console ${uid()}`,
        body: "Caméra hors ligne",
      },
    });
    consoleIds.push(row.id);
  });

  afterAll(async () => {
    await ctx.prisma.notification.deleteMany({
      where: { OR: [{ clientId: { in: clientIds } }, { id: { in: consoleIds } }] },
    });
    await ctx.close();
  });

  it("donne le nombre de non lues et filtre les non lues", async () => {
    const all = await alice.get("/api/v1/notifications?page=1&limit=20").expect(200);
    expect(all.body.total).toBe(3);
    expect(all.body.unread).toBe(2);
    const unread = await alice.get("/api/v1/notifications?unread=true").expect(200);
    expect(unread.body.total).toBe(2);
    expect(unread.body.unread).toBe(2);
    expect(unread.body.items.map((n: { subject: string }) => n.subject).sort()).toEqual([
      "Alice 1",
      "Alice 2",
    ]);
  });

  it("refuse un filtre invalide", async () => {
    await alice.get("/api/v1/notifications?unread=peut-etre").expect(400);
  });

  it("tout marquer comme lu ne touche que ses propres notifications", async () => {
    const res = await alice.post("/api/v1/notifications/read-all").expect(200);
    expect(res.body).toEqual({ updated: 2 });
    const after = await alice.get("/api/v1/notifications").expect(200);
    expect(after.body.unread).toBe(0);
    const rows = await ctx.prisma.notification.findMany({
      where: { userId: aliceId, channel: "PORTAL" },
    });
    expect(rows.every((n) => n.readAt !== null && n.status === "READ")).toBe(true);
    const bobList = await bob.get("/api/v1/notifications").expect(200);
    expect(bobList.body.unread).toBe(1);
    const again = await alice.post("/api/v1/notifications/read-all").expect(200);
    expect(again.body).toEqual({ updated: 0 });
  });

  it("un client ne peut pas lire la notification d'un autre", async () => {
    const bobRow = await ctx.prisma.notification.findFirstOrThrow({ where: { userId: bobId } });
    await alice.post(`/api/v1/notifications/${bobRow.id}/read`).expect(404);
    await alice.post(`/api/v1/notifications/${consoleIds[0]}/read`).expect(404);
    expect(
      (await ctx.prisma.notification.findUniqueOrThrow({ where: { id: bobRow.id } })).readAt,
    ).toBeNull();
  });

  it("la console voit et marque ses notifications, sans toucher au portail", async () => {
    const list = await staff.get("/api/v1/notifications?unread=true&limit=100").expect(200);
    expect(list.body.items.some((n: { id: string }) => n.id === consoleIds[0])).toBe(true);
    expect(list.body.unread).toBeGreaterThanOrEqual(1);
    const res = await staff.post("/api/v1/notifications/read-all").expect(200);
    expect(res.body.updated).toBeGreaterThanOrEqual(1);
    expect((await staff.get("/api/v1/notifications").expect(200)).body.unread).toBe(0);
    expect((await bob.get("/api/v1/notifications").expect(200)).body.unread).toBe(1);
  });

  it("supprime une notification de la page, sans l'effacer de l'historique des envois", async () => {
    const target = await ctx.prisma.notification.findFirstOrThrow({
      where: { userId: aliceId, subject: "Alice 1" },
    });
    await alice.delete(`/api/v1/notifications/${target.id}`).expect(204);

    const list = await alice.get("/api/v1/notifications").expect(200);
    expect(list.body.total).toBe(2);
    expect(list.body.items.some((n: { id: string }) => n.id === target.id)).toBe(false);
    const row = await ctx.prisma.notification.findUniqueOrThrow({ where: { id: target.id } });
    expect(row.dismissedAt).not.toBeNull();
    // Déjà supprimée : introuvable, et plus marquable comme lue.
    await alice.delete(`/api/v1/notifications/${target.id}`).expect(404);
    await alice.post(`/api/v1/notifications/${target.id}/read`).expect(404);
  });

  it("refuse de supprimer la notification d'un autre client ou de la console", async () => {
    const bobRow = await ctx.prisma.notification.findFirstOrThrow({ where: { userId: bobId } });
    await alice.delete(`/api/v1/notifications/${bobRow.id}`).expect(404);
    await alice.delete(`/api/v1/notifications/${consoleIds[0]}`).expect(404);
    await alice.delete("/api/v1/notifications/pas-un-uuid").expect(400);
    expect(
      (await ctx.prisma.notification.findUniqueOrThrow({ where: { id: bobRow.id } })).dismissedAt,
    ).toBeNull();
  });

  it("tout supprimer ne retire que ses propres notifications", async () => {
    const res = await alice.delete("/api/v1/notifications").expect(200);
    expect(res.body).toEqual({ deleted: 2 });
    const after = await alice.get("/api/v1/notifications").expect(200);
    expect(after.body).toMatchObject({ total: 0, unread: 0 });
    expect((await bob.get("/api/v1/notifications").expect(200)).body.total).toBe(1);
    expect(
      await ctx.prisma.notification.count({ where: { userId: aliceId, channel: "PORTAL" } }),
    ).toBe(3);
  });

  it("la console supprime une notification partagée", async () => {
    await staff.delete(`/api/v1/notifications/${consoleIds[0]}`).expect(204);
    const list = await staff.get("/api/v1/notifications?limit=100").expect(200);
    expect(list.body.items.some((n: { id: string }) => n.id === consoleIds[0])).toBe(false);
  });

  it("exige une session", async () => {
    await ctx.http().get("/api/v1/notifications").expect(401);
    await ctx.http().post("/api/v1/notifications/read-all").expect(401);
    await ctx.http().delete("/api/v1/notifications").expect(401);
  });
});
