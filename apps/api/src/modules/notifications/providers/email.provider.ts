import { Inject, Injectable, Logger } from "@nestjs/common";
import nodemailer, { type Transporter } from "nodemailer";
import { APP_CONFIG, type AppConfig } from "../../../config/app-config";
import type { MessageResult } from "./messaging.provider";

/** Envoi d'e-mails par SMTP. En développement, Mailpit capture tout (http://localhost:8025). */
@Injectable()
export class EmailProvider {
  readonly name = "smtp";
  private readonly logger = new Logger(EmailProvider.name);
  private readonly transporter: Transporter | null;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.transporter = config.EMAIL_DISABLED
      ? null
      : nodemailer.createTransport({
          host: config.SMTP_HOST,
          port: config.SMTP_PORT,
          secure: config.SMTP_SECURE,
          auth: config.SMTP_USER
            ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD }
            : undefined,
        });
  }

  async send(to: string, subject: string, text: string): Promise<MessageResult> {
    if (!this.transporter) {
      this.logger.debug(`E-mail disabled, not sent to ${to}: ${subject}`);
      return { messageId: null };
    }
    const info = await this.transporter.sendMail({
      from: this.config.SMTP_FROM,
      to,
      subject,
      text,
    });
    return { messageId: typeof info.messageId === "string" ? info.messageId : null };
  }
}
