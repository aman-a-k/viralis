import { NextResponse } from 'next/server';
import { requireWorkspace } from '@/lib/workspace';
import { errorResponse, HttpError } from '@/lib/http';
import { WorkflowScheduler } from '@/services/scheduler';
import { withAiDeadline, AiDeadlineError } from '@/lib/llm';

// Writes a script idea from today's trends (several sequential AI calls).
export const maxDuration = 60;

export async function POST() {
  try {
    const ctx = await requireWorkspace({ verified: true });
    // All the AI calls share one budget inside the 60s limit.
    const result = await withAiDeadline(Date.now() + 50_000, () => WorkflowScheduler.runDailyJob(ctx.workspaceId));
    return NextResponse.json({ success: result.success, message: result.message }, { status: result.success ? 200 : 502 });
  } catch (error) {
    if (error instanceof AiDeadlineError) return errorResponse(new HttpError(503, `${error.message} Try again in a minute.`));
    return errorResponse(error, 'Could not write a script idea.', 'api/trigger');
  }
}
