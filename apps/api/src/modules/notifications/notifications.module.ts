import { Global, Module } from "@nestjs/common";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { NotificationsController } from "./notifications.controller";
import { NotificationsService } from "./notifications.service";
import { EmailProvider } from "./providers/email.provider";
import {
  type MessagingProvider,
  MockMessagingProvider,
  SMS_PROVIDER,
  TechsoftSmsProvider,
  WHATSAPP_PROVIDER,
} from "./providers/messaging.provider";

function techsoftSms(c: AppConfig): MessagingProvider {
  if (!c.SMS_API_TOKEN || !c.SMS_SENDER) {
    throw new Error(
      "Invalid API configuration: techsoft-sms requires SMS_API_TOKEN and SMS_SENDER",
    );
  }
  return new TechsoftSmsProvider({
    // `||` et non `??` : une ligne `SMS_API_URL=` vide doit aussi prendre l'adresse par défaut.
    baseUrl: c.SMS_API_URL || "https://app.techsoft-sms.com/api/v3/",
    token: c.SMS_API_TOKEN,
    sender: c.SMS_SENDER,
  });
}

function techsoftWhatsApp(c: AppConfig): MessagingProvider {
  const token = c.WHATSAPP_API_TOKEN ?? c.SMS_API_TOKEN;
  if (!token || !c.WHATSAPP_SENDER) {
    throw new Error(
      "Invalid API configuration: techsoft-whatsapp requires WHATSAPP_SENDER (scanned WhatsApp number) and a Techsoft token",
    );
  }
  return new TechsoftSmsProvider({
    baseUrl: c.WHATSAPP_API_URL ?? c.SMS_API_URL ?? "https://app.techsoft-sms.com/api/v3/",
    token,
    sender: c.WHATSAPP_SENDER,
    channel: "whatsapp",
  });
}

/**
 * Module global : tout module peut injecter {@link NotificationsService} et déclencher un
 * événement du §14 avec `notify({ event, clientId, payload })`.
 */
@Global()
@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    EmailProvider,
    {
      provide: WHATSAPP_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig): MessagingProvider =>
        c.WHATSAPP_PROVIDER === "mock"
          ? new MockMessagingProvider("WhatsApp", c.MOCK_WHATSAPP_FAIL)
          : techsoftWhatsApp(c),
    },
    {
      provide: SMS_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (c: AppConfig): MessagingProvider =>
        c.SMS_PROVIDER === "mock" ? new MockMessagingProvider("SMS") : techsoftSms(c),
    },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
