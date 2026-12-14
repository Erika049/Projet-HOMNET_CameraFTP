import "../src/load-env";
import { randomBytes, randomUUID } from "node:crypto";
import { loadSftpgoConfig } from "../src/modules/cameras/sftpgo.config";
import { SftpgoGateway } from "../src/modules/cameras/sftpgo.gateway";

describe("Passerelle SFTPGo intégration réelle (e2e)", () => {
  const gateway = new SftpgoGateway(loadSftpgoConfig());
  const usernames: string[] = [];

  function account(): { username: string; password: string; homeDir: string } {
    const username = `cam-int-${randomBytes(9).toString("hex")}`;
    usernames.push(username);
    return {
      username,
      password: randomBytes(24).toString("base64url"),
      homeDir: `/srv/sftpgo/data/cameras/${randomUUID()}`,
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
