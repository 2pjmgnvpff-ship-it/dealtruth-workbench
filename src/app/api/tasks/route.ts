import { NextResponse } from 'next/server';
import {
  buildWorkspaceSetCookieHeader,
  getNextSequentialId,
  listColleagueTasks,
  resolveWorkspaceIdFromRequest,
  resolveWorkspaceNowIso,
  upsertColleagueTasks,
} from '@/lib/db/workspace-repo';
import { CreateTasksRequestSchema } from '@/lib/schemas';
import { getSeedRegistry } from '@/lib/seed/adapter';
import type { ColleagueTask } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { workspaceId } = resolveWorkspaceIdFromRequest(req);
    const url = new URL(req.url);
    const opportunity_id = url.searchParams.get('opportunity_id') ?? undefined;
    const assignee_id = url.searchParams.get('assignee_id') ?? undefined;
    const tasks = await listColleagueTasks(workspaceId, { opportunity_id, assignee_id });
    const res = NextResponse.json({ tasks }, { status: 200 });
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : '读取协办单失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const { workspaceId } = resolveWorkspaceIdFromRequest(req);
    const body = await req.json();
    const parsed = CreateTasksRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: '协办单参数校验失败', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const seed = getSeedRegistry();
    const now = await resolveWorkspaceNowIso(workspaceId);
    const existingTasks = await listColleagueTasks(workspaceId);
    const existingMap = new Map(existingTasks.map((t) => [t.task_id, t]));

    // 逐单申请原子序号，彻底消除并发碰撞
    const toUpsert: ColleagueTask[] = [];
    for (const item of parsed.data.tasks) {
      const colleague = seed.contactsById.get(item.assignee_id);
      const taskId = item.task_id ?? (await getNextSequentialId(workspaceId, 'TSK'));
      const prev = existingMap.get(taskId);
      const defaultStatus: ColleagueTask['status'] = parsed.data.publish ? 'ASSIGNED' : 'DRAFT';
      const resolvedStatus: ColleagueTask['status'] =
        item.status ??
        (prev && prev.status !== 'DRAFT' ? prev.status : defaultStatus);

      toUpsert.push({
        task_id: taskId,
        opportunity_id: item.opportunity_id ?? parsed.data.opportunity_id,
        title: item.title,
        deliverable: item.deliverable,
        assignee_id: item.assignee_id,
        assignee_name: colleague?.name ?? item.assignee_id,
        assignee_role: colleague?.title ?? '内部协作者',
        due_at: item.due_at,
        dependencies: item.dependencies,
        linked_module_ids: item.linked_module_ids,
        depends_on_premises: item.depends_on_premises,
        status: resolvedStatus,
        colleague_feedback: prev?.colleague_feedback ?? null,
        reconfirm_reason: prev?.reconfirm_reason ?? null,
        linked_change_id: prev?.linked_change_id ?? null,
        created_at: prev?.created_at ?? now,
        confirmed_at: prev?.confirmed_at ?? null,
      });
    }

    await upsertColleagueTasks(workspaceId, toUpsert);
    const allTasks = await listColleagueTasks(workspaceId);

    const res = NextResponse.json(
      {
        upserted: toUpsert,
        tasks: allTasks,
      },
      { status: 200 }
    );
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : '签发协办单失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
