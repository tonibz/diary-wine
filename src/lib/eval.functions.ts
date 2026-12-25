import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { EVAL_CONDITIONS } from "./eval-utils";
import { evalJudgementHandler, evalOverviewHandler, evalRecognitionHandler, type EvalResult } from "./eval.server";

// Owner only: each handler refuses anyone else before any database read or model call.

export const runEvalRecognition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ recognitionId: z.uuid(), condition: z.enum(EVAL_CONDITIONS) }).parse(input))
  .handler(async ({ data, context }): Promise<EvalResult> => evalRecognitionHandler(data, context));

export const runEvalJudgement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ recognitionId: z.uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<EvalResult> => evalJudgementHandler(data, context));

export const getEvalOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => evalOverviewHandler(context));
