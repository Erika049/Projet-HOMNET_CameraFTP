import { Controller, Get } from "@nestjs/common";
import { Public } from "./modules/identity/auth.decorators";

@Public()
@Controller("health")
export class HealthController {
  @Get()
  check(): { status: string } {
    return { status: "ok" };
  }
}
