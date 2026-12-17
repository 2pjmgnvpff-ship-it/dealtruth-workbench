import { NextResponse } from 'next/server';
import { runChangeAgent } from '@/lib/agents/change-agent';
import { createAgentSseResponse, wantsEventStream } from '@/lib/agents/sse';
import {
  buildWorkspaceSetCookieHeader,
  getRuntimeUniversalRecords,
  resolveWorkspaceIdFromRequest,
} from '@/lib/db/workspace-repo';
import { LlmGatewayError, resolveLlmConfigFromRequest } from '@/lib/llm/providers';
import { Agent3IngestChangeRequestSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function mapChangeErrorPayload(err: unknown): { payload: Record<string, unknown>; status: number } {
  if (err instanceof LlmGatewayError) {
    return { payload: err.toSafeJson(), status: err.httpStatus };
  }
  const message = err instanceof Error ? err.message : '变更影响研判执行失败';
  return {
    payload: {
      ok: false,
      error_code: 'CHANGE_AGENT_FAILED',
      error: message,
      troubleshooting_hint:
        '请点击重试，或在「引擎诊断 → 真模型配置」检查模型连通性；您也可在故障时勾选显式离线规则模式继续预览。',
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

    const parsed = Agent3IngestChangeRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: '变更影响研判参数校验失败', details: parsed.error.flatten() },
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
          const result = await runChangeAgent({
            workspaceId,
            opportunityId: parsed.data.opportunity_id,
            rawText: parsed.data.raw_text,
            speakerHint: parsed.data.speaker_hint,
            channelHint: parsed.data.channel_hint,
            llmConfig,
            signal,
            onProgress: (evt) => emitStage(evt.stage, evt.label, evt.detail),
          });
          const universalRecords = await getRuntimeUniversalRecords(workspaceId);
          const universalRecord = universalRecords[result.ingestedRecord.record_id] ?? null;

          return {
            report: result.report,
            change_event: result.report,
            ingested_record: result.ingestedRecord,
            universal_record: universalRecord,
            trace: result.trace,
            verifier_summary: result.verifierSummary,
          };
        },
        mapError: (err) => mapChangeErrorPayload(err).payload,
      });
    }

    const result = await runChangeAgent({
      workspaceId,
      opportunityId: parsed.data.opportunity_id,
      rawText: parsed.data.raw_text,
      speakerHint: parsed.data.speaker_hint,
      channelHint: parsed.data.channel_hint,
      llmConfig,
      signal: req.signal,
    });

    const universalRecords = await getRuntimeUniversalRecords(workspaceId);
    const universalRecord = universalRecords[result.ingestedRecord.record_id] ?? null;

    const res = NextResponse.json(
      {
        report: result.report,
        change_event: result.report,
        ingested_record: result.ingestedRecord,
        universal_record: universalRecord,
        trace: result.trace,
        verifier_summary: result.verifierSummary,
      },
      { status: 200 }
    );
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    return res;
  } catch (err) {
    const mapped = mapChangeErrorPayload(err);
    return NextResponse.json(mapped.payload, { status: mapped.status });
  }
}
