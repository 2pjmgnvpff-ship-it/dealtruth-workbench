import { NextResponse } from 'next/server';
import {
  buildWorkspaceSetCookieHeader,
  getWorkspaceBootstrap,
  resetWorkspace,
  resolveWorkspaceIdFromRequest,
} from '@/lib/db/workspace-repo';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const { workspaceId } = resolveWorkspaceIdFromRequest(req);
    await resetWorkspace(workspaceId);
    const bootstrap = await getWorkspaceBootstrap(workspaceId);
    const res = NextResponse.json(
      {
        reset: true,
        workspace_id: workspaceId,
        bootstrap,
      },
      { status: 200 }
    );
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : '重置工作区失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
