import { formatDay, noticeThreshold } from "./subscription-lifecycle.service";

const DAY = 86_400_000;
const NOW = new Date("2026-12-17T10:00:00.000Z");

describe("noticeThreshold (rappels d'échéance, ABO-02)", () => {
  it("aucun rappel au-delà de 30 jours ni après l'échéance", () => {
    expect(noticeThreshold(new Date(NOW.getTime() + 31 * DAY), NOW)).toBeNull();
    expect(noticeThreshold(new Date(NOW.getTime() - 1), NOW)).toBeNull();
    expect(noticeThreshold(NOW, NOW)).toBeNull();
  });

  it("seuil 30 jours entre J-30 et J-8, seuil 7 jours ensuite (jamais les deux)", () => {
    expect(noticeThreshold(new Date(NOW.getTime() + 30 * DAY), NOW)).toBe(30);
    expect(noticeThreshold(new Date(NOW.getTime() + 8 * DAY), NOW)).toBe(30);
    expect(noticeThreshold(new Date(NOW.getTime() + 7 * DAY), NOW)).toBe(7);
    expect(noticeThreshold(new Date(NOW.getTime() + 3600_000), NOW)).toBe(7);
  });
});

describe("formatDay", () => {
  it("date du jour à Douala (UTC+1)", () => {
    expect(formatDay(new Date("2026-12-31T23:30:00.000Z"))).toBe("1 janvier 2027");
  });
});
