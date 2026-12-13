import { inngest } from "./client";
import { agentFunctions } from "./agents";
import { produceFunctions } from "./produce";
import { publishFunctions } from "./publish";
import { analyticsFunctions } from "./analytics";
import { listExpiringConnections, refreshConnection } from "@/lib/instagram/store";

/** Daily: refresh every Instagram token that expires within 14 days. One event per workspace for isolation + retries. */
export const scheduleTokenRefresh = inngest.createFunction(
  { id: "instagram-schedule-token-refresh", triggers: [{ cron: "0 3 * * *" }] },
  async ({ step }) => {
    const workspaceIds = await step.run("list-expiring", () => listExpiringConnections(14));
    if (workspaceIds.length) {
      await step.sendEvent(
        "fan-out",
        workspaceIds.map((workspaceId) => ({
          name: "instagram/token.refresh.requested" as const,
          data: { workspaceId },
          // Same workspace, same day => at most one refresh per day (idempotency).
          id: `refresh-${workspaceId}-${new Date().toISOString().slice(0, 10)}`,
        })),
      );
    }
    return { queued: workspaceIds.length };
  },
);

export const refreshToken = inngest.createFunction(
  {
    id: "instagram-refresh-token",
    retries: 4,
    concurrency: { limit: 5 },
    triggers: [{ event: "instagram/token.refresh.requested" }],
  },
  async ({ event, step }) => {
    const { workspaceId } = event.data as { workspaceId: string };
    return step.run("refresh", () => refreshConnection(workspaceId));
  },
);

export const functions = [scheduleTokenRefresh, refreshToken, ...agentFunctions, ...produceFunctions, ...publishFunctions, ...analyticsFunctions];
