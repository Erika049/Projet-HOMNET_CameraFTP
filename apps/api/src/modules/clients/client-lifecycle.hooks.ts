import { Injectable, Logger } from "@nestjs/common";

/**
 * Points d'extension du cycle de vie d'un client, pour les modules des autres développeurs.
 *
 * Exemple dans le module `cameras` (Dév. 1) :
 *
 *   constructor(hooks: ClientLifecycleHooks) {
 *     hooks.register({
 *       name: "cameras",
 *       onClientDisabled: (clientId) => this.transferAccounts.blockAllForClient(clientId),
 *       onClientReactivated: (clientId) => this.transferAccounts.unblockAllForClient(clientId),
 *       onClientTerminated: (clientId) => this.transferAccounts.blockAllForClient(clientId),
 *     });
 *   }
 *
 * Un écouteur qui échoue est journalisé et signalé à l'appelant (l'action reste enregistrée).
 */
export interface ClientLifecycleListener {
  name: string;
  /** Désactivation : les caméras ne doivent plus pouvoir déposer d'images (§5.4, REC-022). */
  onClientDisabled?(clientId: string): Promise<void>;
  /** Réactivation : les transferts sont rétablis, l'historique est intact (REC-023). */
  onClientReactivated?(clientId: string): Promise<void>;
  /** Fin de l'accès après résiliation : transferts bloqués, début de la fenêtre d'export. */
  onClientTerminated?(clientId: string, exportEndsAt: Date): Promise<void>;
}

@Injectable()
export class ClientLifecycleHooks {
  private readonly logger = new Logger(ClientLifecycleHooks.name);
  private readonly listeners: ClientLifecycleListener[] = [];

  register(listener: ClientLifecycleListener): void {
    this.listeners.push(listener);
  }

  /** Renvoie les noms des écouteurs en échec. */
  async emit(
    event: "disabled" | "reactivated" | "terminated",
    clientId: string,
    exportEndsAt?: Date,
  ): Promise<string[]> {
    const failures: string[] = [];
    for (const listener of this.listeners) {
      try {
        if (event === "disabled") await listener.onClientDisabled?.(clientId);
        if (event === "reactivated") await listener.onClientReactivated?.(clientId);
        if (event === "terminated")
          await listener.onClientTerminated?.(clientId, exportEndsAt ?? new Date());
      } catch (error) {
        failures.push(listener.name);
        this.logger.error(
          JSON.stringify({
            msg: "Client lifecycle listener failed",
            listener: listener.name,
            event,
            clientId,
            error: (error as Error).message,
          }),
        );
      }
    }
    return failures;
  }
}
