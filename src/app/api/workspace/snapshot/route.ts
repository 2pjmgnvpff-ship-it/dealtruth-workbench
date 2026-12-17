import { NextResponse } from 'next/server';
import {
  buildWorkspaceSetCookieHeader,
  exportWorkspaceSnapshot,
  importWorkspaceSnapshot,
  resolveWorkspaceIdFromRequest,
} from '@/lib/db/workspace-repo';
import { DealTruthSnapshotV1Schema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { workspaceId } = resolveWorkspaceIdFromRequest(req);
    const snapshot = await exportWorkspaceSnapshot(workspaceId);
    const res = NextResponse.json(snapshot, { status: 200 });
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    res.headers.set(
      'Content-Disposition',
      `attachment; filename="dealtruth-snapshot-${workspaceId}.json"`
    );
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : '导出快照失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const { workspaceId } = resolveWorkspaceIdFromRequest(req);
    const body = await req.json();
    const parsed = DealTruthSnapshotV1Schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: '快照 JSON 结构不符合 DealTruthSnapshotV1 契约，已拒绝导入',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const bootstrap = await importWorkspaceSnapshot(workspaceId, parsed.data);
    const res = NextResponse.json(
      {
        imported: true,
        workspace_id: workspaceId,
        bootstrap,
      },
      { status: 200 }
    );
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : '导入快照失败';
    const isMismatch = message.includes('指纹不匹配');
    return NextResponse.json({ error: message }, { status: isMismatch ? 422 : 500 });
  }
}
