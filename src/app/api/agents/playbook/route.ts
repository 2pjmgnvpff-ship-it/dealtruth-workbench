import { NextResponse } from 'next/server';
import { runPlaybookAgent } from '@/lib/agents/playbook-agent';
import { createAgentSseResponse, wantsEventStream } from '@/lib/agents/sse';
import {
  buildWorkspaceSetCookieHeader,
  resolveWorkspaceIdFromRequest,
} from '@/lib/db/workspace-repo';
import { LlmGatewayError, resolveLlmConfigFromRequest } from '@/lib/llm/providers';
import { Agent2PlaybookRequestSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function mapPlaybookErrorPayload(err: unknown): { payload: Record<string, unknown>; status: number } {
  if (err instanceof LlmGatewayError) {
    return { payload: err.toSafeJson(), status: err.httpStatus };
  }
  const message = err instanceof Error ? err.message : '推进方案编排执行失败';
  return {
    payload: {
      ok: false,
      error_code: 'PLAYBOOK_AGENT_FAILED',
      error: message,
      troubleshooting_hint:
        '请点击重试，或在「引擎诊断 → 真模型配置」检查 Antigravity CLI / OpenAI-Compatible 连接状态。',
    },
    status: 502,
  };
}

export async function POST(req: Request) {
  try {
    const { workspaceId } = resolveWorkspaceIdFromRequest(req);
    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json({ error: '请求体必须是合法 JSON' }, { status: 400 });
    }

    const parsed = Agent2PlaybookRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: '推进方案编排参数校验失败', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const llmConfig = resolveLlmConfigFromRequest(req, {
      allowOfflineFallback: parsed.data.allowOfflineFallback,
    });

    if (wantsEventStream(req)) {
      return createAgentSseResponse({
        req,
        workspaceId,
        run: async ({ signal, emitStage }) => {
          const result = await runPlaybookAgent({
            workspaceId,
            opportunityId: parsed.data.opportunity_id,
            selectedBlockerIds: parsed.data.selected_blocker_ids,
            userCustomInstruction: parsed.data.user_custom_instruction,
            llmConfig,
            signal,
            onProgress: (evt) => emitStage(evt.stage, evt.label, evt.detail),
          });
          return {
            playbook: result.playbook,
            draft_tasks: result.draftTasks,
            colleague_tasks: result.allTasks,
            tasks: result.allTasks,
            trace: result.trace,
            verifier_summary: result.verifierSummary,
          };
        },
        mapError: (err) => mapPlaybookErrorPayload(err).payload,
      });
    }

    const result = await runPlaybookAgent({
      workspaceId,
      opportunityId: parsed.data.opportunity_id,
      selectedBlockerIds: parsed.data.selected_blocker_ids,
      userCustomInstruction: parsed.data.user_custom_instruction,
      llmConfig,
      signal: req.signal,
    });

    const res = NextResponse.json(
      {
        playbook: result.playbook,
        draft_tasks: result.draftTasks,
        colleague_tasks: result.allTasks,
        tasks: result.allTasks,
        trace: result.trace,
        verifier_summary: result.verifierSummary,
      },
      { status: 200 }
    );
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    return res;
  } catch (err) {
    const mapped = mapPlaybookErrorPayload(err);
    return NextResponse.json(mapped.payload, { status: mapped.status });
  }
}
