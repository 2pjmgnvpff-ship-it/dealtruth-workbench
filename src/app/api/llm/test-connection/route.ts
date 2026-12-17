import { NextResponse } from 'next/server';
import { testLlmConnection } from '@/lib/llm/gateway';
import { LlmGatewayError, resolveLlmConfigFromRequest } from '@/lib/llm/providers';
import type { LlmSettingsConfig } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    let bodyOverride: Partial<LlmSettingsConfig> = {};
    try {
      const text = await req.text();
      if (text.trim()) {
        bodyOverride = JSON.parse(text) as Partial<LlmSettingsConfig>;
      }
    } catch {
      return NextResponse.json(
        {
          ok: false,
          error_code: 'INVALID_JSON',
          error: '请求体 JSON 格式不正确',
        },
        { status: 400 }
      );
    }

    const config = resolveLlmConfigFromRequest(req, bodyOverride);
    const result = await testLlmConnection(config, req.signal);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    if (err instanceof LlmGatewayError) {
      return NextResponse.json(err.toSafeJson(), { status: err.httpStatus });
    }
    const message = err instanceof Error ? err.message : '连通性探测失败';
    return NextResponse.json(
      {
        ok: false,
        error_code: 'UNKNOWN_ERROR',
        error: message,
        troubleshooting_hint: '请检查模型配置与网络连通性后重试。',
      },
      { status: 502 }
    );
  }
}
