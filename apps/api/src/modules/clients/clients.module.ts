import { Module } from "@nestjs/common";
import { ClientLifecycleHooks } from "./client-lifecycle.hooks";
import { AccountController, ClientsAdminController } from "./clients.controller";
import { ClientsService } from "./clients.service";
import { TerminationScheduler } from "./termination.scheduler";

@Module({
  controllers: [ClientsAdminController, AccountController],
  providers: [ClientsService, ClientLifecycleHooks, TerminationScheduler],
  exports: [ClientsService, ClientLifecycleHooks],
})
export class ClientsModule {}
