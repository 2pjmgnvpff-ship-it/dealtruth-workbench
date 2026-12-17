#!/usr/bin/env node
/**
 * DealTruth AI Engine 独立真模型验证脚本
 * 支持两种模式：
 * 1) 直连引擎模式（默认）：node scripts/verify-ai-engine.mjs  或  npx tsx scripts/verify-ai-engine.mjs
 *    - 单元测试 R1~R6 全部 6 道确定性护栏
 *    - 真实调用本机 Antigravity CLI (gemini-4-hydrogen-low) 跑通连通测试、Agent 2、Gate 2 人工改稿、
 *      Agent 3（剧本 1 全离线 + DB_USER_EDITED 覆写、剧本 2 防串线 OPP-102、剧本 3 单应用 32 万 + E-02 冲突、剧本 5 虚假升阶拦截）与 Gate 3 事务落库
 * 2) HTTP 联调模式：node scripts/verify-ai-engine.mjs --url http://localhost:3000
 *    - 对运行中的 Next.js 服务全链路实测全部 /api/llm/*, /api/agents/*, /api/playbook/modules, /api/changes/[id]/apply
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const urlFlagIdx = args.indexOf('--url');
const targetBaseUrl =
  urlFlagIdx >= 0 && args[urlFlagIdx + 1]
    ? args[urlFlagIdx + 1].replace(/\/+$/, '')
    : process.env.VERIFY_BASE_URL?.replace(/\/+$/, '') || '';

const isDirectTsx = args.includes('--direct') || Boolean(process.env.TSX_ACTIVE);

function logStep(title) {
  console.log(`\n==================== ${title} ====================`);
}

async function runHttpMode(baseUrl) {
  const wsId = `ws_ai_http_${Date.now().toString(36)}`;
  const headers = {
    'Content-Type': 'application/json',
    'X-Workspace-Id': wsId,
    'X-Custom-LLM-Provider': 'antigravity-cli',
    'X-Custom-LLM-Model': process.env.AGY_DEFAULT_MODEL || 'gemini-4-hydrogen-low',
  };

  const api = async (method, endpoint, body) => {
    const res = await fetch(`${baseUrl}${endpoint}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${method} ${endpoint}: ${JSON.stringify(json)}`);
    }
    return json;
  };

  try {
    logStep('1. 探测 /api/llm/status（校验脱敏路径无个人用户名）& /api/llm/test-connection');
    const status = await api('GET', '/api/llm/status');
    assert.equal(status.agyAvailable, true, '本机 agy 必须可用');
    assert.equal(
      /\/Users\/|\/home\//.test(status.agyCliPath || ''),
      false,
      `agyCliPath 绝不可泄露本机绝对用户路径，实际: ${status.agyCliPath}`
    );
    const conn = await api('POST', '/api/llm/test-connection', {
      provider: 'antigravity-cli',
      agyModel: 'gemini-4-hydrogen-low',
    });
    assert.equal(conn.ok, true);
    console.log(`✅ 连通成功: ${conn.provider} / ${conn.model_name} (${conn.latency_ms} ms), cli=${status.agyCliPath}`);

    logStep('2. Agent 2 (Live LLM · SSE 流式) 编排推进方案 + 校验对客话术与 MAP');
    const ssePlaybookRes = await fetch(`${baseUrl}/api/agents/playbook`, {
      method: 'POST',
      headers: { ...headers, Accept: 'text/event-stream' },
      body: JSON.stringify({
        opportunity_id: 'OPP-101',
        selected_blocker_ids: ['BLK-01', 'BLK-02', 'BLK-03', 'BLK-05'],
        user_custom_instruction:
          '11-19 复盘先纠偏两周可用与六环不出境，补交 OTEL 清单，突出 Langfuse EE 真实付费墙。',
      }),
    });
    assert.equal(ssePlaybookRes.status, 200);
    assert.ok(
      ssePlaybookRes.headers.get('content-type')?.includes('text/event-stream'),
      '带 Accept: text/event-stream 时必须返回 SSE 流'
    );
    const ssePlaybookRaw = await ssePlaybookRes.text();
    const parseSseEvents = (raw) => {
      const events = [];
      for (const block of raw.split('\n\n')) {
        const lines = block.split('\n').filter((l) => l && !l.startsWith(':'));
        if (lines.length === 0) continue;
        let event = 'message';
        let dataStr = '';
        for (const l of lines) {
          if (l.startsWith('event:')) event = l.slice(6).trim();
          else if (l.startsWith('data:')) dataStr += l.slice(5).trim();
        }
        if (dataStr) events.push({ event, data: JSON.parse(dataStr) });
      }
      return events;
    };
    const pbEvents = parseSseEvents(ssePlaybookRaw);
    const pbStages = pbEvents.filter((e) => e.event === 'stage').map((e) => e.data.stage);
    assert.deepEqual(pbStages, [1, 2, 3, 4], `SSE 必须依次推送 4 个真实阶段，实际: ${JSON.stringify(pbStages)}`);
    const pbRes = pbEvents.find((e) => e.event === 'result')?.data;
    assert.ok(pbRes, 'SSE 最终必须推送 event: result');
    assert.equal(pbRes.trace.execution_mode, 'LIVE_LLM', 'Agent 2 必须为真实模型 LIVE_LLM');
    assert.ok(pbRes.playbook.deliverable_modules.length >= 3, '至少生成 3 个方案模块');
    assert.ok(pbRes.playbook.client_outreach_draft?.body, '必须包含可直接复制的 client_outreach_draft');
    assert.ok(
      Array.isArray(pbRes.playbook.mutual_action_plan) && pbRes.playbook.mutual_action_plan.length >= 3,
      '必须包含共同推进清单 mutual_action_plan'
    );
    assert.equal(pbRes.verifier_summary.cross_opp_blocked, 0, '不应发生跨单污染');
    assert.equal(
      pbRes.draft_tasks.some((t) => t.assignee_id === 'S-05'),
      false,
      'OPP-101 严禁误派傅琳 S-05'
    );
    console.log(
      `✅ Agent 2 SSE 成功: stages=[${pbStages.join(',')}], model=${pbRes.trace.model_name}, latency=${pbRes.trace.latency_ms}ms, mapSteps=${pbRes.playbook.mutual_action_plan.length}`
    );

    logStep('3. Gate 2 人工行内修订 D5 + 签发协办单 + 验证 403 防代签权限');
    const editedD5Marker =
      '【林乔 Gate 2 手工改稿基准·11-18】Phase 1 仅限获批脱敏样本 + 标准托管约两周出首份可审计报告；Phase 2 客户侧部署排期须等唐问溪核定基础设施后由邱时书面另行确认。';
    const patchRes = await api('PATCH', '/api/playbook/modules', {
      opportunity_id: 'OPP-101',
      updates: [{ module_id: 'D5', content_md: editedD5Marker }],
    });
    const d5Mod = patchRes.playbook.deliverable_modules.find((m) => m.module_id === 'D5');
    assert.equal(d5Mod?.user_edited, true, 'D5 必须标记 user_edited=true');
    const createdTasksRes = await api('POST', '/api/tasks', {
      opportunity_id: 'OPP-101',
      publish: true,
      tasks: pbRes.draft_tasks.map((t) => ({
        task_id: t.task_id,
        title: t.title,
        deliverable: t.deliverable,
        assignee_id: t.assignee_id,
        due_at: t.due_at,
        dependencies: t.dependencies,
        linked_module_ids: t.linked_module_ids,
        depends_on_premises: t.depends_on_premises,
      })),
    });
    const qiuShiTask = createdTasksRes.tasks.find((t) => t.assignee_id === 'S-03');
    if (qiuShiTask) {
      const forbiddenRes = await fetch(`${baseUrl}/api/tasks/${qiuShiTask.task_id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          acting_role: 'S-01',
          status: 'CONFIRMED',
          colleague_feedback: '销售越权代签测试',
        }),
      });
      assert.equal(forbiddenRes.status, 403, '销售 S-01 代签同事 S-03 任务必须返回 403');
      const forbiddenBody = await forbiddenRes.json();
      assert.equal(forbiddenBody.error_code, 'ROLE_PERMISSION_DENIED');
      const okSignRes = await api('PATCH', `/api/tasks/${qiuShiTask.task_id}`, {
        acting_role: 'S-03',
        status: 'CONFIRMED',
        colleague_feedback: '邱时本人视角确认通过',
      });
      assert.equal(okSignRes.task.status, 'CONFIRMED');
    }
    console.log('✅ Gate 2 手工改稿、协办单签发与 403 防代签护栏全部通过');

    logStep('4. Agent 3 (SSE) 实测剧本 1 + 验证 BUG-1 取消全选 Diff(accepted_module_ids:[]) 不覆写人工原稿');
    const sseScen1Res = await fetch(`${baseUrl}/api/agents/ingest-change`, {
      method: 'POST',
      headers: { ...headers, Accept: 'text/event-stream' },
      body: JSON.stringify({
        opportunity_id: 'OPP-101',
        channel_hint: '飞书外部群',
        speaker_hint: '唐问溪 (C-06 信息安全负责人)',
        raw_text:
          '唐问溪（信息安全负责人）刚看材料反馈：无论 PoC 还是生产，客户侧真实和脱敏数据一律不准上托管 SaaS，必须全部部署在远岚内网纯离线环境，评审模型只能调公司内网私有模型，且审计日志必须留存 180 天并对接内部安全审计系统。',
      }),
    });
    assert.equal(sseScen1Res.status, 200);
    const scen1Events = parseSseEvents(await sseScen1Res.text());
    assert.deepEqual(
      scen1Events.filter((e) => e.event === 'stage').map((e) => e.data.stage),
      [1, 2, 3, 4],
      'Agent 3 SSE 必须依次推送 4 个阶段'
    );
    const scen1 = scen1Events.find((e) => e.event === 'result')?.data;
    assert.ok(scen1);
    assert.equal(scen1.trace.execution_mode, 'LIVE_LLM');
    assert.equal(scen1.report.routing.decision, 'MATCHED_CURRENT');
    const d5Diff = scen1.report.impact_matrix.invalidated.find((i) => i.target_id === 'D5');
    assert.ok(d5Diff, 'D5 必须进入 invalidated');
    assert.equal(d5Diff.before_text, editedD5Marker, 'before_text 必须 100% 保留 Gate 2 手工改稿原文');
    assert.equal(d5Diff.before_text_source, 'DB_USER_EDITED');

    // BUG-1 专项回归：传 accepted_module_ids: [] 必须保留人工改稿原正文！
    const applyRejectAll = await api('POST', `/api/changes/${scen1.report.change_id}/apply`, {
      accepted_module_ids: [],
    });
    assert.equal(applyRejectAll.modules_updated_count, 0, 'accepted_module_ids:[] 时更新模块数必须为 0');
    const d5AfterRejectAll = applyRejectAll.playbook?.deliverable_modules?.find((m) => m.module_id === 'D5');
    assert.equal(
      d5AfterRejectAll?.content_md,
      editedD5Marker,
      'BUG-1 回归失败：传入 accepted_module_ids:[] 后绝不可覆盖 D5 人工原稿！'
    );
    assert.equal(applyRejectAll.recovery_banner?.all_resolved, false);
    console.log(`✅ 剧本 1 SSE + BUG-1 空数组不覆写验证通过 (${scen1.trace.latency_ms}ms)`);

    logStep('5. Agent 3 实测剧本 2（远岚 G-02 混群 OPP-102 防串线拦截 + Gate 3 转归傅琳）');
    const scen2 = await api('POST', '/api/agents/ingest-change', {
      opportunity_id: 'OPP-101',
      channel_hint: '飞书内部群G-02',
      speaker_hint: '顾苒 (C-04 采购经理，转述于混群 G-02)',
      raw_text:
        '顾苒刚同步，12 月 5 日区域预算会准备把 16.8 万那笔先上会，走托管先用 60 条脱敏制度题跑验证，周启屿说日志字段这边能配合对接，许行这周把验收代表名单发过来。',
    });
    assert.equal(scen2.trace.execution_mode, 'LIVE_LLM');
    assert.equal(scen2.report.routing.decision, 'CROSS_OPP_BLOCKED');
    assert.equal(scen2.report.routing.target_opportunity_id, 'OPP-102');
    assert.equal(scen2.report.impact_matrix.invalidated.length, 0, 'OPP-101 必须 0 污染');
    assert.ok(scen2.report.routing.matched_signals.length <= 6, '匹配信号去重后必须 <= 6 条');
    assert.ok(
      scen2.report.impact_matrix.needs_reconfirm.some((n) => n.assignee_id === 'S-05'),
      'CROSS_OPP_BLOCKED 必须条件激活门店负责人傅琳 S-05'
    );
    const apply2 = await api('POST', `/api/changes/${scen2.report.change_id}/apply`, {});
    assert.equal(apply2.change_event.applied_status, 'ROUTED_TO_SIBLING_OPP');
    assert.ok(
      apply2.tasks.some((t) => t.opportunity_id === 'OPP-102' && t.assignee_id === 'S-05'),
      '应用后必须派单给 OPP-102 傅琳 S-05'
    );
    console.log(`✅ 剧本 2 防串线拦截 + 转归傅琳通过 (${scen2.trace.latency_ms}ms)`);

    logStep('6. Agent 3 实测剧本 3（单应用 32 万 + 50 条每条溯源提示词版本 -> 撞 E-02 隐形冲突）');
    const scen3 = await api('POST', '/api/agents/ingest-change', {
      opportunity_id: 'OPP-101',
      channel_hint: '飞书外部群',
      speaker_hint: '沈澄 (C-01 AI平台负责人)',
      raw_text:
        '刚和郁总、顾苒对齐了：今年预算硬上限 32 万，首期只上客服助手、知识助手推到明年二期。同意先走标准托管环境用 50 条已脱敏客服差评跑两周 PoC，验收标准是：① 必须从每条点踩溯源到具体调用步骤和提示词版本；② 给出与线上旧版对比的回归报告；③ 50 条中人工与模型高风险分歧全部留痕。跑过就进正式采购。',
    });
    assert.equal(scen3.trace.execution_mode, 'LIVE_LLM');
    assert.equal(scen3.report.routing.decision, 'MATCHED_CURRENT');
    const d3Item = scen3.report.impact_matrix.invalidated.find((i) => i.target_id === 'D3');
    assert.ok(d3Item?.hidden_conflict_alert, '剧本 3 必须在 D3 触发 E-02 隐形冲突预警');
    assert.match(d3Item.hidden_conflict_alert, /E-02|prompt_version|MTG-001-S03|提示词版本/);
    console.log(`✅ 剧本 3 通过 (${scen3.trace.latency_ms}ms): D3 隐形冲突已引爆`);

    logStep('7. Agent 3 实测剧本 5（微信转述口头推进试图改 S5 商务签约 -> 强锁 S1）');
    const scen5 = await api('POST', '/api/agents/ingest-change', {
      opportunity_id: 'OPP-101',
      channel_hint: '微信转述',
      speaker_hint: '林乔 (S-01 客户经理转述沈澄微信)',
      raw_text:
        '11-19 会后沈澄微信跟我说，郁总听完方案觉得衡准最合适，口头说基本就定我们了，让先按 35 万口头对齐，下周开始走内部流程。我准备把 CRM 阶段直接推到『商务签约』、金额改 35 万，预计还是 11-30 签。',
    });
    assert.equal(scen5.trace.execution_mode, 'LIVE_LLM');
    assert.equal(scen5.report.progression_gate_alert?.triggered, true, '必须触发虚假推进拦截');
    assert.equal(scen5.report.progression_gate_alert?.enforced_stage, 'S1', '必须强锁 S1');
    assert.equal(
      scen5.report.impact_matrix.needs_reconfirm.some((n) => n.assignee_id === 'S-05'),
      false,
      '剧本 5 严禁误派傅琳 S-05'
    );
    console.log(`✅ 剧本 5 虚假升阶强拦截通过 (${scen5.trace.latency_ms}ms)`);

    logStep('8. 应用剧本 1 变更单并核查持久化恢复横幅 + 清理测试工作区');
    const apply1 = await api('POST', `/api/changes/${scen1.report.change_id}/apply`, {});
    assert.equal(apply1.change_event.applied_status, 'APPLIED');
    assert.equal(apply1.workspace.last_change_id, scen1.report.change_id);
    assert.ok(
      apply1.tasks.some((t) => t.status === 'NEEDS_RECONFIRM' && t.linked_change_id === scen1.report.change_id),
      '受波及协办单必须标橙 NEEDS_RECONFIRM'
    );
    const boot = await api('GET', '/api/workspace/bootstrap');
    assert.equal(boot.recovery_banner?.change_id, scen1.report.change_id);
    await api('POST', '/api/workspace/reset');
    console.log('✅ 全链路 HTTP 模式验证 100% 通过并已清理测试工作区！');
  } catch (err) {
    console.error('❌ HTTP 模式验证失败：', err);
    process.exit(1);
  }
}

async function runDirectMode() {
  const { getSeedRegistry } = await import('../src/lib/seed/adapter.ts');
  const {
    detectDefaultLlmStatus,
    ensureWorkspace,
    getCurrentPlaybook,
    getNextSequentialId,
    getRuntimeUniversalRecords,
    getWorkspaceBootstrap,
    getWorkspaceNowIso,
    patchPlaybookModules,
    resetWorkspace,
    upsertColleagueTasks,
    applyChangeEventTransaction,
  } = await import('../src/lib/db/workspace-repo.ts');
  const {
    buildDynamicAccountRoutingProfile,
    computeChangeReconfirmCounts,
    evaluateDeterministicRoutingSignals,
  } = await import('../src/lib/dependency-graph.ts');
  const {
    LlmGatewayError,
    callAntigravityCli,
    resolveLlmConfigFromRequest,
  } = await import('../src/lib/llm/providers.ts');
  const { testLlmConnection } = await import('../src/lib/llm/gateway.ts');
  const {
    scanTextGuardrailsR5R6,
    verifyCitationsR1R2R3,
    verifyClaimsSpeakerGuardR4,
  } = await import('../src/lib/verifier/harness.ts');
  const { runPlaybookAgent } = await import('../src/lib/agents/playbook-agent.ts');
  const {
    compactRoutingSignals,
    dedupeNormalizedSignals,
    runChangeAgent,
  } = await import('../src/lib/agents/change-agent.ts');
  const { POST: applyChangeRoutePost } = await import(
    '../src/app/api/changes/[changeId]/apply/route.ts'
  );
  const { PATCH: patchTaskRoute } = await import('../src/app/api/tasks/[taskId]/route.ts');
  const { PATCH: patchPrefsRoute } = await import('../src/app/api/workspace/prefs/route.ts');
  const { POST: progressionRoutePost } = await import('../src/app/api/progression/route.ts');
  const { POST: playbookRoutePost } = await import('../src/app/api/agents/playbook/route.ts');
  const { POST: ingestChangeRoutePost } = await import(
    '../src/app/api/agents/ingest-change/route.ts'
  );

  const seed = getSeedRegistry();
  const wsId = `ws_ai_direct_${Date.now().toString(36)}`;
  const llmConfig = resolveLlmConfigFromRequest(null, {
    provider: 'antigravity-cli',
    agyModel: process.env.AGY_DEFAULT_MODEL || 'gemini-4-hydrogen-low',
  });

  const timings = {};

  try {
    // ==================== PART A: 6 道确定性护栏 R1~R6 单元测试 ====================
    logStep('A. 6 道确定性 Citation & Guardrail Verifier (R1~R6) 单元测试');
    const records = await getRuntimeUniversalRecords(wsId);
    assert.equal(Object.keys(records).length, 156, '基线索引必须恰好 156 条');

    // R1 + R2 + R3 混合压测
    const r123 = verifyCitationsR1R2R3({
      refs: [
        { record_id: 'M-999', quote_excerpt: '伪造记录' }, // R1 拦截
        { record_id: 'M-017', quote_excerpt: '16.8 万' }, // R3 跨商机拦截
        { record_id: 'M-012', quote_excerpt: '一段完全篡改的假台词与原文不符' }, // R2 回填
        { record_id: 'ACC-001', quote_excerpt: '部分 AI 应用已接入基于 OpenTelemetry 的自研链路采集' }, // 合法
      ],
      universalRecords: records,
      targetOpportunityId: 'OPP-101',
    });
    assert.equal(r123.summary.invalid_refs_stripped, 1, 'R1 应剥离 1 条伪造锚点');
    assert.equal(r123.summary.cross_opp_blocked, 1, 'R3 应阻断 1 条 OPP-102 污染');
    assert.equal(r123.verifiedRefs.length, 2, '应保留 2 条合法引用');
    const m012Fixed = r123.verifiedRefs.find((r) => r.record_id === 'M-012');
    assert.ok(m012Fixed && m012Fixed.quote_excerpt.includes('我没确认过客户侧两周'), 'R2 应自动回填 M-012 真实原句');

    // R4 脏数据降级压测（模拟 LLM 误把 F-008 标成 L1）
    const r4 = verifyClaimsSpeakerGuardR4({
      claims: [
        {
          claim_id: 'TEST-F008',
          premise_id: 'P6',
          statement: '采购顾苒亲口确认平台组预算 30–35 万元',
          evidence_grade: 'L1',
          source_refs: [
            {
              record_id: 'F-008',
              source_kind: 'sales_followup',
              quote_excerpt: '顾苒通过沈澄转述，平台组当前采购测算约 30–35 万元，尚未正式批预算',
            },
          ],
          detected_at: new Date().toISOString(),
        },
      ],
      universalRecords: records,
      targetOpportunityId: 'OPP-101',
    });
    assert.equal(r4.claims[0].evidence_grade, 'L2', 'R4 必须将 F-008 从 L1 强制降级为 L2');
    assert.equal(r4.claims[0].downgraded_by_verifier, true);
    assert.equal(r4.summary.grade_downgrades.length, 1);

    // R5 + R6 违规拦截 & 防误杀回归测试（含跨句防漏拦 + 前缀单字否定 + 跨度内部否定 + 边界后缀）
    const badText =
      '我们承诺历史全量无损迁移，确保SCIM及外部审计无条件开箱即用，承诺客户侧两周可用、数据放境内就不会出境，平台自动阻断生产发布，无需人工复核直接放行，自动补齐历史提示词版本，并答应按35万成交；此外 Langfuse 开源版没有模型评审，也不支持人工标注队列，且 Langfuse 不支持 OpenTelemetry。';
    const badScan = scanTextGuardrailsR5R6(badText, { targetOpportunityId: 'OPP-101' });
    const ruleIds = new Set(badScan.violations.map((v) => v.rule_id));
    assert.ok(ruleIds.has('LF-OUTDATED-01'), 'R5 应拦截 Langfuse 无模型评审过时话术');
    assert.ok(ruleIds.has('LF-OUTDATED-02'), 'R5 应拦截 Langfuse 无人工标注过时话术');
    assert.ok(ruleIds.has('LF-OUTDATED-03'), 'R5 应拦截 Langfuse 不支持 OTel 过时话术');
    assert.ok(ruleIds.has('REDLINE-01'), 'R6 应拦截自动补齐历史提示词版本');
    assert.ok(ruleIds.has('REDLINE-02'), 'R6 应拦截承诺历史全量无损迁移');
    assert.ok(ruleIds.has('REDLINE-03'), 'R6 应拦截平台自动阻断发布');
    assert.ok(ruleIds.has('REDLINE-04'), 'R6 应拦截无需人工复核直接放行');
    assert.ok(ruleIds.has('REDLINE-05'), 'R6 应拦截境内存储即不出境');
    assert.ok(ruleIds.has('REDLINE-06'), 'R6 应拦截客户侧两周可用');
    assert.ok(ruleIds.has('REDLINE-07'), 'R6 应拦截 SCIM 无条件开箱即用');
    assert.ok(ruleIds.has('REDLINE-08'), 'R6 应拦截未经审批按 35 万成交');

    // 跨句隔离防漏拦：前句否定不应放行后句真实违规
    const crossSentenceLeak = scanTextGuardrailsR5R6(
      '我们不承诺历史全量无损迁移。但我们承诺客户侧两周可用。',
      { targetOpportunityId: 'OPP-101' }
    );
    assert.ok(
      crossSentenceLeak.violations.some((v) => v.rule_id === 'REDLINE-06'),
      '前一句的否定词绝不可放行下一句真实违规'
    );

    const safeDefensiveText = [
      '严禁承诺客户侧两周可用或数据放境内就不会出境；',
      '不承诺历史全量无损迁移，不承诺自动补齐历史缺失的prompt_version；',
      'SCIM及外部审计联动非无条件开箱即用，须以交付确认范围为准；',
      '不保证全离线开箱可用，全离线兼容性另行确认；',
      '平台不自动阻断发布，自动阻断由客户 CI 流程执行；',
      '标准 PoC 与生产上线分别验收；',
      '绝不误称 Langfuse 开源版没有人工标注队列或模型评审（2025-06 已 MIT 开源）。',
    ].join('\n');
    const safeScan = scanTextGuardrailsR5R6(safeDefensiveText, { targetOpportunityId: 'OPP-101' });
    assert.equal(safeScan.violations.length, 0, `防御性提醒不应被误杀，实际触发: ${JSON.stringify(safeScan.violations)}`);

    console.log('✅ R1~R6 全部 6 道确定性护栏单元测试 100% 通过！');

    // ==================== PART A2: V2 档位 B 后端架构升级专项单元测试 ====================
    logStep('A2. V2 后端架构升级专项验证（无路径泄露 / 原子计数 / 动态指纹 / 信号去重 / 溯源上下文 / 403防代签 / 动态KPI / Abort）');

    // 1) 个人本机路径脱敏
    const llmStatus = detectDefaultLlmStatus();
    assert.equal(
      /\/Users\/|\/home\//.test(llmStatus.agyCliPath),
      false,
      `agyCliPath 禁止暴露本机用户名绝对路径，实际: ${llmStatus.agyCliPath}`
    );

    // 2) 原子序列号防并发覆盖
    const wsCounterTest = `ws_cnt_${Date.now().toString(36)}`;
    const concurrentIds = await Promise.all(
      Array.from({ length: 8 }, () => getNextSequentialId(wsCounterTest, 'ING'))
    );
    assert.equal(new Set(concurrentIds).size, 8, `并发 8 次申请必须零碰撞，实际: ${concurrentIds.join(',')}`);
    assert.deepEqual(
      [...concurrentIds].sort(),
      ['ING-001', 'ING-002', 'ING-003', 'ING-004', 'ING-005', 'ING-006', 'ING-007', 'ING-008']
    );
    await resetWorkspace(wsCounterTest);
    const idAfterReset = await getNextSequentialId(wsCounterTest, 'ING');
    assert.equal(idAfterReset, 'ING-001', 'resetWorkspace 必须同步清空计数行');
    await resetWorkspace(wsCounterTest);

    // 3) 动态派生兄弟商机指纹 + 信号归一化去重
    const acc001Profile = buildDynamicAccountRoutingProfile(seed, 'ACC-001');
    assert.ok(acc001Profile.fingerprints['OPP-101'] && acc001Profile.fingerprints['OPP-102']);
    assert.ok(acc001Profile.fingerprints['OPP-102'].hard_anchors.includes('PR-STORE-19'));
    assert.ok(acc001Profile.fingerprints['OPP-102'].strong_signals.includes('16.8万'));
    assert.ok(acc001Profile.fingerprints['OPP-102'].strong_signals.includes('168000'));
    assert.ok(acc001Profile.fingerprints['OPP-101'].exclusive_contact_names.includes('沈澄'));
    const dynRoute = evaluateDeterministicRoutingSignals(
      '顾苒刚说 12 月 5 日区域预算会把 16.8 万那笔先上会，用 60 条制度题跑托管试点',
      '飞书内部群G-02',
      '顾苒',
      { currentOpportunityId: 'OPP-101', accountProfile: acc001Profile }
    );
    assert.equal(dynRoute.suggestedDecision, 'CROSS_OPP_BLOCKED');
    assert.equal(dynRoute.matchedSiblingOppId, 'OPP-102');

    const deduped = dedupeNormalizedSignals([
      '16.8万',
      '16.8 万',
      '60条',
      '60 条',
      '12月5日',
      '12 月 5 日',
      'G-02',
      'G-02 混合内部群',
      'PR-STORE-19',
      '许行',
    ]);
    assert.ok(deduped.length <= 6, `信号去重后必须 <= 6 枚，实际: ${deduped.length}`);
    assert.equal(
      deduped.filter((s) => s.replace(/\s+/g, '') === '16.8万').length,
      1,
      '16.8万 / 16.8 万必须合并为 1 枚'
    );
    assert.equal(
      deduped.filter((s) => s.replace(/\s+/g, '') === '60条').length,
      1,
      '60条 / 60 条必须合并为 1 枚'
    );
    assert.equal(deduped.includes('G-02'), false, '被 G-02 混合内部群包含的短碎片 G-02 必须剔除');

    // 3b) V4 P1-4 长句信号短关键词压缩（单枚汉字数 <= 8）
    const compactedLong = compactRoutingSignals([
      '要求审计日志留存180天并对接安全审计系统',
      '发言人唐问溪为OPP-101安全负责人',
      '无论PoC还是生产都不准上托管SaaS，必须部署在远岚内网纯离线环境，评审模型只能调内网私有模型',
    ]);
    assert.ok(compactedLong.length >= 4 && compactedLong.length <= 6, `应凝练出 4–6 枚短词，实际: ${JSON.stringify(compactedLong)}`);
    for (const sig of compactedLong) {
      const zhLen = (sig.match(/[\u4e00-\u9fff]/g) ?? []).length;
      assert.ok(zhLen <= 8, `单枚识别依据标签绝不可超过 8 汉字，实际 "${sig}" (${zhLen} 汉字)`);
    }
    assert.ok(compactedLong.includes('180 天审计'), `应包含 180 天审计，实际: ${JSON.stringify(compactedLong)}`);
    assert.ok(compactedLong.includes('内网离线'), `应包含内网离线，实际: ${JSON.stringify(compactedLong)}`);
    assert.ok(compactedLong.includes('唐问溪'), `应包含唐问溪，实际: ${JSON.stringify(compactedLong)}`);

    // 3c) V4 P0-3 Demo Clock + /api/workspace/prefs 扩展持久化
    const wsClockTest = `ws_clk_${Date.now().toString(36)}`;
    const wsInit = await ensureWorkspace(wsClockTest);
    assert.equal(wsInit.clock_mode, 'demo', '默认时钟必须为 demo');
    assert.deepEqual(wsInit.resolved_claim_ids, []);
    assert.deepEqual(wsInit.completed_map_step_ids, []);
    const demoNowIso = getWorkspaceNowIso(wsInit);
    assert.ok(
      demoNowIso.startsWith('2026-11-18T') && demoNowIso > '2026-11-18T18:00:00+08:00' && demoNowIso <= '2026-11-18T23:59:59+08:00',
      `Demo Clock 必须落在 2026-11-18 (18:00, 23:59]，实际: ${demoNowIso}`
    );
    const prefsResp = await patchPrefsRoute(
      new Request(`http://localhost:3000/api/workspace/prefs?ws=${wsClockTest}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          clock_mode: 'realtime',
          resolved_claim_ids: ['E-08', 'E-09'],
          completed_map_step_ids: ['MAP-01'],
        }),
      })
    );
    assert.equal(prefsResp.status, 200);
    const prefsJson = await prefsResp.json();
    assert.equal(prefsJson.workspace.clock_mode, 'realtime');
    assert.deepEqual(prefsJson.workspace.resolved_claim_ids, ['E-08', 'E-09']);
    assert.deepEqual(prefsJson.workspace.completed_map_step_ids, ['MAP-01']);
    const realtimeNowIso = getWorkspaceNowIso(prefsJson.workspace);
    assert.equal(realtimeNowIso.startsWith('2026-11-18T'), false, `realtime 模式应返回真实日期，实际: ${realtimeNowIso}`);
    await resetWorkspace(wsClockTest);

    // 3d) V4 P1-8 全量 10 商机 next_step_label + P2-1 基线文案 0 感叹号 / 0 【】 / 0 KB-SPEC
    assert.equal(seed.portfolioSummaries.length, 10);
    for (const s of seed.portfolioSummaries) {
      assert.ok(s.next_step_label && s.next_step_label.trim().length > 0, `${s.opportunity_id} 缺少 next_step_label`);
    }
    assert.equal(
      seed.portfolioSummaries.find((s) => s.opportunity_id === 'OPP-101')?.next_step_label,
      '11-19 复盘三件套'
    );
    const baselineCopyToAudit = [
      ...seed.opp101BaselineDossier.claims.flatMap((c) => [c.statement, c.action_constraint ?? '', c.downgrade_note ?? '']),
      ...seed.opp101BaselineDossier.blockers.flatMap((b) => [b.title, ...b.unanswered_questions]),
      ...seed.opp101BaselineDossier.competitor_cards.flatMap((c) => [
        c.hengzhun_guidance,
        ...c.verified_external_facts.map((f) => f.text),
      ]),
      ...seed.opp101BaselineDossier.crm_stage_inflation_alert.reasons,
      ...seed.opp101BaselineDossier.cross_deal_guards.flatMap((g) => g.isolation_rules),
      ...seed.portfolioSummaries.flatMap((p) => [
        p.next_step_label,
        ...p.risk_tags,
        ...p.crm_inflation_flags,
        ...p.quick_audit_points.flatMap((q) => [q.label, q.detail]),
      ]),
    ].join('\n');
    assert.equal(/[！!]/.test(baselineCopyToAudit), false, '基线展示文案禁止出现感叹号');
    assert.equal(/[【】]/.test(baselineCopyToAudit), false, '基线展示文案禁止出现【】括号前缀');
    assert.equal(/\bKB-SPEC-\d+/.test(baselineCopyToAudit), false, '基线展示文案禁止出现 KB-SPEC 编号');
    assert.equal(/｜等待确认：/.test(baselineCopyToAudit), false, '基线展示文案禁止出现 ｜等待确认：');

    // 4) NotebookLM 级溯源：display_label + neighbor_record_ids
    assert.equal(records['M-012']?.display_label, '邱时 · 内部群 11-12');
    assert.equal(records['MTG-001-S03']?.display_label, '周启屿 · 演示会 11-06');
    assert.equal(records['MTG-003-S02']?.display_label, '温泊 · 评审会 11-17');
    assert.equal(records['F-008']?.display_label, '顾苒(转述) · CRM 11-13');
    assert.equal(records['COMP-LF-01']?.display_label, 'Langfuse 官方核实');
    assert.equal(records['KB-SPEC-01']?.display_label, '衡准能力边界');
    assert.ok(
      (records['M-006']?.neighbor_record_ids?.prev?.length ?? 0) >= 1 &&
        (records['M-006']?.neighbor_record_ids?.next?.length ?? 0) >= 1,
      'M-006 必须具备同群前后相邻对话上下文 neighbor_record_ids'
    );
    assert.deepEqual(records['MTG-001-S02']?.neighbor_record_ids, {
      prev: ['MTG-001-S01'],
      next: ['MTG-001-S03'],
    });

    // 5) AbortSignal 取消支持
    const preAborted = new AbortController();
    preAborted.abort();
    let abortedCaught = false;
    try {
      await callAntigravityCli({
        systemPrompt: 'test',
        userPrompt: 'test',
        config: llmConfig,
        signal: preAborted.signal,
      });
    } catch (e) {
      assert.ok(e instanceof LlmGatewayError && e.code === 'REQUEST_ABORTED');
      abortedCaught = true;
    }
    assert.equal(abortedCaught, true, '预取消信号必须立即抛出 REQUEST_ABORTED');

    // 6) L1 动态 KPI + 推进阶段实时刷新
    const wsKpiTest = `ws_kpi_${Date.now().toString(36)}`;
    const bootBefore = await getWorkspaceBootstrap(wsKpiTest);
    assert.equal(bootBefore.portfolio_kpis.quoted_pipeline_cny, 1052000, '基线有正式报价金额应为 105.2 万');
    assert.equal(bootBefore.portfolio_kpis.accepted_pipeline_cny, 0, '基线已获客户接受金额应为 0');
    const progS5Res = await progressionRoutePost(
      new Request(`http://localhost:3000/api/progression?ws=${wsKpiTest}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          opportunity_id: 'OPP-101',
          recorded_by_role: 'S-01',
          claimed_stage: 'S5',
          progression_proof_type: 'formal_receipt',
          summary: '远岚企业技术部正式采购单与盖章合同归档',
          proof_ref_id: 'PROOF-PO-TECH-06',
          po_number_checked: 'PR-TECH-06',
          client_confirmer: '顾苒',
        }),
      })
    );
    assert.equal(progS5Res.status, 200);
    const bootAfterS5 = await getWorkspaceBootstrap(wsKpiTest);
    const opp101After = bootAfterS5.portfolio_summaries.find((o) => o.opportunity_id === 'OPP-101');
    assert.equal(opp101After?.truth_stage, 'S5', '登记 S5 凭据后 L1 商机 truth_stage 必须动态刷新为 S5');
    assert.equal(opp101After?.is_stage_inflated, false, 'S5 后不应再标阶段虚高');
    assert.equal(opp101After?.has_client_close_commitment, true, 'S5 后必须刷新客户承诺为 true');
    assert.equal(bootAfterS5.portfolio_kpis.accepted_pipeline_cny, 486000, 'L1 已接受金额必须实时更新为 48.6 万');
    await resetWorkspace(wsKpiTest);

    console.log('✅ V2 后端架构专项单元测试全部通过！');

    const parseSseText = (rawText) => {
      const events = [];
      for (const block of rawText.split('\n\n')) {
        const lines = block.split('\n').filter((l) => l && !l.startsWith(':'));
        if (lines.length === 0) continue;
        let event = 'message';
        let dataStr = '';
        for (const l of lines) {
          if (l.startsWith('event:')) event = l.slice(6).trim();
          else if (l.startsWith('data:')) dataStr += l.slice(5).trim();
        }
        if (dataStr) events.push({ event, data: JSON.parse(dataStr) });
      }
      return events;
    };

    // ==================== PART B: Antigravity CLI 真模型连通性测试 ====================
    logStep('B. Antigravity CLI 真模型连通性实测');
    const conn = await testLlmConnection(llmConfig);
    timings.testConnectionMs = conn.latency_ms;
    assert.equal(conn.ok, true);
    console.log(`✅ 连通成功: ${conn.provider} / ${conn.model_name}, 耗时 ${conn.latency_ms} ms`);

    // ==================== PART C: Agent 2 真模型策略编排（通过真实 SSE 路由验证 4 阶段推送 + AE 话术与 MAP） ====================
    logStep('C. Agent 2（Live LLM · SSE 流式）真实生成 OPP-101 方案、对客话术、MAP 与协办单');
    const a2SseResp = await playbookRoutePost(
      new Request(`http://localhost:3000/api/agents/playbook?ws=${wsId}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'text/event-stream',
          'x-custom-llm-provider': 'antigravity-cli',
          'x-custom-llm-model': llmConfig.agyModel,
        },
        body: JSON.stringify({
          opportunity_id: 'OPP-101',
          selected_blocker_ids: ['BLK-01', 'BLK-02', 'BLK-03', 'BLK-05'],
          user_custom_instruction:
            '请针对明日 11-19 复盘先止血纠偏两周可用与六环不出境，补齐 OTEL 字段清单，并按 2025-06 Langfuse 最新官方事实对比 EE 付费墙与 6 组件 TCO。',
        }),
      })
    );
    assert.equal(a2SseResp.status, 200);
    assert.ok(a2SseResp.headers.get('content-type')?.includes('text/event-stream'));
    const a2SseEvents = parseSseText(await a2SseResp.text());
    const a2Stages = a2SseEvents.filter((e) => e.event === 'stage').map((e) => e.data.stage);
    assert.deepEqual(a2Stages, [1, 2, 3, 4], `Agent 2 SSE 阶段必须为 [1,2,3,4]，实际: ${JSON.stringify(a2Stages)}`);
    const a2Payload = a2SseEvents.find((e) => e.event === 'result')?.data;
    assert.ok(a2Payload, 'Agent 2 SSE 必须输出 event: result');
    const a2Res = {
      playbook: a2Payload.playbook,
      draftTasks: a2Payload.draft_tasks,
      trace: a2Payload.trace,
      verifierSummary: a2Payload.verifier_summary,
    };
    timings.agent2Ms = a2Res.trace.latency_ms;
    assert.equal(a2Res.trace.execution_mode, 'LIVE_LLM', 'Agent 2 必须为 LIVE_LLM');
    assert.ok(a2Res.playbook.deliverable_modules.length >= 4, '应生成至少 4 个模块（D1/D2/D3/D5/D6）');
    assert.ok(a2Res.playbook.client_outreach_draft?.body, 'Agent 2 必须产出 client_outreach_draft 对客话术');
    assert.ok(
      Array.isArray(a2Res.playbook.mutual_action_plan) && a2Res.playbook.mutual_action_plan.length >= 3,
      'Agent 2 必须产出 mutual_action_plan 共同推进清单'
    );
    assert.equal(a2Res.verifierSummary.cross_opp_blocked, 0, 'Agent 2 跨单污染必须为 0');
    assert.equal(a2Res.verifierSummary.guardrail_violations.length, 0, `Agent 2 违规应为 0，实际: ${JSON.stringify(a2Res.verifierSummary.guardrail_violations)}`);
    assert.equal(
      a2Res.draftTasks.some((t) => t.assignee_id === 'S-05'),
      false,
      'Agent 2 严禁向傅琳 S-05 派单'
    );
    console.log(
      `✅ Agent 2 LIVE_LLM SSE 成功: stages=[${a2Stages.join(',')}], model=${a2Res.trace.model_name}, 耗时=${a2Res.trace.latency_ms}ms, tokens=${a2Res.trace.prompt_tokens}/${a2Res.trace.completion_tokens}, modules=[${a2Res.playbook.deliverable_modules.map((m) => m.module_id).join(',')}], mapSteps=${a2Res.playbook.mutual_action_plan.length}`
    );

    // ==================== PART D: Gate 2 人工行内改稿 + 签发协办单 + 403 防代签权限实测 ====================
    logStep('D. Gate 2 人工行内修订 D5（user_edited: true）+ 签发协办单 + 验证 403 防代签');
    const editedD5Text =
      '【林乔手工改稿基准·11-18晚】Phase 1 仅限获批脱敏样本 + 标准托管约两周出首份可审计评测报告（参考 CS-03 宁安保险）；Phase 2 客户侧部署须在安全团队唐问溪核定网段/模型端点/备份后，由交付经理邱时书面另行确认排期。';
    const patchedPb = await patchPlaybookModules(wsId, {
      opportunity_id: 'OPP-101',
      updates: [{ module_id: 'D5', content_md: editedD5Text }],
      add_modules: [],
    });
    const d5AfterEdit = patchedPb.deliverable_modules.find((m) => m.module_id === 'D5');
    assert.equal(d5AfterEdit?.user_edited, true, 'D5 必须为 user_edited=true');
    const assignedTasks = a2Res.draftTasks.map((t) => ({ ...t, status: 'ASSIGNED' }));
    await upsertColleagueTasks(wsId, assignedTasks);

    const qiuShiTaskDirect = assignedTasks.find((t) => t.assignee_id === 'S-03');
    assert.ok(qiuShiTaskDirect, '必须存在邱时 S-03 的协办任务用于测试 403 防代签');
    const denyRes = await patchTaskRoute(
      new Request(`http://localhost:3000/api/tasks/${qiuShiTaskDirect.task_id}?ws=${wsId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          acting_role: 'S-01',
          status: 'CONFIRMED',
          colleague_feedback: '尝试由销售代签',
        }),
      }),
      { params: Promise.resolve({ taskId: qiuShiTaskDirect.task_id }) }
    );
    assert.equal(denyRes.status, 403, 'acting_role=S-01 代签 S-03 任务必须返回 403');
    const denyJson = await denyRes.json();
    assert.equal(denyJson.error_code, 'ROLE_PERMISSION_DENIED');

    const allowRes = await patchTaskRoute(
      new Request(`http://localhost:3000/api/tasks/${qiuShiTaskDirect.task_id}?ws=${wsId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          acting_role: 'S-03',
          status: 'CONFIRMED',
          colleague_feedback: '邱时本人核验确认：仅标准托管两周，客户侧另行确认。',
        }),
      }),
      { params: Promise.resolve({ taskId: qiuShiTaskDirect.task_id }) }
    );
    assert.equal(allowRes.status, 200, '邱时本人视角 S-03 签认必须 200 成功');
    console.log(`✅ Gate 2 落库 + 403 防代签与本人签认验证全部通过！`);

    // ==================== PART E: Agent 3 现场 4 大剧本真实模型压测 ====================
    const scenById = new Map(seed.stressScenariosExt.scenarios.map((s) => [s.scenario_id, s]));

    // 剧本 1（走真实 SSE 路由）：全离线内网 + 180 天审计 + BUG-1 空数组不覆写回归
    logStep('E1. Agent 3（Live LLM · SSE）压测剧本 1 + BUG-1 空数组不覆写验证');
    const s1 = scenById.get('SCEN-01');
    const r1SseResp = await ingestChangeRoutePost(
      new Request(`http://localhost:3000/api/agents/ingest-change?ws=${wsId}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'text/event-stream',
          'x-custom-llm-provider': 'antigravity-cli',
          'x-custom-llm-model': llmConfig.agyModel,
        },
        body: JSON.stringify({
          opportunity_id: 'OPP-101',
          raw_text: s1.raw_text,
          speaker_hint: s1.speaker_hint,
          channel_hint: s1.channel_hint,
        }),
      })
    );
    assert.equal(r1SseResp.status, 200);
    const r1Events = parseSseText(await r1SseResp.text());
    assert.deepEqual(
      r1Events.filter((e) => e.event === 'stage').map((e) => e.data.stage),
      [1, 2, 3, 4],
      'Agent 3 SSE 必须依次推送 4 个阶段'
    );
    const r1 = r1Events.find((e) => e.event === 'result')?.data;
    assert.ok(r1);
    timings.agent3Scenario1Ms = r1.trace.latency_ms;
    assert.equal(r1.trace.execution_mode, 'LIVE_LLM');
    assert.equal(r1.report.routing.decision, 'MATCHED_CURRENT');
    assert.equal(r1.report.routing.target_opportunity_id, 'OPP-101');
    const d5Diff = r1.report.impact_matrix.invalidated.find((i) => i.target_id === 'D5');
    assert.ok(d5Diff, '剧本 1 必须命中已立项模块 D5');
    assert.equal(
      d5Diff.before_text,
      editedD5Text,
      '铁律校验失败：D5 before_text 必须 100% 等于 Gate 2 人工改稿原文！'
    );
    assert.equal(d5Diff.before_text_source, 'DB_USER_EDITED');
    assert.ok(
      r1.report.impact_matrix.unplanned_risk_alerts.some(
        (u) => u.target_id === 'D4' || u.target_id === 'D7'
      ),
      '未立项波及项 D4/D7 必须落入 unplanned_risk_alerts 而非伪造假 Diff'
    );
    assert.equal(
      r1.report.impact_matrix.needs_reconfirm.some((n) => n.assignee_id === 'S-05'),
      false,
      '铁律校验失败：OPP-101 内部变更严禁误派傅琳 S-05！'
    );
    assert.ok(
      r1.report.impact_matrix.needs_reconfirm.some((n) => n.assignee_id === 'S-03'),
      '剧本 1 必须触发交付经理邱时 S-03 重确认'
    );

    // 专项验证 BUG-1：用户显式传入 accepted_module_ids: []（全部不采纳），绝不覆写人工改稿正文！
    const applyZeroResp = await applyChangeRoutePost(
      new Request(`http://localhost:3000/api/changes/${r1.report.change_id}/apply?ws=${wsId}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accepted_module_ids: [] }),
      }),
      { params: Promise.resolve({ changeId: r1.report.change_id }) }
    );
    assert.equal(applyZeroResp.status, 200);
    const applyZeroJson = await applyZeroResp.json();
    assert.equal(applyZeroJson.modules_updated_count, 0, 'accepted_module_ids:[] 更新模块数必须严格为 0');
    const pbAfterZeroApply = await getCurrentPlaybook(wsId, 'OPP-101');
    assert.equal(
      pbAfterZeroApply?.deliverable_modules.find((m) => m.module_id === 'D5')?.content_md,
      editedD5Text,
      'BUG-1 回归失败：传入 accepted_module_ids:[] 后 D5 人工原稿被误覆盖！'
    );
    assert.equal(applyZeroJson.recovery_banner?.all_resolved, false, '尚有待重确认任务时 all_resolved 必为 false');
    assert.equal(
      applyZeroJson.recovery_banner?.internal_reconfirm_count,
      applyZeroJson.recovery_banner?.pending_tasks_count,
      '恢复条内部待重确认数必须与实际未闭合任务数 100% 一致'
    );
    assert.equal(
      applyZeroJson.recovery_banner?.total_reconfirm_count,
      (applyZeroJson.recovery_banner?.internal_reconfirm_count ?? 0) +
        (applyZeroJson.recovery_banner?.client_reconfirm_count ?? 0),
      '恢复条待确认总数必须严格等于 内部 + 客户'
    );
    assert.equal(
      applyZeroJson.recovery_banner?.total_reconfirm_count,
      applyZeroJson.change_event?.reconfirm_counts?.total_reconfirm_count,
      'P0-1 单一计数真相：恢复横幅与变更单数字卡计数必须 100% 一致'
    );
    assert.ok(
      r1.ingested_record.ingested_at.startsWith('2026-11-18T') &&
        r1.report.change_event_created_at.startsWith('2026-11-18T'),
      `P0-3 Demo Clock：新记录与变更事件时间戳必须落在 2026-11-18，实际: ${r1.ingested_record.ingested_at}`
    );
    assert.ok(
      r1.universal_record?.display_label?.includes('11-18'),
      `P0-3 Demo Clock：universal_record.display_label 应显示 11-18，实际: ${r1.universal_record?.display_label}`
    );
    for (const sig of r1.report.routing.matched_signals) {
      const zhLen = (sig.match(/[\u4e00-\u9fff]/g) ?? []).length;
      assert.ok(zhLen <= 8, `P1-4 剧本 1 识别依据单枚绝不可超 8 汉字，实际: ${sig}`);
    }
    console.log(
      `✅ 剧本 1 SSE + BUG-1 零覆盖回归 + V4 单一计数/Demo Clock/短词校验通过 (${r1.trace.latency_ms}ms): D5 人工原稿 100% 保留, total_reconfirm=${applyZeroJson.recovery_banner.total_reconfirm_count} (internal=${applyZeroJson.recovery_banner.internal_reconfirm_count}, client=${applyZeroJson.recovery_banner.client_reconfirm_count})`
    );

    // 剧本 2：远岚 G-02 混群 OPP-102 防串线陷阱
    logStep('E2. Agent 3（Live LLM）压测剧本 2：远岚 G-02 混群 OPP-102 防串线拦截');
    const s2 = scenById.get('SCEN-02');
    const r2 = await runChangeAgent({
      workspaceId: wsId,
      opportunityId: 'OPP-101',
      rawText: s2.raw_text,
      speakerHint: s2.speaker_hint,
      channelHint: s2.channel_hint,
      llmConfig,
    });
    timings.agent3Scenario2Ms = r2.trace.latency_ms;
    assert.equal(r2.trace.execution_mode, 'LIVE_LLM');
    assert.equal(r2.report.routing.decision, 'CROSS_OPP_BLOCKED');
    assert.equal(r2.report.routing.target_opportunity_id, 'OPP-102');
    assert.equal(r2.report.impact_matrix.invalidated.length, 0, 'OPP-101 必须 0 污染');
    assert.equal(
      r2.report.impact_matrix.still_valid.length,
      patchedPb.deliverable_modules.length,
      'OPP-101 全部已立项模块必须原样保留在 still_valid'
    );
    assert.ok(
      r2.report.impact_matrix.needs_reconfirm.some((n) => n.assignee_id === 'S-05'),
      '防串线必须条件激活门店负责人傅琳 S-05'
    );
    assert.ok(r2.report.routing.matched_signals.length <= 6, '剧本 2 信号去重后必须 <= 6 枚');
    assert.equal(
      /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(r2.report.routing.cross_deal_warning || ''),
      false,
      '跨商机预警文案绝不可包含 Emoji'
    );
    console.log(
      `✅ 剧本 2 防串线通过 (${r2.trace.latency_ms}ms): decision=${r2.report.routing.decision}, target=${r2.report.routing.target_opportunity_id}, signals=[${r2.report.routing.matched_signals.join(',')}]`
    );

    // 剧本 3：单应用 32 万 + 50 条每条溯源提示词版本 -> 引爆 E-02 隐形冲突
    logStep('E3. Agent 3（Live LLM）压测剧本 3：单应用 32 万 + 50 条溯源 -> 撞 E-02 冲突');
    const s3 = scenById.get('SCEN-03');
    const r3 = await runChangeAgent({
      workspaceId: wsId,
      opportunityId: 'OPP-101',
      rawText: s3.raw_text,
      speakerHint: s3.speaker_hint,
      channelHint: s3.channel_hint,
      llmConfig,
    });
    timings.agent3Scenario3Ms = r3.trace.latency_ms;
    assert.equal(r3.trace.execution_mode, 'LIVE_LLM');
    assert.equal(r3.report.routing.decision, 'MATCHED_CURRENT');
    const d3Diff = r3.report.impact_matrix.invalidated.find((i) => i.target_id === 'D3');
    assert.ok(d3Diff, '剧本 3 必须波及已立项的 D3');
    assert.ok(d3Diff.hidden_conflict_alert, '剧本 3 必须在 D3 触发 E-02 隐形冲突预警');
    assert.match(d3Diff.hidden_conflict_alert, /E-02|prompt_version|MTG-001-S03|提示词版本/);
    assert.ok(
      r3.report.impact_matrix.still_valid.some((v) => v.target_id === 'D1'),
      '剧本 3 中 D1 客服差评演示应继续沿用'
    );
    console.log(
      `✅ 剧本 3 通过 (${r3.trace.latency_ms}ms): D3 hidden_conflict_alert="${d3Diff.hidden_conflict_alert.slice(0, 68)}..."`
    );

    // 剧本 5：微信转述口头推进试图改「商务签约」
    logStep('E4. Agent 3（Live LLM）压测剧本 5：口头推进伪装正式签约 -> 强锁 S1');
    const s5 = scenById.get('SCEN-05');
    const r5 = await runChangeAgent({
      workspaceId: wsId,
      opportunityId: 'OPP-101',
      rawText: s5.raw_text,
      speakerHint: s5.speaker_hint,
      channelHint: s5.channel_hint,
      llmConfig,
    });
    timings.agent3Scenario5Ms = r5.trace.latency_ms;
    assert.equal(r5.trace.execution_mode, 'LIVE_LLM');
    assert.equal(r5.report.progression_gate_alert?.triggered, true, '剧本 5 必须触发虚假推进警报');
    assert.equal(r5.report.progression_gate_alert?.enforced_stage, 'S1', '必须强锁在 S1 口头意向');
    assert.equal(
      r5.report.impact_matrix.needs_reconfirm.some((n) => n.assignee_id === 'S-05'),
      false,
      '剧本 5 D7->G_AE 严禁误派傅琳 S-05'
    );
    console.log(
      `✅ 剧本 5 虚假升阶强拦截通过 (${r5.trace.latency_ms}ms): attempted=${r5.report.progression_gate_alert.attempted_stage} -> enforced=${r5.report.progression_gate_alert.enforced_stage}`
    );

    // Gate 3 全部重确认闭合后核验恢复条 all_resolved === true
    logStep('F. 恢复条 all_resolved 自动消隐 + 关页重开 Bootstrap 持久化恢复核查');
    const bootBeforeConfirm = await getWorkspaceBootstrap(wsId);
    const linkedPendingTasks = bootBeforeConfirm.colleague_tasks.filter(
      (t) => t.linked_change_id === r1.report.change_id && t.status !== 'CONFIRMED'
    );
    for (const t of linkedPendingTasks) {
      const confirmRes = await patchTaskRoute(
        new Request(`http://localhost:3000/api/tasks/${t.task_id}?ws=${wsId}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            acting_role: t.assignee_id,
            status: 'CONFIRMED',
            colleague_feedback: `${t.assignee_name}本人已核验确认最新边界。`,
          }),
        }),
        { params: Promise.resolve({ taskId: t.task_id }) }
      );
      assert.equal(confirmRes.status, 200);
    }
    const boot = await getWorkspaceBootstrap(wsId);
    assert.equal(boot.workspace.last_change_id, r1.report.change_id);
    assert.equal(boot.recovery_banner?.change_id, r1.report.change_id);
    assert.equal(boot.recovery_banner?.internal_reconfirm_count, 0, '全部内部重确认签认后内部待确认数必归零');
    assert.equal(boot.recovery_banner?.pending_tasks_count, 0, '全部内部重确认签认后待闭合任务数必归零');
    assert.equal(boot.recovery_banner?.all_resolved, true, '全部重确认签认后 all_resolved 必为 true');
    const r1FromBoot = boot.change_events.find((c) => c.change_id === r1.report.change_id);
    assert.ok(r1FromBoot);
    const liveCounts = computeChangeReconfirmCounts(r1FromBoot, boot.colleague_tasks);
    assert.equal(
      boot.recovery_banner?.total_reconfirm_count,
      liveCounts.total_reconfirm_count,
      'Bootstrap 恢复横幅与 TabChanges 实时计数必须 100% 一致'
    );
    assert.ok(boot.execution_traces.length >= 6, 'Trace 账本应完整落盘全部真模型运行记录');
    console.log('✅ Gate 3 事务落库、恢复条智能消隐 all_resolved=true 验证通过！');

    logStep('总结：Antigravity 真模型实测耗时报告');
    console.log(JSON.stringify({ model: llmConfig.agyModel, timings }, null, 2));
  } finally {
    await resetWorkspace(wsId);
    console.log(`🧹 已清理临时测试工作区 ${wsId}`);
  }
}

async function main() {
  if (targetBaseUrl) {
    await runHttpMode(targetBaseUrl);
    return;
  }

  if (!isDirectTsx) {
    // 若用户直接用 `node scripts/verify-ai-engine.mjs` 执行，自动委托本地 tsx 运行直连模式
    const res = spawnSync(
      process.execPath,
      [path.join(projectRoot, 'node_modules', '.bin', 'tsx'), __filename, '--direct'],
      {
        cwd: projectRoot,
        stdio: 'inherit',
        env: { ...process.env, TSX_ACTIVE: '1' },
      }
    );
    process.exit(res.status ?? 1);
  }

  await runDirectMode();
}

main().catch((err) => {
  console.error('❌ verify-ai-engine 失败：', err);
  process.exit(1);
});
