import { NextResponse } from 'next/server';
import {
  buildRecoveryBanner,
  buildWorkspaceSetCookieHeader,
  ensureWorkspace,
  getColleagueTask,
  hydrateChangeEventsWithCounts,
  listChangeEvents,
  listColleagueTasks,
  patchColleagueTask,
  resolveWorkspaceIdFromRequest,
} from '@/lib/db/workspace-repo';
import { PatchTaskRequestSchema } from '@/lib/schemas';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ taskId: string }> }
) {
  try {
    const { workspaceId } = resolveWorkspaceIdFromRequest(req);
    const { taskId } = await context.params;
    const body = await req.json();
    const parsed = PatchTaskRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: '更新协办单参数校验失败', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const existing = await getColleagueTask(workspaceId, taskId);
    if (!existing) {
      return NextResponse.json({ error: `未找到协办单 ${taskId}` }, { status: 404 });
    }

    // 权限防代签保护：承诺权 100% 归本人，销售本人（或非任务责任人视角）无权代签同事确认/退回！
    const { acting_role: actingRole, ...patchPayload } = parsed.data;
    const isSigningAction =
      patchPayload.status === 'CONFIRMED' || patchPayload.status === 'BLOCKED';
    if (actingRole && isSigningAction && actingRole !== existing.assignee_id) {
      const errorMsg =
        actingRole === 'S-01'
          ? `销售本人无权代签同事确认（当前协办单责任人为${existing.assignee_name} · ${existing.assignee_role}），请发送飞书卡片或切至对应同事视角签认。`
          : `当前视角无权代签${existing.assignee_name}（${existing.assignee_role}）的协办确认，请切至对应同事本人视角签认。`;
      return NextResponse.json(
        {
          ok: false,
          error_code: 'ROLE_PERMISSION_DENIED',
          error: errorMsg,
          assignee_id: existing.assignee_id,
          assignee_name: existing.assignee_name,
        },
        { status: 403 }
      );
    }

    const updated = await patchColleagueTask(workspaceId, taskId, patchPayload);
    if (!updated) {
      return NextResponse.json({ error: `未找到协办单 ${taskId}` }, { status: 404 });
    }

    const [workspace, rawChangeEvents, allTasks] = await Promise.all([
      ensureWorkspace(workspaceId),
      listChangeEvents(workspaceId),
      listColleagueTasks(workspaceId),
    ]);
    const changeEvents = hydrateChangeEventsWithCounts(rawChangeEvents, allTasks);
    const recoveryBanner = buildRecoveryBanner(workspace, changeEvents, allTasks);

    const res = NextResponse.json(
      {
        task: updated,
        tasks: allTasks,
        change_events: changeEvents,
        recovery_banner: recoveryBanner,
      },
      { status: 200 }
    );
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : '更新协办单失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
