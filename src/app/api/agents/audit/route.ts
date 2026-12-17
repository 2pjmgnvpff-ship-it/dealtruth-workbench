import { NextResponse } from 'next/server';
import { z } from 'zod';
import { runAuditAgent } from '@/lib/agents/audit-agent';
import {
  buildWorkspaceSetCookieHeader,
  resolveWorkspaceIdFromRequest,
} from '@/lib/db/workspace-repo';
import { LlmGatewayError, resolveLlmConfigFromRequest } from '@/lib/llm/providers';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const AuditRequestSchema = z.object({
  opportunity_id: z.string().min(1).default('OPP-101'),
  mode: z.enum(['baseline', 'live_llm']).optional(),
  forceLiveLlm: z.boolean().optional(),
  allowOfflineFallback: z.boolean().optional(),
});

export async function POST(req: Request) {
  try {
    const { workspaceId } = resolveWorkspaceIdFromRequest(req);
    let rawBody: unknown = {};
    try {
      const text = await req.text();
      if (text.trim()) rawBody = JSON.parse(text);
    } catch {
      return NextResponse.json({ error: '请求体必须是合法 JSON' }, { status: 400 });
    }

    const parsed = AuditRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Agent 1 审计参数校验失败', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const llmConfig = resolveLlmConfigFromRequest(req, {
      allowOfflineFallback: parsed.data.allowOfflineFallback,
    });

    const resolvedMode =
      parsed.data.mode ?? (parsed.data.forceLiveLlm === false ? 'baseline' : 'live_llm');

    const result = await runAuditAgent({
      workspaceId,
      opportunityId: parsed.data.opportunity_id,
      mode: resolvedMode,
      llmConfig,
      signal: req.signal,
    });

    const res = NextResponse.json(
      {
        dossier: result.dossier,
        trace: result.trace,
        verifier_summary: result.trace.verifier_summary,
      },
      { status: 200 }
    );
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    return res;
  } catch (err) {
    if (err instanceof LlmGatewayError) {
      return NextResponse.json(err.toSafeJson(), { status: err.httpStatus });
    }
    const message = err instanceof Error ? err.message : 'Agent 1 证据审计执行失败';
    return NextResponse.json(
      {
        ok: false,
        error_code: 'AUDIT_AGENT_FAILED',
        error: message,
        troubleshooting_hint: '可稍后重试或切回确定性基线审计包。',
      },
      { status: 502 }
    );
  }
}
