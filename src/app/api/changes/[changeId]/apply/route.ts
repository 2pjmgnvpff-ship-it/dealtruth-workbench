import { NextResponse } from 'next/server';
import {
  applyChangeEventTransaction,
  buildRecoveryBanner,
  buildWorkspaceSetCookieHeader,
  getChangeEvent,
  getCurrentPlaybook,
  getNextSequentialId,
  hydrateChangeEventsWithCounts,
  listColleagueTasks,
  resolveWorkspaceIdFromRequest,
  resolveWorkspaceNowIso,
} from '@/lib/db/workspace-repo';
import { DELIVERABLE_TO_GATE, GATE_META, polishBackendText } from '@/lib/dependency-graph';
import { ApplyChangeRequestSchema } from '@/lib/schemas';
import { getSeedRegistry } from '@/lib/seed/adapter';
import type {
  ActionablePlaybook,
  ChangeImpactReport,
  ColleagueTask,
  DeliverableId,
  InternalAssigneeId,
} from '@/lib/types';

export const dynamic = 'force-dynamic';

function bumpVersionOnApply(version: string): string {
  const m = /^v(\d+)\.(\d+)/.exec(version.trim());
  if (!m) return 'v1.1';
  return `v${Number(m[1])}.${Number(m[2]) + 1}`;
}

function isInternalTaskAssignee(id: string): id is InternalAssigneeId {
  return id === 'S-02' || id === 'S-03' || id === 'S-04' || id === 'S-05';
}

