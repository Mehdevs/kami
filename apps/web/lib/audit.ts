import { dashboardAudit } from "@kami/core/db";
import { db } from "./db";

export function audit(userId: string, guildId: string | null, action: string, details: Record<string, unknown> | null, ip: string | null): void {
  db().insert(dashboardAudit).values({ userId, guildId, action, details, ip }).run();
}
