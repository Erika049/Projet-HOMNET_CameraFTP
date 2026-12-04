import { Injectable } from "@nestjs/common";
import { passwordSchema } from "@camera-ftp/shared";
import argon2 from "argon2";
import { randomInt } from "node:crypto";
import { unprocessable } from "../../common/errors";

const ALPHABET_LOWER = "abcdefghijkmnpqrstuvwxyz";
const ALPHABET_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";

/** Hachage Argon2id et règles de mot de passe (docs/security.md §4). */
@Injectable()
export class PasswordService {
  /** Hash de référence pour égaliser le temps de réponse quand l'identifiant n'existe pas. */
  private dummyHash: Promise<string> | null = null;

  hash(password: string): Promise<string> {
    return argon2.hash(password, { type: argon2.argon2id });
  }

  async verify(hash: string | null, password: string): Promise<boolean> {
    if (!hash) {
      this.dummyHash ??= this.hash("dummy-password-for-timing!A1");
      await argon2.verify(await this.dummyHash, password).catch(() => false);
      return false;
    }
    return argon2.verify(hash, password).catch(() => false);
  }

  assertPolicy(password: string): void {
    const result = passwordSchema.safeParse(password);
    if (!result.success) {
      throw unprocessable(
        "WEAK_PASSWORD",
        result.error.issues[0]?.message ?? "Mot de passe trop faible.",
      );
    }
  }

  /** Mot de passe temporaire lisible, conforme à la politique (ex. Tmp-7q4K-x92M-Lr). */
  generateTemporary(): string {
    const pick = (alphabet: string) => alphabet[randomInt(alphabet.length)] as string;
    const block = () => pick(DIGITS) + pick(ALPHABET_LOWER) + pick(DIGITS) + pick(ALPHABET_UPPER);
    return `Tmp-${block()}-${pick(ALPHABET_LOWER)}${pick(DIGITS)}${pick(DIGITS)}${pick(ALPHABET_UPPER)}-${pick(ALPHABET_UPPER)}${pick(ALPHABET_LOWER)}`;
  }
}
