import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatElapsed,
  formatFrequencyLabel,
  formatPercentDelta,
} from "./format";

describe("format", () => {
  it("formate les octets avec des unités lisibles", () => {
    expect(formatBytes(0)).toBe("0 o");
    expect(formatBytes(186 * 1024 ** 3)).toBe("186 Go");
    expect(formatBytes(512 * 1024 ** 2)).toBe("512 Mo");
  });

  it("formate une fréquence de capture", () => {
    expect(formatFrequencyLabel(1)).toBe("1 image / s");
    expect(formatFrequencyLabel(3)).toBe("1 image / 3 s");
    expect(formatFrequencyLabel(10)).toBe("1 image / 10 s");
  });

  it("calcule le temps écoulé", () => {
    expect(
      formatElapsed("2026-01-01T10:00:00.000Z", new Date("2026-01-01T12:14:00.000Z")),
    ).toBe("2 h 14");
    expect(
      formatElapsed("2026-01-01T10:00:00.000Z", new Date("2026-01-01T10:00:30.000Z")),
    ).toBe("30 s");
  });

  it("calcule l'écart en pourcentage", () => {
    expect(formatPercentDelta(100, 80)).toBe("+25 %");
    expect(formatPercentDelta(80, 100)).toBe("-20 %");
    expect(formatPercentDelta(10, 0)).toBeNull();
  });
});