export async function POST(
  req: Request,
  context: { params: Promise<{ changeId: string }> }
) {
  try {
    const { workspaceId } = resolveWorkspaceIdFromRequest(req);
    const { changeId } = await context.params;

    let rawBody: unknown = {};
    try {
      const text = await req.text();
      if (text.trim()) rawBody = JSON.parse(text);
    } catch {
      return NextResponse.json({ error: '请求体必须是合法 JSON' }, { status: 400 });
    }

    const parsed = ApplyChangeRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Gate 3 应用变更参数校验失败', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const report = await getChangeEvent(workspaceId, changeId);
    if (!report) {
      return NextResponse.json({ error: `未找到变更台账 ${changeId}` }, { status: 404 });
    }

    const input = parsed.data;
    const now = await resolveWorkspaceNowIso(workspaceId);
    const seed = getSeedRegistry();

    const finalDecision = input.confirmed_decision ?? report.routing.decision;
    const finalTargetOppId =
      input.confirmed_target_opp_id ??
      (finalDecision === 'CROSS_OPP_BLOCKED'
        ? 'OPP-102'
        : report.routing.target_opportunity_id);

    const existingTasks = await listColleagueTasks(workspaceId);
    const allocTaskId = () => getNextSequentialId(workspaceId, 'TSK');

    const isRouteToSiblingOpp =
      finalDecision === 'CROSS_OPP_BLOCKED' ||
      (finalTargetOppId !== 'OPP-101' && seed.opportunitiesById.has(finalTargetOppId));

    if (isRouteToSiblingOpp) {
      // ===== 分支 1：防串线转归兄弟商机（100% 保护当前商机零污染，并派单对应负责人 + 提醒跨单售前贺言 S-02） =====
      const siblingOpp = seed.opportunitiesById.get(finalTargetOppId);
      const siblingOwnerId: InternalAssigneeId =
        siblingOpp && isInternalTaskAssignee(siblingOpp.owner_contact_id)
          ? siblingOpp.owner_contact_id
          : 'S-05';
      const siblingOwner = seed.contactsById.get(siblingOwnerId);
      const siblingPo = siblingOpp?.po_request_id ?? 'PR-STORE-19';
      const siblingWan = siblingOpp ? `${(siblingOpp.amount_cny / 10000).toFixed(1)} 万` : '16.8 万';

      const updatedReport: ChangeImpactReport = {
        ...report,
        raw_record: {
          ...report.raw_record,
          routed_opportunity_id: finalTargetOppId,
        },
        routing: {
          ...report.routing,
          target_opportunity_id: finalTargetOppId,
          decision: 'CROSS_OPP_BLOCKED',
        },
        impact_reviewed_at: now,
        applied_status: 'ROUTED_TO_SIBLING_OPP',
      };

      const alreadyCreatedForChange = existingTasks.some(
        (t) => t.linked_change_id === changeId && t.opportunity_id === finalTargetOppId
      );

      const newTasks: ColleagueTask[] = [];
      if (!alreadyCreatedForChange) {
        const ownerRec = report.impact_matrix.needs_reconfirm.find(
          (n) => n.assignee_id === siblingOwnerId
        );
        const heYanRec = report.impact_matrix.needs_reconfirm.find(
          (n) => n.assignee_id === 'S-02'
        );
        const heYan = seed.contactsById.get('S-02');

        newTasks.push({
          task_id: await allocTaskId(),
          opportunity_id: finalTargetOppId,
          title: polishBackendText(`跟进${siblingOpp?.name ?? '华东门店试点'}进展`, {
            isTitle: true,
            maxTitleLength: 18,
          }),
          deliverable: polishBackendText(
            ownerRec?.waiting_for_result ||
              `跟进验收代表名单与预算会材料（${finalTargetOppId} / ${siblingPo} / ${siblingWan}）。`
          ),
          assignee_id: siblingOwnerId,
          assignee_name: siblingOwner?.name ?? '傅琳',
          assignee_role: siblingOwner?.title ?? '门店业务线客户经理',
          due_at: ownerRec?.suggested_due_at || '2026-11-21',
          dependencies: ['由跨商机防串线隔离转归承接'],
          linked_module_ids: [],
          depends_on_premises: [],
          status: 'ASSIGNED',
          colleague_feedback: null,
          reconfirm_reason: polishBackendText(
            ownerRec?.why_affected ||
              `跨商机隔离转交：该记录归属 ${finalTargetOppId}（${siblingPo}），已零污染保护原商机并转交对应负责人跟进。`
          ),
          linked_change_id: changeId,
          created_at: now,
          confirmed_at: null,
        });

        newTasks.push({
          task_id: await allocTaskId(),
          opportunity_id: finalTargetOppId,
          title: polishBackendText(`隔离 ${finalTargetOppId} 与总部对接材料`, {
            isTitle: true,
            maxTitleLength: 18,
          }),
          deliverable: polishBackendText(
            heYanRec?.waiting_for_result ||
              `独立对接 ${finalTargetOppId} 日志字段，严禁与总部平台商机 OTEL 清单混用。`
          ),
          assignee_id: 'S-02',
          assignee_name: heYan?.name ?? '贺言',
          assignee_role: heYan?.title ?? '售前架构师',
          due_at: heYanRec?.suggested_due_at || '2026-11-20',
          dependencies: ['保持同客户双商机交付材料物理隔离'],
          linked_module_ids: [],
          depends_on_premises: [],
          status: 'ASSIGNED',
          colleague_feedback: null,
          reconfirm_reason: polishBackendText(
            heYanRec?.why_affected || '贺言同时支持同客户双商机，须严格区分两笔商机材料与字段。'
          ),
          linked_change_id: changeId,
          created_at: now,
          confirmed_at: null,
        });
      }

      const txResult = await applyChangeEventTransaction(workspaceId, {
        updatedReport,
        updatedPlaybook: null, // 铁律：绝不碰当前主商机方案！
        updatedTasks: [],
        newTasks,
        routedOppId: finalTargetOppId,
        setLastChangeId: true,
      });

      const hydratedChange = hydrateChangeEventsWithCounts(
        [txResult.changeEvent],
        txResult.tasks
      )[0];
      const banner = buildRecoveryBanner(
        txResult.workspace,
        [hydratedChange],
        txResult.tasks
      );

      const res = NextResponse.json(
        {
          change_event: hydratedChange,
          playbook: txResult.playbook,
          tasks: txResult.tasks,
          workspace: txResult.workspace,
          recovery_banner: banner,
          routed_to_sibling: true,
          accepted_module_ids: [],
          modules_updated_count: 0,
        },
        { status: 200 }
      );
      res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
      return res;
    }

    // ===== 分支 2：归属当前商机，单事务应用 Diff 修订 + 受波及协办单标橙 NEEDS_RECONFIRM =====
    // BUG-1 根治：显式传入 accepted_module_ids: [] 时绝不回退全量覆盖，严格保留人工原稿！
    const currentPlaybook = await getCurrentPlaybook(workspaceId, finalTargetOppId);
    const acceptedSet = new Set<string>(
      input.accepted_module_ids !== undefined
        ? input.accepted_module_ids
        : report.impact_matrix.invalidated.map((item) => item.target_id)
    );

    let updatedPlaybook: ActionablePlaybook | null = null;
    let modulesUpdatedCount = 0;
    const editedMap = input.edited_after_texts ?? {};

    if (currentPlaybook && report.impact_matrix.invalidated.length > 0 && acceptedSet.size > 0) {
      const invalidatedById = new Map(
        report.impact_matrix.invalidated.map((item) => [item.target_id, item])
      );

      const nextModules = currentPlaybook.deliverable_modules.map((mod) => {
        const inv = invalidatedById.get(mod.module_id);
        if (!inv || !acceptedSet.has(mod.module_id)) {
          return mod;
        }
        modulesUpdatedCount += 1;
        const userEditedAfter = editedMap[mod.module_id];
        return {
          ...mod,
          content_md: userEditedAfter?.trim() ? userEditedAfter.trim() : inv.proposed_after_text,
          status: 'REVISED' as const,
          last_change_id: changeId,
          user_edited: Boolean(userEditedAfter?.trim()) || mod.user_edited,
          updated_at: now,
        };
      });

      if (modulesUpdatedCount > 0) {
        updatedPlaybook = {
          ...currentPlaybook,
          version: bumpVersionOnApply(currentPlaybook.version),
          deliverable_modules: nextModules,
          updated_at: now,
        };
      }
    }

    // 更新现有受波及的商机协办单 -> NEEDS_RECONFIRM
    const existingById = new Map(existingTasks.map((t) => [t.task_id, t]));
    const updatedTasks: ColleagueTask[] = [];
    const newTasks: ColleagueTask[] = [];
    const touchedAssignees = new Set<string>();

    for (const nr of report.impact_matrix.needs_reconfirm) {
      // 双重护栏：OPP-101 内部变更绝不派给 S-05 傅琳
      if (finalTargetOppId === 'OPP-101' && nr.assignee_id === 'S-05') continue;

      const existing = existingById.get(nr.task_id);
      const cleanReconfirmReason = polishBackendText(
        `${nr.why_affected.replace(/[。；\s]+$/g, '')}。需确认：${nr.waiting_for_result}`
      );
      if (existing) {
        touchedAssignees.add(existing.assignee_id);
        updatedTasks.push({
          ...existing,
          status: 'NEEDS_RECONFIRM',
          linked_change_id: changeId,
          reconfirm_reason: cleanReconfirmReason,
          confirmed_at: null,
        });
      } else if (
        nr.task_id.startsWith('GATE-') &&
        isInternalTaskAssignee(nr.assignee_id) &&
        !touchedAssignees.has(nr.assignee_id)
      ) {
        // 检查是否已有该同事本变更单创建的重确认任务（保证幂等）
        const dup = existingTasks.find(
          (t) =>
            t.linked_change_id === changeId &&
            t.assignee_id === nr.assignee_id &&
            t.opportunity_id === finalTargetOppId
        );
        if (!dup) {
          touchedAssignees.add(nr.assignee_id);
          const colleague = seed.contactsById.get(nr.assignee_id);
          const linkedMods: DeliverableId[] = report.impact_matrix.invalidated
            .map((i) => i.target_id as DeliverableId)
            .filter(
              (id) =>
                id in DELIVERABLE_TO_GATE &&
                GATE_META[DELIVERABLE_TO_GATE[id]].assignee_id === nr.assignee_id
            );

          newTasks.push({
            task_id: await allocTaskId(),
            opportunity_id: finalTargetOppId,
            title: polishBackendText(`${nr.assignee_name}核定受波及交付边界`, {
              isTitle: true,
              maxTitleLength: 18,
            }),
            deliverable: polishBackendText(nr.waiting_for_result),
            assignee_id: nr.assignee_id,
            assignee_name: colleague?.name ?? nr.assignee_name,
            assignee_role: colleague?.title ?? nr.assignee_role,
            due_at: nr.suggested_due_at || '2026-11-20',
            dependencies: ['依据本次变更重新核对交付边界与排期'],
            linked_module_ids: linkedMods,
            depends_on_premises: report.affected_premises,
            status: 'NEEDS_RECONFIRM',
            colleague_feedback: null,
            reconfirm_reason: cleanReconfirmReason,
            linked_change_id: changeId,
            created_at: now,
            confirmed_at: null,
          });
        }
      }
    }

    // 同步把用户微调后的 proposed_after_text 也记录进不可变台账
    const updatedInvalidated = report.impact_matrix.invalidated.map((item) => {
      const edited = editedMap[item.target_id];
      return edited?.trim() ? { ...item, proposed_after_text: edited.trim() } : item;
    });

    const updatedReport: ChangeImpactReport = {
      ...report,
      raw_record: {
        ...report.raw_record,
        routed_opportunity_id: finalTargetOppId,
      },
      routing: {
        ...report.routing,
        target_opportunity_id: finalTargetOppId,
        decision: 'MATCHED_CURRENT',
      },
      impact_matrix: {
        ...report.impact_matrix,
        invalidated: updatedInvalidated,
      },
      impact_reviewed_at: now,
      applied_status: 'APPLIED',
    };

    const txResult = await applyChangeEventTransaction(workspaceId, {
      updatedReport,
      updatedPlaybook,
      updatedTasks,
      newTasks,
      routedOppId: finalTargetOppId,
      setLastChangeId: true,
    });

    const hydratedChange = hydrateChangeEventsWithCounts(
      [txResult.changeEvent],
      txResult.tasks
    )[0];
    const banner = buildRecoveryBanner(
      txResult.workspace,
      [hydratedChange],
      txResult.tasks
    );

    const res = NextResponse.json(
      {
        change_event: hydratedChange,
        playbook: txResult.playbook,
        tasks: txResult.tasks,
        workspace: txResult.workspace,
        recovery_banner: banner,
        routed_to_sibling: false,
        accepted_module_ids: Array.from(acceptedSet),
        modules_updated_count: modulesUpdatedCount,
      },
      { status: 200 }
    );
    res.headers.set('Set-Cookie', buildWorkspaceSetCookieHeader(workspaceId));
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : '应用变更台账失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
