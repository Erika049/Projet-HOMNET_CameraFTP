import "../src/load-env";
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { loadSftpgoConfig } from "../src/modules/cameras/sftpgo.config";
import { type CameraTransferProtocol, SftpgoGateway } from "../src/modules/cameras/sftpgo.gateway";

const run = promisify(execFile);
const FTP_PORT = process.env.SFTPGO_FTP_PORT ?? "2121";
const SFTP_PORT = process.env.SFTPGO_SFTP_PORT ?? "2022";

/**
 * Connexion réelle d'un client (curl) au SFTPGo local : simple listage du dossier, sans dépôt,
 * pour ne déclencher aucune réception. Renvoie true si la connexion est acceptée.
 */
async function connects(
  via: "FTP" | "FTPS" | "SFTP",
  username: string,
  password: string,
): Promise<boolean> {
  const url = via === "SFTP" ? `sftp://127.0.0.1:${SFTP_PORT}/` : `ftp://127.0.0.1:${FTP_PORT}/`;
  // --insecure : certificat et clé d'hôte autosignés du poste de développement.
  const tls = via === "FTPS" ? ["--ssl-reqd"] : [];
  try {
    await run("curl", [
      "-sS",
      "--insecure",
      "--max-time",
      "15",
      ...tls,
      "--user",
      `${username}:${password}`,
      "--list-only",
      url,
    ]);
    return true;
  } catch {
    return false;
  }
}

describe("Passerelle SFTPGo intégration réelle (e2e)", () => {
  const gateway = new SftpgoGateway(loadSftpgoConfig());
  const usernames: string[] = [];

  function account(): {
    cameraId: string;
    username: string;
    password: string;
    homeDir: string;
    maxUploadFileSize: number;
    protocol: CameraTransferProtocol;
  } {
    const username = `cam-int-${randomBytes(9).toString("hex")}`;
    usernames.push(username);
    const cameraId = randomUUID();
    return {
      cameraId,
      username,
      password: randomBytes(24).toString("base64url"),
      homeDir: `/srv/sftpgo/data/cameras/${cameraId}`,
      maxUploadFileSize: 5 * 1024 * 1024,
      protocol: "FTP",
    };
  }

  afterEach(async () => {
    await Promise.all(usernames.splice(0).map((username) => gateway.deleteUser(username)));
  });

  it("crée un compte désactivé et applique les permissions caméra", async () => {
    const credentials = account();

    await gateway.createCameraUser({ ...credentials, enabled: false });
    const user = await gateway.getUser(credentials.username);

    expect(user).toMatchObject({ status: 0, home_dir: credentials.homeDir });
    expect(user?.permissions["/"]).toEqual(
      expect.arrayContaining(["list", "upload", "overwrite", "create_dirs"]),
    );
    expect(user?.permissions["/"]).toHaveLength(4);
    expect(user?.filters).toMatchObject({ max_upload_file_size: 5 * 1024 * 1024 });
    // Dépôts écrits dans MinIO, dans le dossier de la caméra (ADR-0013).
    expect(user?.filesystem).toMatchObject({
      provider: 1,
      s3config: {
        bucket: process.env.MINIO_BUCKET ?? "cameraftp",
        key_prefix: `incoming/${credentials.cameraId}/`,
        force_path_style: true,
      },
    });
  });

  it("aligne la taille maximale et le stockage sans toucher au reste du compte", async () => {
    const credentials = account();
    await gateway.createCameraUser({ ...credentials, enabled: true });

    await expect(
      gateway.alignCameraUser({ ...credentials, maxUploadFileSize: 2 * 1024 * 1024 }),
    ).resolves.toBe(true);
    const user = await gateway.getUser(credentials.username);
    expect(user?.filters).toMatchObject({ max_upload_file_size: 2 * 1024 * 1024 });
    expect(user).toMatchObject({ status: 1, home_dir: credentials.homeDir });
    expect(user?.filesystem).toMatchObject({
      provider: 1,
      s3config: { key_prefix: `incoming/${credentials.cameraId}/` },
    });
    await expect(
      gateway.alignCameraUser({ ...credentials, username: "cam-inexistant-000" }),
    ).resolves.toBe(false);
  });

  it("FTP : accepté en clair, refusé en SFTP ; interface web fermée", async () => {
    const credentials = account();
    await gateway.createCameraUser({ ...credentials, enabled: true });

    expect((await gateway.getUser(credentials.username))?.filters).toMatchObject({
      denied_protocols: ["SSH", "DAV", "HTTP"],
    });
    expect(await connects("FTP", credentials.username, credentials.password)).toBe(true);
    expect(await connects("SFTP", credentials.username, credentials.password)).toBe(false);
  });

  it("FTPS : accepté avec TLS, refusé en clair et en SFTP (PH-24)", async () => {
    const credentials = { ...account(), protocol: "FTPS" as const };
    await gateway.createCameraUser({ ...credentials, enabled: true });

    expect(await connects("FTPS", credentials.username, credentials.password)).toBe(true);
    expect(await connects("FTP", credentials.username, credentials.password)).toBe(false);
    expect(await connects("SFTP", credentials.username, credentials.password)).toBe(false);
  });

  it("SFTP : accepté en SFTP, refusé en FTP et FTPS", async () => {
    const credentials = { ...account(), protocol: "SFTP" as const };
    await gateway.createCameraUser({ ...credentials, enabled: true });

    expect(await connects("SFTP", credentials.username, credentials.password)).toBe(true);
    expect(await connects("FTP", credentials.username, credentials.password)).toBe(false);
    expect(await connects("FTPS", credentials.username, credentials.password)).toBe(false);
  });

  it("changement de protocole FTP -> FTPS appliqué au compte existant", async () => {
    const credentials = account();
    await gateway.createCameraUser({ ...credentials, enabled: true });
    expect(await connects("FTP", credentials.username, credentials.password)).toBe(true);

    await gateway.alignCameraUser({ ...credentials, protocol: "FTPS" });
    expect(await connects("FTP", credentials.username, credentials.password)).toBe(false);
    expect(await connects("FTPS", credentials.username, credentials.password)).toBe(true);
  });

  it("réinitialise le mot de passe puis active et suspend le compte", async () => {
    const credentials = account();
    await gateway.createCameraUser({ ...credentials, enabled: true });

    await gateway.resetPassword(credentials.username, randomBytes(24).toString("base64url"));
    await gateway.setUserEnabled(credentials.username, false);
    expect((await gateway.getUser(credentials.username))?.status).toBe(0);

    await gateway.setUserEnabled(credentials.username, true);
    expect((await gateway.getUser(credentials.username))?.status).toBe(1);
  });

  it("supprime le compte de façon idempotente", async () => {
    const credentials = account();
    await gateway.createCameraUser({ ...credentials, enabled: true });

    await gateway.deleteUser(credentials.username);
    await gateway.deleteUser(credentials.username);
    await expect(gateway.getUser(credentials.username)).resolves.toBeNull();
  });
});
