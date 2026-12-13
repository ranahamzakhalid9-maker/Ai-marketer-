import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { adminDb } from "@/lib/firebase/admin";
import { assertBudget, recordCost } from "@/lib/usage";

/**
 * Single entry point for every AI agent. Guarantees, for all agents:
 *  - the workspace spending limit is checked BEFORE the call
 *  - output is forced through a tool and validated with zod (one automatic repair retry)
 *  - every run is logged (agentRuns) with input size, usage, estimated cost, status and error
 *  - nothing is returned unless it validated: no hard-coded fallbacks
 */

export class AiConfigError extends Error {}

export const MODEL = () => process.env.AI_MODEL?.trim() || "claude-sonnet-5-5";
const WEB_SEARCH_TOOL = () => process.env.AI_WEB_SEARCH_TOOL?.trim() || "web_search_20250305";
const PRICE_IN = () => Number(process.env.AI_PRICE_INPUT_PER_MTOK ?? 3);
const PRICE_OUT = () => Number(process.env.AI_PRICE_OUTPUT_PER_MTOK ?? 15);
const PRICE_SEARCH = () => Number(process.env.AI_PRICE_PER_WEB_SEARCH ?? 0.01);

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new AiConfigError("ANTHROPIC_API_KEY is not set on the server");
  return (client ??= new Anthropic({ apiKey: key, maxRetries: 3 }));
}

export interface AgentRunOptions<T> {
  workspaceId: string;
  agent: string;
  system: string;
  input: string;
  schema: z.ZodType<T>;
  /** Prior chat turns (onboarding). The final user message is `input`. */
  history?: { role: "user" | "assistant"; content: string }[];
  maxTokens?: number;
  webSearch?: { maxUses: number };
  /** Idempotency / traceability: attach the run to a job or reel. */
  ref?: Record<string, string>;
}

export interface AgentResult<T> {
  output: T;
  runId: string;
  costUsd: number;
  searches: number;
}

export async function runAgent<T>(opts: AgentRunOptions<T>): Promise<AgentResult<T>> {
  const { workspaceId: wid, agent, schema } = opts;
  await assertBudget(wid);

  const runRef = adminDb().collection(`workspaces/${wid}/agentRuns`).doc();
  const startedAt = Date.now();
  await runRef.set({ agent, status: "running", startedAt, model: MODEL(), inputChars: opts.input.length, ref: opts.ref ?? {} });

  const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
  delete jsonSchema.$schema;
  const submitTool = {
    name: "submit",
    description: "Submit the final structured result. Call exactly once when the work is complete.",
    input_schema: jsonSchema as Anthropic.Tool.InputSchema,
  };
  const tools: Anthropic.ToolUnion[] = [submitTool];
  if (opts.webSearch) {
    tools.unshift({ type: WEB_SEARCH_TOOL(), name: "web_search", max_uses: opts.webSearch.maxUses } as unknown as Anthropic.ToolUnion);
  }

  const messages: Anthropic.MessageParam[] = [...(opts.history ?? []).map((m) => ({ role: m.role, content: m.content })), { role: "user", content: opts.input }];

  let inTok = 0;
  let outTok = 0;
  let searches = 0;
  let repaired = false;

  try {
    for (let turn = 0; turn < 8; turn++) {
      const res = await anthropic().messages.create({
        model: MODEL(),
        max_tokens: opts.maxTokens ?? 8000,
        system: opts.system,
        tools,
        // With web search the model must be free to search first; otherwise force the structured output.
        tool_choice: opts.webSearch ? { type: "auto" } : { type: "tool", name: "submit" },
        messages,
      });
      inTok += res.usage.input_tokens;
      outTok += res.usage.output_tokens;
      searches += (res.usage as { server_tool_use?: { web_search_requests?: number } }).server_tool_use?.web_search_requests ?? 0;

      const submit = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === "submit");
      if (submit) {
        const parsed = schema.safeParse(submit.input);
        if (parsed.success) {
          const costUsd = (inTok / 1e6) * PRICE_IN() + (outTok / 1e6) * PRICE_OUT() + searches * PRICE_SEARCH();
          await recordCost(wid, `ai:${agent}`, costUsd, { runId: runRef.id, inTok, outTok, searches });
          await runRef.set({ status: "succeeded", finishedAt: Date.now(), inTok, outTok, searches, costUsd, output: JSON.parse(JSON.stringify(parsed.data)) }, { merge: true });
          return { output: parsed.data, runId: runRef.id, costUsd, searches };
        }
        if (repaired) throw new Error(`Agent "${agent}" returned invalid output twice: ${z.prettifyError(parsed.error)}`);
        repaired = true;
        messages.push({ role: "assistant", content: res.content });
        messages.push({
          role: "user",
          content: [{ type: "tool_result", tool_use_id: submit.id, is_error: true, content: `Output failed validation. Fix and call submit again.\n${z.prettifyError(parsed.error)}` }],
        });
        continue;
      }

      // Not finished: server-side search paused, or the model replied in text. Keep going.
      messages.push({ role: "assistant", content: res.content });
      if (res.stop_reason !== "pause_turn") {
        messages.push({ role: "user", content: "Now call the submit tool with the final structured result." });
      }
    }
    throw new Error(`Agent "${agent}" did not produce a result`);
  } catch (err) {
    const costUsd = (inTok / 1e6) * PRICE_IN() + (outTok / 1e6) * PRICE_OUT() + searches * PRICE_SEARCH();
    await recordCost(wid, `ai:${agent}`, costUsd, { runId: runRef.id, failed: true }).catch(() => undefined);
    await runRef.set({ status: "failed", finishedAt: Date.now(), error: err instanceof Error ? err.message : String(err), inTok, outTok, costUsd }, { merge: true });
    throw err;
  }
}
