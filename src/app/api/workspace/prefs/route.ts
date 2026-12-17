import { NextResponse } from 'next/server';
import {
  buildWorkspaceSetCookieHeader,
  getWorkspaceNowIso,
  resolveWorkspaceIdFromRequest,
  updateWorkspacePrefs,
} from '@/lib/db/workspace-repo';
import { WorkspacePrefsPatchSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function PATCH(req: Request) {
  try {
    const { workspaceId } = resolveWorkspaceIdFromRequest(req);
    const body = await req.json();
    const parsed = WorkspacePrefsPatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: '无效的偏好参数', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const workspace = await updateWorkspacePrefs(workspaceId, parsed.data);
    const res = NextResponse.json(
      {
        workspace,
        workspace_now_iso: getWorkspaceNowIso(workspace, { advance: false }),
      },
      { status: 200 }
    );
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : '更新工作区偏好失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
