import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { TimelapseEncoder } from "../queues/timelapse/timelapse.processor";

const execFileAsync = promisify(execFile);
const MAX_OUTPUT_BUFFER = 10 * 1_024 * 1_024;

export class FfmpegRunner implements TimelapseEncoder {
  constructor(private readonly executable = process.env.FFMPEG_PATH ?? "ffmpeg") {}

  async encode(args: readonly string[]): Promise<void> {
    await execFileAsync(this.executable, [...args], {
      windowsHide: true,
      maxBuffer: MAX_OUTPUT_BUFFER,
    });
  }
}
