import { Logger } from "@nestjs/common";

export interface MessageResult {
  messageId: string | null;
}

/**
 * Fournisseur de messages courts (WhatsApp ou SMS). Une interface commune permet de changer
 * de fournisseur sans toucher aux règles métier (dossier de choix technologiques §2).
 */
export interface MessagingProvider {
  readonly name: string;
  send(to: string, text: string): Promise<MessageResult>;
}

export const WHATSAPP_PROVIDER = Symbol("WHATSAPP_PROVIDER");
export const SMS_PROVIDER = Symbol("SMS_PROVIDER");

export class MessagingError extends Error {
  constructor(
    readonly provider: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Fournisseur simulé du développement : le message est écrit dans la console de l'API au lieu
 * d'être envoyé (guide Git §3.4). `fail` permet de tester le secours SMS.
 */
export class MockMessagingProvider implements MessagingProvider {
  private readonly logger: Logger;
  readonly sent: { to: string; text: string }[] = [];

  constructor(
    readonly name: string,
    private readonly fail = false,
  ) {
    this.logger = new Logger(`Mock${name}`);
  }

  async send(to: string, text: string): Promise<MessageResult> {
    if (this.fail) {
      throw new MessagingError(this.name, `${this.name} mock configured to fail`);
    }
    this.sent.push({ to, text });
    this.logger.log(`[DEV] ${this.name} -> ${to} : ${text}`);
    return { messageId: `mock-${Date.now()}` };
  }
}

export interface HttpProviderOptions {
  name: string;
  url: string;
  token: string;
  sender: string;
  timeoutMs?: number;
}

/**
 * Adaptateur HTTP générique pour Techsoft Bulk SMS & WhatsApp.
 *
 * Le contrat exact de l'API Techsoft (URL, nom des champs, format de réponse) n'est pas publié :
 * il est à compléter avec la documentation fournie par Techsoft lors de l'ouverture du compte.
 * Seule la méthode {@link buildBody} et la lecture de l'identifiant de message devraient changer.
 */
export class HttpMessagingProvider implements MessagingProvider {
  readonly name: string;

  constructor(private readonly options: HttpProviderOptions) {
    this.name = options.name;
  }

  protected buildBody(to: string, text: string): Record<string, unknown> {
    return { to: to.replace(/^\+/, ""), from: this.options.sender, message: text };
  }

  async send(to: string, text: string): Promise<MessageResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 10_000);
    try {
      const response = await fetch(this.options.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.options.token}`,
        },
        body: JSON.stringify(this.buildBody(to, text)),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new MessagingError(this.name, `${this.name} responded ${response.status}`);
      }
      const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const id = payload.messageId ?? payload.message_id ?? payload.id ?? null;
      return { messageId: id === null ? null : String(id) };
    } catch (error) {
      if (error instanceof MessagingError) throw error;
      throw new MessagingError(
        this.name,
        `${this.name} request failed: ${(error as Error).message}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
