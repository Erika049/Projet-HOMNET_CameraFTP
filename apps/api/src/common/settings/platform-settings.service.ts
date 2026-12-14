import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";

/**
 * Paramètres globaux stockés en base (table `settings`, modifiables depuis la console
 * `/admin/parametres`). Lecture avec cache court pour éviter une requête SQL à chaque OTP,
 * session ou lien de téléchargement. Le cache est invalidé à chaque mise à jour admin.
 */
@Injectable()
export class PlatformSettingsService {
  private readonly cache = new Map<string, { value: unknown; expiresAt: number }>();
  private static readonly TTL_MS = 30_000;

  constructor(private readonly prisma: PrismaService) {}

  async get<T>(key: string, fallback: T): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && hit.expiresAt > Date.now()) return hit.value as T;
    const row = await this.prisma.setting.findUnique({ where: { key } });
    const value = (row ? row.value : fallback) as T;
    this.cache.set(key, { value, expiresAt: Date.now() + PlatformSettingsService.TTL_MS });
    return value;
  }

  async getNumber(key: string, fallback: number): Promise<number> {
    const value = await this.get<unknown>(key, fallback);
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  async getBoolean(key: string, fallback: boolean): Promise<boolean> {
    const value = await this.get<unknown>(key, fallback);
    return typeof value === "boolean" ? value : fallback;
  }

  async getString(key: string, fallback: string): Promise<string> {
    const value = await this.get<unknown>(key, fallback);
    return typeof value === "string" && value.length > 0 ? value : fallback;
  }

  /** Rafraîchit le cache après une mise à jour admin : effet immédiat. */
  setCached(key: string, value: unknown): void {
    this.cache.set(key, { value, expiresAt: Date.now() + PlatformSettingsService.TTL_MS });
  }
}
