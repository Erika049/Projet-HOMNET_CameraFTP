import { SftpgoGateway, UPLOAD_HOOK_ACTION, UPLOAD_HOOK_RULE } from "./sftpgo.gateway";

const CONFIG = {
  baseUrl: "http://sftpgo:8080",
  adminUser: "admin",
  adminPassword: "admin",
  timeoutMs: 5_000,
  cameraHomePrefix: "/srv/sftpgo/data/cameras",
};

type Call = { url: string; method: string; body: Record<string, unknown> | null };

/** Faux SFTPGo : jeton, puis réponses données par `respond` pour chaque appel d'API. */
function stubSftpgo(respond: (call: Call) => number): Call[] {
  const calls: Call[] = [];
  jest.spyOn(global, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.endsWith("/api/v2/token")) {
      return new Response(JSON.stringify({ access_token: "t" }), { status: 200 });
    }
    const call = {
      url,
      method: init?.method ?? "GET",
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null,
    };
    calls.push(call);
    return new Response("{}", { status: respond(call) });
  });
  return calls;
}

afterEach(() => jest.restoreAllMocks());

describe("SftpgoGateway.ensureUploadHook", () => {
  it("crée l'action et la règle si elles n'existent pas (PUT 404 puis POST)", async () => {
    const calls = stubSftpgo((c) => (c.method === "PUT" ? 404 : 201));
    await new SftpgoGateway(CONFIG).ensureUploadHook({
      endpoint: "http://api:3000/api/v1/internal/ingestion/sftpgo-events",
      secret: "un-secret-de-test-assez-long",
    });

    expect(calls.map((c) => `${c.method} ${c.url.replace(CONFIG.baseUrl, "")}`)).toEqual([
      `PUT /api/v2/eventactions/${UPLOAD_HOOK_ACTION}`,
      "POST /api/v2/eventactions",
      `PUT /api/v2/eventrules/${UPLOAD_HOOK_RULE}`,
      "POST /api/v2/eventrules",
    ]);
    const http = (calls[1]?.body?.options as { http_config: Record<string, unknown> }).http_config;
    expect(http).toMatchObject({
      endpoint: "http://api:3000/api/v1/internal/ingestion/sftpgo-events",
      method: "POST",
      username: "sftpgo",
      password: { status: "Plain", payload: "un-secret-de-test-assez-long" },
    });
    // Données de l'événement en paramètres d'URL (encodés par SFTPGo), jamais dans un corps.
    expect(http.body).toBeUndefined();
    expect(http.query_parameters).toEqual(
      expect.arrayContaining([
        { key: "uid", value: "{{.UID}}" },
        { key: "username", value: "{{.Name}}" },
        { key: "virtualPath", value: "{{.VirtualPath}}" },
        { key: "status", value: "{{.Status}}" },
      ]),
    );
    expect(calls[3]?.body).toMatchObject({
      status: 1,
      trigger: 1,
      conditions: {
        fs_events: ["upload"],
        options: { names: [{ pattern: "cam*" }], event_statuses: [1, 2, 3] },
      },
      actions: [{ name: UPLOAD_HOOK_ACTION, relation_options: { execute_sync: false } }],
    });
  });

  it("met à jour sans recréer quand elles existent déjà (idempotent)", async () => {
    const calls = stubSftpgo(() => 200);
    await new SftpgoGateway(CONFIG).ensureUploadHook({
      endpoint: "http://a/b",
      secret: "x".repeat(20),
    });
    expect(calls.map((c) => c.method)).toEqual(["PUT", "PUT"]);
  });

  it("remonte une erreur SFTPGo autre que 404", async () => {
    stubSftpgo(() => 500);
    await expect(
      new SftpgoGateway(CONFIG).ensureUploadHook({
        endpoint: "http://a/b",
        secret: "x".repeat(20),
      }),
    ).rejects.toThrow(/action de dépôt/);
  });
});
