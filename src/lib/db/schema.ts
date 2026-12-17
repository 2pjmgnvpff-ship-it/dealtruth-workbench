import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// 1. 工作区实例表（多评审隔离 + 关页重开恢复游标）
export const workspaces = sqliteTable('workspaces', {
  workspace_id: text('workspace_id').primaryKey(),
  active_role: text('active_role').notNull().default('S-01'),
  active_opp_id: text('active_opp_id').notNull().default('OPP-101'),
  last_change_id: text('last_change_id'),
  ui_prefs_json: text('ui_prefs_json'),
  created_at: text('created_at').notNull(),
  updated_at: text('updated_at').notNull(),
});

// 2. 运行时注入新记录表（ING-001+）
export const ingestedRecords = sqliteTable(
  'ingested_records',
  {
    record_id: text('record_id').notNull(),
    workspace_id: text('workspace_id').notNull(),
    routed_opportunity_id: text('routed_opportunity_id'),
    channel_hint: text('channel_hint'),
    speaker_hint: text('speaker_hint'),
    raw_text: text('raw_text').notNull(),
    ingested_at: text('ingested_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.workspace_id, table.record_id] })]
);

// 3. 实证审计包表（Agent 1 产物缓存与真模型重审版本）
export const auditDossiers = sqliteTable(
  'audit_dossiers',
  {
    dossier_id: text('dossier_id').notNull(),
    workspace_id: text('workspace_id').notNull(),
    opportunity_id: text('opportunity_id').notNull(),
    payload_json: text('payload_json').notNull(),
    created_at: text('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.workspace_id, table.dossier_id] })]
);

// 4. 策略与方案版本表（Agent 2 产物 + 人工编辑态 + 变更修订态）
export const playbooks = sqliteTable(
  'playbooks',
  {
    playbook_id: text('playbook_id').notNull(),
    workspace_id: text('workspace_id').notNull(),
    opportunity_id: text('opportunity_id').notNull(),
    version: text('version').notNull(),
    is_current: integer('is_current').notNull().default(1),
    payload_json: text('payload_json').notNull(),
    updated_at: text('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.workspace_id, table.playbook_id] })]
);

// 5. 真实同事协办单表（Gate 2 签发 / 6视角切换操作 / Gate 3 标橙重确认）
export const colleagueTasks = sqliteTable(
  'colleague_tasks',
  {
    task_id: text('task_id').notNull(),
    workspace_id: text('workspace_id').notNull(),
    opportunity_id: text('opportunity_id').notNull(),
    assignee_id: text('assignee_id').notNull(),
    status: text('status').notNull(),
    linked_change_id: text('linked_change_id'),
    payload_json: text('payload_json').notNull(),
    updated_at: text('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspace_id, table.task_id] }),
    index('idx_tasks_ws_assignee').on(table.workspace_id, table.assignee_id, table.status),
  ]
);

// 6. 不可变变更影响台账（Agent 3 产物 CHG-001+，关页重开核心依据）
export const changeEvents = sqliteTable(
  'change_events',
  {
    change_id: text('change_id').notNull(),
    workspace_id: text('workspace_id').notNull(),
    target_opportunity_id: text('target_opportunity_id').notNull(),
    routing_decision: text('routing_decision').notNull(),
    applied_status: text('applied_status').notNull(),
    change_event_created_at: text('change_event_created_at').notNull(),
    impact_reviewed_at: text('impact_reviewed_at'),
    payload_json: text('payload_json').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspace_id, table.change_id] }),
    index('idx_changes_ws_created').on(table.workspace_id, table.change_event_created_at),
  ]
);

// 7. 实事推进与凭据门禁账本（Gate 4）
export const progressionRecords = sqliteTable(
  'progression_records',
  {
    entry_id: text('entry_id').notNull(),
    workspace_id: text('workspace_id').notNull(),
    opportunity_id: text('opportunity_id').notNull(),
    claimed_stage: text('claimed_stage').notNull(),
    verified_stage: text('verified_stage').notNull(),
    progression_proof_type: text('progression_proof_type').notNull(),
    gate_passed: integer('gate_passed').notNull(),
    payload_json: text('payload_json').notNull(),
    recorded_at: text('recorded_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.workspace_id, table.entry_id] })]
);

// 8. Agent 协作可观测轨迹表（Execution Trace）
export const executionTraces = sqliteTable(
  'execution_traces',
  {
    trace_id: text('trace_id').notNull(),
    workspace_id: text('workspace_id').notNull(),
    agent_role: text('agent_role').notNull(),
    execution_mode: text('execution_mode').notNull(),
    status: text('status').notNull(),
    payload_json: text('payload_json').notNull(),
    created_at: text('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspace_id, table.trace_id] }),
    index('idx_traces_ws_created').on(table.workspace_id, table.created_at),
  ]
);

// 9. 工作区原子序列计数器表（防并发请求 ID 碰撞覆盖）
export const workspaceCounters = sqliteTable(
  'workspace_counters',
  {
    workspace_id: text('workspace_id').notNull(),
    prefix: text('prefix').notNull(),
    current_val: integer('current_val').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.workspace_id, table.prefix] })]
);
