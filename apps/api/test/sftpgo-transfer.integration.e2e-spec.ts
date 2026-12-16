import "../src/load-env";
import { randomBytes, randomUUID } from "node:crypto";
import { loadSftpgoConfig } from "../src/modules/cameras/sftpgo.config";
import { SftpgoGateway } from "../src/modules/cameras/sftpgo.gateway";

describe("Passerelle SFTPGo intégration réelle (e2e)", () => {
  const gateway = new SftpgoGateway(loadSftpgoConfig());
  const usernames: string[] = [];

  function account(): {
    cameraId: string;
    username: string;
    password: string;
    homeDir: string;
    maxUploadFileSize: number;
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
      gateway.alignCameraUser(credentials.username, credentials.cameraId, 2 * 1024 * 1024),
    ).resolves.toBe(true);
    const user = await gateway.getUser(credentials.username);
    expect(user?.filters).toMatchObject({ max_upload_file_size: 2 * 1024 * 1024 });
    expect(user).toMatchObject({ status: 1, home_dir: credentials.homeDir });
    expect(user?.filesystem).toMatchObject({
      provider: 1,
      s3config: { key_prefix: `incoming/${credentials.cameraId}/` },
    });
    await expect(
      gateway.alignCameraUser("cam-inexistant-000", credentials.cameraId, 1),
    ).resolves.toBe(false);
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
