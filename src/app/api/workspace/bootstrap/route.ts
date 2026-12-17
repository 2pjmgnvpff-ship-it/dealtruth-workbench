import { NextResponse } from 'next/server';
import {
  buildWorkspaceSetCookieHeader,
  getWorkspaceBootstrap,
  resolveWorkspaceIdFromRequest,
} from '@/lib/db/workspace-repo';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { workspaceId } = resolveWorkspaceIdFromRequest(req);
    const payload = await getWorkspaceBootstrap(workspaceId);
    const res = NextResponse.json(payload, { status: 200 });
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Workspace bootstrap failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
