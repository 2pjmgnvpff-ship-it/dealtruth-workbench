import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { detectDefaultLlmStatus } from '@/lib/db/workspace-repo';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const status = detectDefaultLlmStatus();
    const sandboxReady = fs.existsSync(path.join(process.cwd(), '.agy-sandbox'));
    return NextResponse.json(
      {
        ...status,
        agySandboxReady: sandboxReady,
      },
      { status: 200 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : '探测 LLM 运行状态失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
