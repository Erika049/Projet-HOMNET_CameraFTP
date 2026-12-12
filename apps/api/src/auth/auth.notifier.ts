import { Injectable, Logger } from "@nestjs/common";
import type { AuthChannel } from "@camera-ftp/shared";

@Injectable()
export class AuthNotifier {
  private readonly logger = new Logger(AuthNotifier.name);

  async sendOtp(channel: AuthChannel, destination: string, _code: string): Promise<void> {
    this.logger.log(`Code de vérification envoyé par ${channel} à ${destination}.`);
  }

  async sendPasswordReset(destination: string, _token: string): Promise<void> {
    this.logger.log(`Lien de réinitialisation envoyé à ${destination}.`);
  }
}
