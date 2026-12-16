import {
  SftpgoGateway,
  UPLOAD_HOOK_ACTION,
  UPLOAD_HOOK_RULE,
  type CameraTransferProtocol,
} from "./sftpgo.gateway";

const CONFIG = {
  baseUrl: "http://sftpgo:8080",
  adminUser: "admin",
  adminPassword: "admin",
  timeoutMs: 5_000,
  cameraHomePrefix: "/srv/sftpgo/data/cameras",
  storage: {
    bucket: "cameraftp",
    region: "us-east-1",
    endpoint: "http://minio:9000",
    accessKey: "cameraftp",
    secretKey: "cameraftp-secret",
  },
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

describe("SftpgoGateway : sessions ouvertes des caméras", () => {
  const user = (over: Record<string, unknown> = {}) => ({
    username: "cam-a",
    status: 1,
    home_dir: "/srv/sftpgo/data/cameras/id-a",
    permissions: { "/": ["list"] },
    filters: {
      max_upload_file_size: 5,
      denied_protocols: ["SSH", "DAV", "HTTP"],
      ftp_security: 0,
    },
    filesystem: { provider: 0 },
    ...over,
  });

  const align = (maxUploadFileSize: number, protocol: CameraTransferProtocol = "FTP") => ({
    username: "cam-a",
    cameraId: "id-a",
    maxUploadFileSize,
    protocol,
  });
  const aligned = {
    provider: 1,
    s3config: {
      bucket: "cameraftp",
      region: "us-east-1",
      endpoint: "http://minio:9000",
      access_key: "cameraftp",
      key_prefix: "incoming/id-a/",
    },
  };

  /** Faux SFTPGo : compte, connexions de deux comptes, et trace des appels d'écriture. */
  function stub(current: Record<string, unknown>): Call[] {
    const calls: Call[] = [];
    jest.spyOn(global, "fetch").mockImplementation(async (input, init) => {
      const url = String(input).replace(CONFIG.baseUrl, "");
      const method = init?.method ?? "GET";
      if (url === "/api/v2/token") return new Response(JSON.stringify({ access_token: "t" }));
      if (method === "GET" && url.startsWith("/api/v2/users/")) {
        return new Response(JSON.stringify(current));
      }
      if (method === "GET" && url === "/api/v2/connections") {
        return new Response(
          JSON.stringify([
            { connection_id: "FTP_1", username: "cam-a" },
            { connection_id: "FTP_2", username: "cam-b" },
          ]),
        );
      }
      calls.push({
        url,
        method,
        body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null,
      });
      return new Response("{}", { status: 200 });
    });
    return calls;
  }

  it("bascule un ancien compte sur MinIO et ferme sa session pour qu'il se reconnecte", async () => {
    const calls = stub(user());
    await expect(new SftpgoGateway(CONFIG).alignCameraUser(align(5))).resolves.toBe(true);

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "PUT /api/v2/users/cam-a",
      "DELETE /api/v2/connections/FTP_1",
    ]);
    expect(calls[0]?.body?.filesystem).toMatchObject({
      provider: 1,
      s3config: { key_prefix: "incoming/id-a/", endpoint: "http://minio:9000" },
    });
  });

  it("ne ferme pas la session si seule la taille maximale change", async () => {
    const calls = stub(user({ filesystem: aligned }));
    await new SftpgoGateway(CONFIG).alignCameraUser(align(9));
    expect(calls.map((c) => c.method)).toEqual(["PUT"]);

    const none = stub(user({ filesystem: aligned }));
    await new SftpgoGateway(CONFIG).alignCameraUser(align(5));
    expect(none).toHaveLength(0);
  });

  it("passage en FTPS : TLS exigé, FTP en clair refusé, session fermée (PH-24)", async () => {
    const calls = stub(user({ filesystem: aligned }));
    await new SftpgoGateway(CONFIG).alignCameraUser(align(5, "FTPS"));
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "PUT /api/v2/users/cam-a",
      "DELETE /api/v2/connections/FTP_1",
    ]);
    expect(calls[0]?.body?.filters).toEqual({
      max_upload_file_size: 5,
      denied_protocols: ["SSH", "DAV", "HTTP"],
      ftp_security: 1,
    });
  });

  it("passage en SFTP : seul SSH reste ouvert ; ordre des protocoles indifférent", async () => {
    const calls = stub(user({ filesystem: aligned }));
    await new SftpgoGateway(CONFIG).alignCameraUser(align(5, "SFTP"));
    expect(calls[0]?.body?.filters).toMatchObject({
      denied_protocols: ["FTP", "DAV", "HTTP"],
      ftp_security: 0,
    });

    const same = stub(
      user({
        filesystem: aligned,
        filters: { max_upload_file_size: 5, denied_protocols: ["HTTP", "FTP", "DAV"] },
      }),
    );
    await new SftpgoGateway(CONFIG).alignCameraUser(align(5, "SFTP"));
    expect(same).toHaveLength(0);
  });

  it("ancien compte sans restriction de protocole : aligné sur FTP", async () => {
    const calls = stub(user({ filesystem: aligned, filters: { max_upload_file_size: 5 } }));
    await new SftpgoGateway(CONFIG).alignCameraUser(align(5));
    expect(calls[0]?.body?.filters).toEqual({
      max_upload_file_size: 5,
      denied_protocols: ["SSH", "DAV", "HTTP"],
      ftp_security: 0,
    });
  });

  it("ferme les sessions ouvertes d'un compte suspendu, pas celles des autres", async () => {
    const calls = stub(user());
    await new SftpgoGateway(CONFIG).setUserEnabled("cam-a", false);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "PUT /api/v2/users/cam-a",
      "DELETE /api/v2/connections/FTP_1",
    ]);

    const enabling = stub(user());
    await new SftpgoGateway(CONFIG).setUserEnabled("cam-a", true);
    expect(enabling.map((c) => c.method)).toEqual(["PUT"]);
  });
});
