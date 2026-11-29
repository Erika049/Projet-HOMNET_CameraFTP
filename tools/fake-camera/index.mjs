#!/usr/bin/env node
/**
 * Fausse caméra Camera FTP
 * ------------------------
 * Génère une image JPEG horodatée à intervalle régulier et la dépose sur SFTPGo,
 * comme le ferait une caméra Hikvision / Dahua / Uniview configurée en FTP ou SFTP.
 * L'heure est imprimée sur l'image : un timelapse généré à partir de ces images
 * montre donc une horloge qui défile, ce qui facilite la vérification.
 *
 * Exemples :
 *   node tools/fake-camera/index.mjs --user cam-demo-01 --password Demo123!
 *   node tools/fake-camera/index.mjs --protocol ftp --port 2121 --user cam-demo-02 --password Demo123! --interval 1
 *   node tools/fake-camera/index.mjs --dry-run --count 5          # écrit dans tools/fake-camera/out/ sans serveur
 *   node tools/fake-camera/index.mjs --invalid                   # envoie aussi des fichiers non conformes (test de rejet)
 *
 * Options :
 *   --protocol sftp|ftp   (défaut sftp)
 *   --host                (défaut localhost)
 *   --port                (défaut 2022 en SFTP, 2121 en FTP)
 *   --user / --password   compte de transfert de la caméra (créé dans SFTPGo)
 *   --interval            secondes entre deux images (défaut 3, comme l'offre Standard)
 *   --count               nombre d'images puis arrêt (défaut : infini, Ctrl+C pour arrêter)
 *   --width / --height    résolution (défaut 640x480 ; 1280x720 pour simuler Premium)
 *   --label               texte affiché sur l'image (défaut : nom du compte)
 *   --invalid             une fois sur 5, envoie un faux fichier (.txt renommé .jpg) pour tester le rejet
 *   --dry-run             n'envoie rien, écrit les images dans tools/fake-camera/out/
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { parseArgs } from "node:util";
import sharp from "sharp";

const { values: opt } = parseArgs({
  options: {
    protocol: { type: "string", default: "sftp" },
    host: { type: "string", default: "localhost" },
    port: { type: "string" },
    user: { type: "string" },
    password: { type: "string" },
    interval: { type: "string", default: "3" },
    count: { type: "string" },
    width: { type: "string", default: "640" },
    height: { type: "string", default: "480" },
    label: { type: "string" },
    invalid: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (opt.help) {
  console.log("Voir l'en-tête de tools/fake-camera/index.mjs pour les options.");
  process.exit(0);
}

const protocol = opt.protocol.toLowerCase();
if (!["sftp", "ftp"].includes(protocol)) fail("--protocol doit valoir sftp ou ftp");
const dryRun = opt["dry-run"];
if (!dryRun && (!opt.user || !opt.password)) fail("--user et --password sont obligatoires (ou utilisez --dry-run)");

const port = Number(opt.port ?? (protocol === "sftp" ? 2022 : 2121));
const intervalMs = Math.max(0.2, Number(opt.interval)) * 1000;
const maxCount = opt.count ? Number(opt.count) : Infinity;
const width = Number(opt.width);
const height = Number(opt.height);
const label = opt.label ?? opt.user ?? "fake-camera";
const outDir = join(dirname(fileURLToPath(import.meta.url)), "out");

function fail(msg) {
  console.error(`Erreur : ${msg}`);
  process.exit(1);
}

const pad = (n) => String(n).padStart(2, "0");
function stamp(d) {
  // Millisecondes incluses : deux images dans la même seconde ne s'écrasent pas
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}_${String(d.getMilliseconds()).padStart(3, "0")}`;
}
const escapeXml = (s) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);

async function makeImage(now, i) {
  // Fond qui change doucement de teinte pour que le timelapse soit visible
  const hue = (i * 7) % 360;
  const fs1 = Math.round(height / 9);
  const fs2 = Math.round(height / 18);
  const svg = `
<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="hsl(${hue},45%,35%)"/>
  <circle cx="${(i * 23) % width}" cy="${height * 0.7}" r="${height / 12}" fill="rgba(255,255,255,0.35)"/>
  <text x="50%" y="42%" text-anchor="middle" font-family="sans-serif" font-size="${fs1}" fill="#fff" font-weight="bold">
    ${now.toLocaleTimeString("fr-FR")}
  </text>
  <text x="50%" y="54%" text-anchor="middle" font-family="sans-serif" font-size="${fs2}" fill="#fff">
    ${now.toLocaleDateString("fr-FR")} · ${escapeXml(label)} · #${i}
  </text>
</svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toBuffer();
}

// ----- Clients de transfert -----
async function connect() {
  if (dryRun) {
    await mkdir(outDir, { recursive: true });
    return {
      put: async (buf, name) => writeFile(join(outDir, name), buf),
      end: async () => {},
      where: outDir,
    };
  }
  if (protocol === "sftp") {
    const { default: SftpClient } = await import("ssh2-sftp-client");
    const c = new SftpClient();
    await c.connect({ host: opt.host, port, username: opt.user, password: opt.password, readyTimeout: 10000 });
    return { put: (buf, name) => c.put(buf, `/${name}`), end: () => c.end(), where: `sftp://${opt.host}:${port}` };
  }
  const { Client } = await import("basic-ftp");
  const c = new Client(10000);
  await c.access({ host: opt.host, port, user: opt.user, password: opt.password, secure: false });
  return { put: (buf, name) => c.uploadFrom(Readable.from(buf), name), end: async () => c.close(), where: `ftp://${opt.host}:${port}` };
}

// ----- Boucle principale -----
let client;
let stopping = false;
process.on("SIGINT", async () => {
  stopping = true;
  console.log("\nArrêt demandé, fermeture de la connexion…");
  await client?.end().catch(() => {});
  process.exit(0);
});

try {
  client = await connect();
} catch (e) {
  fail(`connexion impossible (${e.message}). SFTPGo est-il démarré et le compte caméra créé ?`);
}
console.log(`Fausse caméra « ${label} » → ${client.where} · ${width}x${height} · 1 image / ${intervalMs / 1000} s${dryRun ? " (dry-run)" : ""}`);

for (let i = 1; i <= maxCount && !stopping; i++) {
  const now = new Date();
  try {
    if (opt.invalid && i % 5 === 0) {
      const name = `${stamp(now)}_INVALIDE.jpg`;
      await client.put(Buffer.from("ceci n'est pas une image"), name);
      console.log(`[${i}] envoyé ${name} (fichier volontairement invalide)`);
    } else {
      const img = await makeImage(now, i);
      const name = `${stamp(now)}.jpg`;
      await client.put(img, name);
      console.log(`[${i}] envoyé ${name} (${Math.round(img.length / 1024)} Ko)`);
    }
  } catch (e) {
    // Simule le comportement d'une caméra : on journalise et on réessaie au tour suivant
    console.error(`[${i}] échec d'envoi : ${e.message} — nouvelle tentative au prochain intervalle`);
  }
  if (i < maxCount) await new Promise((r) => setTimeout(r, intervalMs));
}
await client.end();
console.log("Terminé.");
