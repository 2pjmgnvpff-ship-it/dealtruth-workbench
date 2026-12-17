import { NextResponse } from 'next/server';
import {
  buildWorkspaceSetCookieHeader,
  patchPlaybookModules,
  resolveWorkspaceIdFromRequest,
} from '@/lib/db/workspace-repo';
import { PlaybookModulesPatchSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function PATCH(req: Request) {
  try {
    const { workspaceId } = resolveWorkspaceIdFromRequest(req);
    const body = await req.json();
    const parsed = PlaybookModulesPatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: '方案模块修订参数校验失败', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (parsed.data.updates.length === 0 && parsed.data.add_modules.length === 0) {
      return NextResponse.json({ error: '未提供需要更新或新增的方案模块' }, { status: 400 });
    }

    const playbook = await patchPlaybookModules(workspaceId, parsed.data);
    const res = NextResponse.json({ playbook }, { status: 200 });
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : '保存方案修订失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
