import "dotenv/config";

const baseUrl = (process.env.SFTPGO_ADMIN_URL ?? "http://localhost:8080").replace(/\/+$/, "");
const adminUser = process.env.SFTPGO_ADMIN_USER ?? "admin";
const adminPassword = process.env.SFTPGO_ADMIN_PASSWORD ?? "admin";
const demoPassword = process.env.SFTPGO_DEMO_PASSWORD ?? "Demo123!";
const usernames = ["cam-demo-01", "cam-demo-02"];
const cameraPermissions = ["list", "upload", "overwrite", "create_dirs"];

async function main() {
  const token = await getToken();
  for (const username of usernames) {
    const existing = await request(`/api/v2/users/${encodeURIComponent(username)}`, token, {
      allow404: true,
    });
    if (existing) {
      await request(`/api/v2/users/${encodeURIComponent(username)}`, token, {
        method: "PUT",
        body: {
          ...existing,
          home_dir: `/srv/sftpgo/data/${username}`,
          permissions: { "/": cameraPermissions },
        },
      });
      console.log(`SFTPGo : ${username} existe déjà et a été aligné`);
      continue;
    }

    const created = await request("/api/v2/users", token, {
      method: "POST",
      body: {
        username,
        password: demoPassword,
        status: 1,
        home_dir: `/srv/sftpgo/data/${username}`,
        permissions: { "/": cameraPermissions },
      },
    });
    if (!created) throw new Error(`Création SFTPGo refusée pour ${username}`);
    console.log(`SFTPGo : ${username} créé`);
  }
}

async function getToken() {
  const credentials = Buffer.from(`${adminUser}:${adminPassword}`).toString("base64");
  const response = await fetch(`${baseUrl}/api/v2/token`, {
    method: "GET",
    headers: { Authorization: `Basic ${credentials}` },
  });
  if (!response.ok) {
    throw new Error(`Authentification SFTPGo refusée (${response.status})`);
  }
  const payload = await response.json();
  if (typeof payload.access_token !== "string") {
    throw new Error("Jeton SFTPGo absent de la réponse");
  }
  return payload.access_token;
}

async function request(path, token, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (response.status === 404 && options.allow404) return null;
  if (!response.ok) {
    throw new Error(`Requête SFTPGo ${path} en échec (${response.status})`);
  }
  if (response.status === 204) return true;
  return response.json();
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
