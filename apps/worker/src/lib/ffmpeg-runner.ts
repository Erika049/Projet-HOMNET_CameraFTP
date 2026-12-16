import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  type TimelapseEncoder,
  TimelapseEngineUnavailableError,
} from "../queues/timelapse/timelapse.processor";

const execFileAsync = promisify(execFile);
const MAX_OUTPUT_BUFFER = 10 * 1_024 * 1_024;

export class FfmpegRunner implements TimelapseEncoder {
  constructor(private readonly executable = process.env.FFMPEG_PATH ?? "ffmpeg") {}

  async encode(args: readonly string[]): Promise<void> {
    try {
      await execFileAsync(this.executable, [...args], {
        windowsHide: true,
        maxBuffer: MAX_OUTPUT_BUFFER,
      });
    } catch (error) {
      throw this.unavailable(error) ?? withStderr(error);
    }
  }

  /** Vérifie au démarrage que FFmpeg est exécutable ; renvoie sa version. */
  async version(): Promise<string> {
    try {
      const { stdout } = await execFileAsync(this.executable, ["-hide_banner", "-version"], {
        windowsHide: true,
      });
      return stdout.split(/\r?\n/)[0] ?? "";
    } catch (error) {
      throw this.unavailable(error) ?? error;
    }
  }

  private unavailable(error: unknown): TimelapseEngineUnavailableError | null {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ENOENT" && code !== "EACCES") return null;
    return new TimelapseEngineUnavailableError(
      `FFmpeg introuvable (« ${this.executable} ») : installez-le ou renseignez FFMPEG_PATH.`,
    );
  }
}

/** Message d'erreur FFmpeg (stderr) pour le diagnostic dans les journaux du worker. */
function withStderr(error: unknown): Error {
  const stderr = String((error as { stderr?: unknown }).stderr ?? "").trim();
  return stderr ? new Error(`FFmpeg : ${stderr.slice(-1_000)}`) : (error as Error);
}
