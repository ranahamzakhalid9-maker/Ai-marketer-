import "server-only";
import { adminDb } from "@/lib/firebase/admin";
import type { AuditLog } from "@/lib/types";

/** Append-only audit trail. Clients may read their own logs but can never write. */
export async function audit(
  workspaceId: string,
  action: string,
  actor: AuditLog["actor"],
  meta: AuditLog["meta"] = {},
): Promise<void> {
  try {
    const entry: AuditLog = { action, actor, meta, at: Date.now() };
    await adminDb().collection(`workspaces/${workspaceId}/auditLogs`).add(entry);
  } catch (err) {
    // Auditing must never take the main operation down, but the failure must be visible in server logs.
    console.error("[audit] failed to write audit log", action, err);
  }
}
