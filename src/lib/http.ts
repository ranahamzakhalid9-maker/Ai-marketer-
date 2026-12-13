import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { EnvError } from "@/lib/env";
import { AutomationPaused, BudgetExceeded } from "@/lib/usage";
import { AiConfigError } from "@/lib/ai/run-agent";
import { IgApiError } from "@/lib/instagram/api";

/** Maps known failure types to exact, user-visible messages. Unknown errors are logged, never leaked. */
export function apiError(err: unknown): NextResponse {
  if (err instanceof Response) return err as unknown as NextResponse;
  if (err instanceof z.ZodError) return NextResponse.json({ error: `Invalid request: ${z.prettifyError(err)}` }, { status: 400 });
  if (err instanceof EnvError) return NextResponse.json({ error: err.message, missing: err.missing }, { status: 503 });
  if (err instanceof AiConfigError) return NextResponse.json({ error: err.message }, { status: 503 });
  if (err instanceof BudgetExceeded) return NextResponse.json({ error: err.message }, { status: 402 });
  if (err instanceof AutomationPaused) return NextResponse.json({ error: err.message }, { status: 409 });
  if (err instanceof IgApiError) return NextResponse.json({ error: err.display }, { status: 502 });
  console.error("[api]", err);
  return NextResponse.json({ error: "Unexpected server error. Check the server logs." }, { status: 500 });
}
