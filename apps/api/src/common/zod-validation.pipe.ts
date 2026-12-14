import { HttpStatus, type PipeTransform } from "@nestjs/common";
import type { ZodType } from "zod";
import { AppException } from "./errors";

/** Valide une entrée avec un schéma de `@camera-ftp/shared` (schéma unique front/back). */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value ?? {});
    if (!result.success) {
      const fields = result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      }));
      throw new AppException(
        "VALIDATION_ERROR",
        fields[0]?.message ?? "Requête invalide.",
        HttpStatus.BAD_REQUEST,
        { fields },
      );
    }
    return result.data;
  }
}
