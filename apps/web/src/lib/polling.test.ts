import type { Query } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { POLL_ACTIVE_MS, POLL_IDLE_MS, pollWhile } from "./polling";

const queryWith = <T>(data: T | undefined) =>
  ({ state: { data } }) as unknown as Query<T, Error, T, readonly unknown[]>;

describe("pollWhile", () => {
  const interval = pollWhile((items: string[]) => items.includes("PROCESSING"));

  it("rafraîchit vite tant qu'un traitement est en cours", () => {
    expect(interval(queryWith(["COMPLETED", "PROCESSING"]))).toBe(POLL_ACTIVE_MS);
  });

  it("revient au rythme lent une fois le traitement terminé ou sans données", () => {
    expect(interval(queryWith(["COMPLETED"]))).toBe(POLL_IDLE_MS);
    expect(interval(queryWith<string[]>(undefined))).toBe(POLL_IDLE_MS);
  });

  it("peut couper le rafraîchissement au repos", () => {
    const onlyActive = pollWhile((n: number) => n > 0, 1_000, false);
    expect(onlyActive(queryWith(0))).toBe(false);
    expect(onlyActive(queryWith(2))).toBe(1_000);
  });
});
