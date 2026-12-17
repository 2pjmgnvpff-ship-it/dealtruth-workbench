'use client';

import { create } from 'zustand';
import { polishBusinessText } from '@/lib/text-polish';
import type {
  ActionablePlaybook,
  AgentExecutionTrace,
  AuditDossier,
  ChangeImpactReport,
  ColleagueTask,
  DeliverableId,
  IngestChannelHint,
  LlmRuntimeStatus,
  LlmSettingsConfig,
  PremiseId,
  ProgressionProofType,
  ProgressionRecord,
  TruthStage,
  WorkbenchRole,
  WorkspaceBootstrapPayload,
  WorkspaceClockMode,
} from '@/lib/types';

export type ViewMode = 'L1' | 'L2';
export type L2Tab = 'audit' | 'playbook' | 'changes' | 'tasks' | 'handoff';
export type DevInspectorTab = 'traces' | 'model' | 'snapshot';
export type ClockMode = WorkspaceClockMode;

export interface SelectedCitation {
  recordId: string;
  quoteExcerpt?: string;
  contextLabel?: string;
}

export interface AgentProgressState {
  active: boolean;
  targetKind?: 'audit' | 'playbook' | 'ingest';
  taskTitle: string;
  stageIndex: number; // 1..4
  stageLabel: string;
  detailText?: string;
  startedAt: number;
  cancellable: boolean;
}

export interface ErrorBannerState {
  title: string;
  message: string;
  details?: string;
  showModelSettings?: boolean;
  canOfflineFallback?: boolean;
  lastAction?: 'playbook' | 'ingest' | 'audit';
}

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'warning' | 'error';
  message: string;
  hasUndo?: boolean;
  action?: ToastAction;
  secondaryAction?: ToastAction;
}

export interface LlmTestResult {
  ok: boolean;
  provider?: string;
  model_name?: string;
  latency_ms?: number;
  message?: string;
  error?: string;
}

export interface ChangeDiffDraft {
  acceptedIds: string[];
  editedAfterMap: Record<string, string>;
}

interface UndoApplySnapshot {
  changeId: string;
  modules: Array<{
    module_id: DeliverableId;
    title: string;
    content_md: string;
  }>;
}

const LLM_SETTINGS_SESSION_KEY = 'dt_llm_settings_v1';
const UI_VIEW_STORAGE_PREFIX = 'dt_ui_view_v2:';
const EVIDENCE_DRAWER_PREF_PREFIX = 'dt_evidence_drawer_pref_v4:';
const MODULE_DRAFT_PREFIX = 'dt_draft_module_v1:';
const INGEST_DRAFT_PREFIX = 'dt_draft_ingest_v1:';
const CHANGE_DIFF_DRAFT_PREFIX = 'dt_draft_change_diff_v2:';

function loadEvidenceDrawerPref(wsId: string): boolean | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${EVIDENCE_DRAWER_PREF_PREFIX}${wsId}`);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

function saveEvidenceDrawerPref(wsId: string, open: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${EVIDENCE_DRAWER_PREF_PREFIX}${wsId}`, String(open));
  } catch {
    // ignore
  }
}

let activeAbortController: AbortController | null = null;

function getWorkspaceQueryParam(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  return params.get('ws');
}

function buildApiUrl(path: string): string {
  const ws = getWorkspaceQueryParam();
  if (!ws) return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}ws=${encodeURIComponent(ws)}`;
}

function loadSessionLlmSettings(): LlmSettingsConfig {
  if (typeof window === 'undefined') {
    return {
      provider: 'antigravity-cli',
      agyModel: 'gemini-4-hydrogen-low',
      allowOfflineFallback: false,
    };
  }
  try {
    const raw = window.sessionStorage.getItem(LLM_SETTINGS_SESSION_KEY);
    if (!raw) {
      return {
        provider: 'antigravity-cli',
        agyModel: 'gemini-4-hydrogen-low',
        allowOfflineFallback: false,
      };
    }
    const parsed = JSON.parse(raw) as Partial<LlmSettingsConfig>;
    return {
      provider: parsed.provider === 'openai-compatible' ? 'openai-compatible' : 'antigravity-cli',
      agyModel: parsed.agyModel || 'gemini-4-hydrogen-low',
      baseUrl: parsed.baseUrl || '',
      model: parsed.model || '',
      apiKey: parsed.apiKey || '',
      allowOfflineFallback: Boolean(parsed.allowOfflineFallback),
    };
  } catch {
    return {
      provider: 'antigravity-cli',
      agyModel: 'gemini-4-hydrogen-low',
      allowOfflineFallback: false,
    };
  }
}

function saveSessionLlmSettings(settings: LlmSettingsConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(LLM_SETTINGS_SESSION_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors
  }
}

function buildLlmHeaders(settings: LlmSettingsConfig, acceptSse = false): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Custom-LLM-Provider': settings.provider,
  };
  if (acceptSse) {
    headers.Accept = 'text/event-stream';
  }
  if (settings.provider === 'antigravity-cli') {
    if (settings.agyModel) {
      headers['X-Custom-LLM-Model'] = settings.agyModel;
    }
  } else {
    if (settings.baseUrl?.trim()) {
      headers['X-Custom-LLM-Base-URL'] = settings.baseUrl.trim();
    }
    if (settings.model?.trim()) {
      headers['X-Custom-LLM-Model'] = settings.model.trim();
    }
    if (settings.apiKey?.trim()) {
      headers['X-Custom-LLM-Key'] = settings.apiKey.trim();
    }
  }
  return headers;
}

function persistUiView(wsId: string, viewMode: ViewMode, activeTab: L2Tab) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${UI_VIEW_STORAGE_PREFIX}${wsId}`,
      JSON.stringify({ viewMode, activeTab })
    );
  } catch {
    // ignore
  }
}

function restoreUiView(wsId: string): { viewMode?: ViewMode; activeTab?: L2Tab } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${UI_VIEW_STORAGE_PREFIX}${wsId}`);
    if (!raw) return null;
    return JSON.parse(raw) as { viewMode?: ViewMode; activeTab?: L2Tab };
  } catch {
    return null;
  }
}

export function saveModuleDraft(wsId: string, moduleId: string, content: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${MODULE_DRAFT_PREFIX}${wsId}:${moduleId}`, content);
  } catch {
    // ignore
  }
}

export function loadModuleDraft(wsId: string, moduleId: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(`${MODULE_DRAFT_PREFIX}${wsId}:${moduleId}`);
  } catch {
    return null;
  }
}

export function clearModuleDraft(wsId: string, moduleId: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${MODULE_DRAFT_PREFIX}${wsId}:${moduleId}`);
  } catch {
    // ignore
  }
}

export function saveIngestDraft(
  wsId: string,
  draft: { rawText: string; speakerHint: string; channelHint: string }
) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${INGEST_DRAFT_PREFIX}${wsId}`, JSON.stringify(draft));
  } catch {
    // ignore
  }
}

export function loadIngestDraft(
  wsId: string
): { rawText: string; speakerHint: string; channelHint: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${INGEST_DRAFT_PREFIX}${wsId}`);
    if (!raw) return null;
    return JSON.parse(raw) as { rawText: string; speakerHint: string; channelHint: string };
  } catch {
    return null;
  }
}

export function clearIngestDraft(wsId: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${INGEST_DRAFT_PREFIX}${wsId}`);
  } catch {
    // ignore
  }
}

export function saveChangeDiffDraft(wsId: string, changeId: string, draft: ChangeDiffDraft) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${CHANGE_DIFF_DRAFT_PREFIX}${wsId}:${changeId}`, JSON.stringify(draft));
  } catch {
    // ignore
  }
}

export function loadChangeDiffDraft(wsId: string, changeId: string): ChangeDiffDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${CHANGE_DIFF_DRAFT_PREFIX}${wsId}:${changeId}`);
    if (!raw) return null;
    return JSON.parse(raw) as ChangeDiffDraft;
  } catch {
    return null;
  }
}

export function clearChangeDiffDraft(wsId: string, changeId: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${CHANGE_DIFF_DRAFT_PREFIX}${wsId}:${changeId}`);
  } catch {
    // ignore
  }
}

function mapStageToStepIndex(stage?: string | number, label?: string): number {
  if (typeof stage === 'number' && stage >= 1 && stage <= 4) return stage;
  const combined = `${stage ?? ''} ${label ?? ''}`.toLowerCase();
  if (combined.includes('4') || combined.includes('persist') || combined.includes('落盘') || combined.includes('保存') || combined.includes('事务')) {
    return 4;
  }
  if (combined.includes('3') || combined.includes('verif') || combined.includes('校验') || combined.includes('红线') || combined.includes('锚点')) {
    return 3;
  }
  if (combined.includes('2') || combined.includes('llm') || combined.includes('model') || combined.includes('推理') || combined.includes('生成')) {
    return 2;
  }
  return 1;
}

interface SseStreamOutcome<T> {
  ok: boolean;
  status: number;
  data?: T;
  errorPayload?: { error?: string; hint?: string; troubleshooting_hint?: string; details?: unknown };
}

/** 消费服务端 SSE 阶段流（同时 100% 兼容普通 JSON 响应与 AbortSignal 中止） */
async function postWithSseProgress<T>(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
  onStage: (stepIndex: number, label: string, detail?: string) => void
): Promise<SseStreamOutcome<T>> {
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });

  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('text/event-stream')) {
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, status: res.status, errorPayload: json };
    }
    return { ok: true, status: res.status, data: json as T };
  }

  if (!res.body) {
    return {
      ok: false,
      status: res.status,
      errorPayload: { error: '服务端流式连接为空' },
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: T | undefined;
  let errorPayload: SseStreamOutcome<T>['errorPayload'];

  const processBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === 'stage') {
      const stepIdx = mapStageToStepIndex(
        parsed.stage as string | number | undefined,
        parsed.label as string | undefined
      );
      const stageLabel = typeof parsed.label === 'string' && parsed.label ? parsed.label : '正在处理';
      const detail = typeof parsed.detail === 'string' ? parsed.detail : undefined;
      onStage(stepIdx, stageLabel, detail);
    } else if (eventName === 'result') {
      finalResult = parsed as unknown as T;
    } else if (eventName === 'error') {
      errorPayload = parsed as SseStreamOutcome<T>['errorPayload'];
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let splitIdx = buffer.indexOf('\n\n');
    while (splitIdx !== -1) {
      const block = buffer.slice(0, splitIdx).trim();
      buffer = buffer.slice(splitIdx + 2);
      if (block) processBlock(block);
      splitIdx = buffer.indexOf('\n\n');
    }
  }
  if (buffer.trim()) {
    processBlock(buffer.trim());
  }

  if (errorPayload) {
    return { ok: false, status: 500, errorPayload };
  }
  if (finalResult !== undefined) {
    return { ok: true, status: res.status, data: finalResult };
  }
  return {
    ok: false,
    status: res.status,
    errorPayload: { error: '服务端未返回完整结果，请重试' },
  };
}

interface WorkbenchStore {
  bootstrap: WorkspaceBootstrapPayload | null;
  loadingBootstrap: boolean;
  bootstrapError: string | null;

  viewMode: ViewMode;
  activeTab: L2Tab;
  evidenceDrawerOpen: boolean;
  leftDrawerOpen: boolean;
  clockMode: ClockMode;
  resolvedClaimIds: string[];
  completedMapStepIds: string[];
  selectedCitation: SelectedCitation | null;
  selectedTraceId: string | null;
  selectedChangeId: string | null;

  // L3 Dev Inspector (isolated drawer toggled via Cmd/Ctrl+.)
  devInspectorOpen: boolean;
  devInspectorTab: DevInspectorTab;

  // Banner dismiss state per change_id
  dismissedBannerChangeId: string | null;

  selectedBlockerIds: string[];
  customPlaybookInstruction: string;

  llmSettings: LlmSettingsConfig;
  llmRuntimeStatus: LlmRuntimeStatus | null;

  agentProgress: AgentProgressState | null;
  errorBanner: ErrorBannerState | null;
  toast: ToastMessage | null;
  lastAppliedUndoSnapshot: UndoApplySnapshot | null;

  // Modals & Drawers
  ingestModalOpen: boolean;
  progressionModalOpen: boolean;
  quickAuditOppId: string | null;
  crossDealDrawerOpen: boolean;
  feishuPreviewTaskId: string | null;

  lastIngestPayload: {
    raw_text: string;
    speaker_hint?: string;
    channel_hint?: IngestChannelHint;
  } | null;

  // Actions
  initBootstrap: (options?: { silent?: boolean }) => Promise<void>;
  setViewMode: (mode: ViewMode) => void;
  setActiveTab: (tab: L2Tab) => void;
  setEvidenceDrawerOpen: (open: boolean) => void;
  setLeftDrawerOpen: (open: boolean) => void;
  setClockMode: (mode: ClockMode) => Promise<void>;
  toggleResolvedClaim: (claimId: string) => Promise<void>;
  toggleCompletedMapStep: (stepId: string) => Promise<void>;
  openCitation: (recordId: string, quoteExcerpt?: string, contextLabel?: string) => void;

  setDevInspectorOpen: (open: boolean) => void;
  toggleDevInspector: () => void;
  openDevInspector: (tab?: DevInspectorTab, traceId?: string) => void;
  setDevInspectorTab: (tab: DevInspectorTab) => void;

  dismissRecoveryBanner: (changeId: string) => void;
  setSelectedChangeId: (changeId: string | null) => void;
  toggleBlockerSelection: (blockerId: string) => void;
  setSelectedBlockerIds: (ids: string[]) => void;
  setCustomPlaybookInstruction: (text: string) => void;

  setLlmSettings: (patch: Partial<LlmSettingsConfig>) => void;
  refreshLlmStatus: () => Promise<void>;
  testLlmConnection: (override?: LlmSettingsConfig) => Promise<LlmTestResult>;

  setModalOpen: (
    modal: 'ingestModalOpen' | 'progressionModalOpen' | 'crossDealDrawerOpen',
    open: boolean
  ) => void;
  setQuickAuditOppId: (oppId: string | null) => void;
  setFeishuPreviewTaskId: (taskId: string | null) => void;
  dismissErrorBanner: () => void;
  showToast: (
    type: ToastMessage['type'],
    message: string,
    options?: {
      durationMs?: number;
      hasUndo?: boolean;
      action?: ToastAction;
      secondaryAction?: ToastAction;
    }
  ) => void;
  dismissToast: () => void;
  cancelActiveAgentRun: () => void;

  // Backend mutations
  switchRole: (role: WorkbenchRole) => Promise<void>;
  runEvidenceAudit: (options?: { allowOfflineFallback?: boolean }) => Promise<boolean>;
  runPlaybookOrchestration: (options?: { allowOfflineFallback?: boolean }) => Promise<boolean>;
  savePlaybookModuleEdits: (params: {
    updates?: Array<{
      module_id: DeliverableId;
      title?: string;
      content_md: string;
      depends_on_premises?: PremiseId[];
    }>;
    add_modules?: Array<{
      module_id: DeliverableId;
      title: string;
      content_md: string;
      depends_on_premises: PremiseId[];
    }>;
    silentToast?: boolean;
  }) => Promise<boolean>;
  publishColleagueTasks: (params: {
    opportunity_id?: string;
    publish: boolean;
    tasks: Array<{
      task_id?: string;
      opportunity_id?: string;
      title: string;
      deliverable: string;
      assignee_id: 'S-02' | 'S-03' | 'S-04' | 'S-05';
      due_at: string;
      dependencies: string[];
      linked_module_ids: DeliverableId[];
      depends_on_premises: PremiseId[];
      status?: ColleagueTask['status'];
    }>;
  }) => Promise<boolean>;
  updateColleagueTask: (
    taskId: string,
    patch: {
      status?: ColleagueTask['status'];
      colleague_feedback?: string | null;
      deliverable?: string;
      due_at?: string;
      dependencies?: string[];
      assignee_id?: 'S-02' | 'S-03' | 'S-04' | 'S-05';
    }
  ) => Promise<boolean>;
  runChangeAnalysis: (params: {
    raw_text: string;
    speaker_hint?: string;
    channel_hint?: IngestChannelHint;
    allowOfflineFallback?: boolean;
  }) => Promise<ChangeImpactReport | null>;
  applyChangeImpact: (
    changeId: string,
    params: {
      confirmed_decision?: 'MATCHED_CURRENT' | 'CROSS_OPP_BLOCKED' | 'AMBIGUOUS_NEED_CONFIRM';
      confirmed_target_opp_id?: string;
      accepted_module_ids?: DeliverableId[];
      edited_after_texts?: Record<string, string>;
    }
  ) => Promise<boolean>;
  undoLastChangeApply: () => Promise<boolean>;
  submitProgression: (params: {
    opportunity_id?: string;
    claimed_stage: TruthStage;
    progression_proof_type: ProgressionProofType;
    summary: string;
    proof_ref_id: string;
    po_number_checked?: string | null;
    client_confirmer?: string | null;
  }) => Promise<{
    ok: boolean;
    record?: ProgressionRecord;
    gate_passed?: boolean;
    downgraded?: boolean;
    downgrade_reason?: string | null;
    error?: string;
  }>;
  resetWorkspace: () => Promise<boolean>;
  importWorkspaceSnapshot: (snapshotJson: unknown) => Promise<{ ok: boolean; error?: string }>;
}

export const useWorkbenchStore = create<WorkbenchStore>((set, get) => ({
  bootstrap: null,
  loadingBootstrap: true,
  bootstrapError: null,

  viewMode: 'L1',
  activeTab: 'audit',
  evidenceDrawerOpen: false,
  leftDrawerOpen: false,
  clockMode: 'demo',
  resolvedClaimIds: [],
  completedMapStepIds: [],
  selectedCitation: {
    recordId: 'M-012',
    quoteExcerpt: '我没确认过客户侧两周。两周是拿到获批样本、标准托管环境可用时的试用窗口估算',
    contextLabel: '会前口径纠偏依据',
  },
  selectedTraceId: null,
  selectedChangeId: null,

  devInspectorOpen: false,
  devInspectorTab: 'traces',
  dismissedBannerChangeId: null,

  selectedBlockerIds: ['BLK-01', 'BLK-02', 'BLK-03'],
  customPlaybookInstruction: '',

  llmSettings: loadSessionLlmSettings(),
  llmRuntimeStatus: null,

  agentProgress: null,
  errorBanner: null,
  toast: null,
  lastAppliedUndoSnapshot: null,

  ingestModalOpen: false,
  progressionModalOpen: false,
  quickAuditOppId: null,
  crossDealDrawerOpen: false,
  feishuPreviewTaskId: null,

  lastIngestPayload: null,

  showToast: (type, message, options) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const hasUndo = Boolean(options?.hasUndo);
    set({
      toast: {
        id,
        type,
        message: polishBusinessText(message),
        hasUndo,
        action: options?.action,
        secondaryAction: options?.secondaryAction,
      },
    });
    const duration = options?.durationMs ?? (hasUndo ? 8000 : 5000);
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        if (get().toast?.id === id) {
          set({ toast: null });
        }
      }, duration);
    }
  },

  dismissToast: () => set({ toast: null }),
  dismissErrorBanner: () => set({ errorBanner: null }),

  cancelActiveAgentRun: () => {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    set({ agentProgress: null });
    get().showToast('info', '已取消本次分析运行，已有数据保持不变');
  },

  setModalOpen: (modal, open) => set({ [modal]: open } as Partial<WorkbenchStore>),
  setQuickAuditOppId: (oppId) => set({ quickAuditOppId: oppId }),
  setFeishuPreviewTaskId: (taskId) => set({ feishuPreviewTaskId: taskId }),

  setViewMode: (mode) => {
    const wsId = get().bootstrap?.workspace.workspace_id;
    const activeTab = get().activeTab;
    const currentToast = get().toast;
    if (wsId) persistUiView(wsId, mode, activeTab);
    set({
      viewMode: mode,
      leftDrawerOpen: false,
      ...(currentToast && !currentToast.hasUndo ? { toast: null } : {}),
    });
  },

  setActiveTab: (tab) => {
    const curr = get().bootstrap;
    const wsId = curr?.workspace.workspace_id;
    const viewMode = get().viewMode;
    const currentToast = get().toast;
    const toastReset = currentToast && !currentToast.hasUndo ? { toast: null } : {};
    if (wsId) persistUiView(wsId, viewMode, tab);

    // 根治 BUG-2：从 30 秒交接切换至其他业务 Tab 时，自动平滑脱离 HANDOFF 角色锁死态
    if (tab !== 'handoff' && curr?.workspace.active_role === 'HANDOFF') {
      set({
        activeTab: tab,
        leftDrawerOpen: false,
        ...toastReset,
        bootstrap: {
          ...curr,
          workspace: { ...curr.workspace, active_role: 'S-01' },
        },
      });
      void fetch(buildApiUrl('/api/workspace/prefs'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active_role: 'S-01' }),
      }).catch(() => {});
      return;
    }

    set({ activeTab: tab, leftDrawerOpen: false, ...toastReset });
  },

  setEvidenceDrawerOpen: (open) => {
    const wsId = get().bootstrap?.workspace.workspace_id;
    if (wsId) saveEvidenceDrawerPref(wsId, open);
    set({ evidenceDrawerOpen: open });
  },

  setLeftDrawerOpen: (open) => set({ leftDrawerOpen: open }),

  setClockMode: async (mode) => {
    set({ clockMode: mode });
    try {
      const res = await fetch(buildApiUrl('/api/workspace/prefs'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clock_mode: mode }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const curr = get().bootstrap;
        if (curr && data.workspace) {
          set({
            clockMode: data.workspace.clock_mode ?? mode,
            bootstrap: {
              ...curr,
              workspace: data.workspace,
              workspace_now_iso: data.workspace_now_iso ?? curr.workspace_now_iso,
            },
          });
        }
      }
    } catch {
      // keep optimistic UI
    }
    get().showToast(
      'info',
      mode === 'demo' ? '已切回演示时钟（基准日 11-18）' : '已切换为真实系统时钟'
    );
  },

  toggleResolvedClaim: async (claimId) => {
    const curr = get().resolvedClaimIds;
    const next = curr.includes(claimId)
      ? curr.filter((id) => id !== claimId)
      : [...curr, claimId];
    set({ resolvedClaimIds: next });
    try {
      const res = await fetch(buildApiUrl('/api/workspace/prefs'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolved_claim_ids: next }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const latest = get().bootstrap;
        if (latest && data.workspace) {
          set({
            resolvedClaimIds: data.workspace.resolved_claim_ids ?? next,
            bootstrap: { ...latest, workspace: data.workspace },
          });
        }
      }
    } catch {
      // keep optimistic UI
    }
  },

  toggleCompletedMapStep: async (stepId) => {
    const curr = get().completedMapStepIds;
    const next = curr.includes(stepId)
      ? curr.filter((id) => id !== stepId)
      : [...curr, stepId];
    set({ completedMapStepIds: next });
    try {
      const res = await fetch(buildApiUrl('/api/workspace/prefs'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ completed_map_step_ids: next }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const latest = get().bootstrap;
        if (latest && data.workspace) {
          set({
            completedMapStepIds: data.workspace.completed_map_step_ids ?? next,
            bootstrap: { ...latest, workspace: data.workspace },
          });
        }
      }
    } catch {
      // keep optimistic UI
    }
  },

  openCitation: (recordId, quoteExcerpt, contextLabel) => {
    set({
      selectedCitation: { recordId, quoteExcerpt, contextLabel },
      evidenceDrawerOpen: true,
    });
  },

  setDevInspectorOpen: (open) => set({ devInspectorOpen: open }),
  toggleDevInspector: () => set((s) => ({ devInspectorOpen: !s.devInspectorOpen })),
  openDevInspector: (tab = 'traces', traceId) =>
    set((s) => ({
      devInspectorOpen: true,
      devInspectorTab: tab,
      selectedTraceId: traceId ?? s.selectedTraceId,
    })),
  setDevInspectorTab: (tab) => set({ devInspectorTab: tab }),

  dismissRecoveryBanner: (changeId) => set({ dismissedBannerChangeId: changeId }),
  setSelectedChangeId: (changeId) => set({ selectedChangeId: changeId }),

  toggleBlockerSelection: (blockerId) => {
    const curr = get().selectedBlockerIds;
    const next = curr.includes(blockerId)
      ? curr.filter((id) => id !== blockerId)
      : [...curr, blockerId];
    set({ selectedBlockerIds: next });
  },

  setSelectedBlockerIds: (ids) => set({ selectedBlockerIds: ids }),
  setCustomPlaybookInstruction: (text) => set({ customPlaybookInstruction: text }),

  setLlmSettings: (patch) => {
    const next = { ...get().llmSettings, ...patch };
    saveSessionLlmSettings(next);
    set({ llmSettings: next });
  },

  initBootstrap: async (options) => {
    if (!options?.silent) {
      set({ loadingBootstrap: true, bootstrapError: null });
    }
    try {
      const res = await fetch(buildApiUrl('/api/workspace/bootstrap'), {
        cache: 'no-store',
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as WorkspaceBootstrapPayload;
      const wsId = data.workspace.workspace_id;
      const savedView = restoreUiView(wsId);

      let nextViewMode: ViewMode = savedView?.viewMode ?? 'L1';
      let nextActiveTab: L2Tab = savedView?.activeTab ?? 'audit';

      if (data.workspace.active_role === 'HANDOFF' && !savedView) {
        nextViewMode = 'L2';
        nextActiveTab = 'handoff';
      } else if (!savedView && data.recovery_banner && !data.recovery_banner.all_resolved) {
        nextViewMode = 'L2';
        nextActiveTab = 'changes';
      } else if (!savedView && (data.current_playbook || data.change_events.length > 0)) {
        nextViewMode = 'L2';
        nextActiveTab = data.change_events.length > 0 ? 'changes' : 'playbook';
      }

      const defaultBlockers =
        data.active_dossier.blockers
          .filter((b) => b.severity === 'P0')
          .map((b) => b.blocker_id) || [];

      const existingSelected = get().selectedBlockerIds;
      const validBlockerIds = new Set(data.active_dossier.blockers.map((b) => b.blocker_id));
      const nextBlockers =
        existingSelected.filter((id) => validBlockerIds.has(id)).length > 0
          ? existingSelected.filter((id) => validBlockerIds.has(id))
          : defaultBlockers;

      const latestChangeId =
        data.workspace.last_change_id || data.change_events[0]?.change_id || null;

      const currentSettings = get().llmSettings;
      const syncedSettings: LlmSettingsConfig = {
        ...currentSettings,
        agyModel:
          currentSettings.agyModel || data.llm_status.agyDefaultModel || 'gemini-4-hydrogen-low',
      };

      const savedDrawerPref = !options?.silent ? loadEvidenceDrawerPref(wsId) : null;
      const nextClockMode: ClockMode = data.workspace.clock_mode ?? 'demo';
      const nextResolvedClaims = Array.isArray(data.workspace.resolved_claim_ids)
        ? data.workspace.resolved_claim_ids
        : [];
      const nextCompletedMap = Array.isArray(data.workspace.completed_map_step_ids)
        ? data.workspace.completed_map_step_ids
        : [];

      set({
        bootstrap: data,
        loadingBootstrap: false,
        bootstrapError: null,
        llmRuntimeStatus: data.llm_status,
        llmSettings: syncedSettings,
        selectedBlockerIds: nextBlockers,
        selectedChangeId: get().selectedChangeId ?? latestChangeId,
        clockMode: nextClockMode,
        resolvedClaimIds: nextResolvedClaims,
        completedMapStepIds: nextCompletedMap,
        ...(options?.silent
          ? {}
          : {
              viewMode: nextViewMode,
              activeTab: nextActiveTab,
              evidenceDrawerOpen: savedDrawerPref ?? false,
            }),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '加载工作区失败';
      set({ loadingBootstrap: false, bootstrapError: msg });
    }
  },

  refreshLlmStatus: async () => {
    try {
      const res = await fetch(buildApiUrl('/api/llm/status'), { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const status: LlmRuntimeStatus = data.status ?? data;
      if (status && typeof status.agyAvailable === 'boolean') {
        set({ llmRuntimeStatus: status });
      }
    } catch {
      // keep existing status
    }
  },

  testLlmConnection: async (override) => {
    const settings = override ?? get().llmSettings;
    try {
      const res = await fetch(buildApiUrl('/api/llm/test-connection'), {
        method: 'POST',
        headers: buildLlmHeaders(settings),
        body: JSON.stringify({
          provider: settings.provider,
          agyModel: settings.agyModel,
          baseUrl: settings.baseUrl,
          model: settings.model,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        return {
          ok: false,
          provider: data.provider || settings.provider,
          model_name: data.model_name || data.model,
          latency_ms: data.latency_ms,
          error: [
            data.error || data.message || `连通性测试失败 (HTTP ${res.status})`,
            data.troubleshooting_hint || data.hint,
          ]
            .filter(Boolean)
            .join(' — '),
        };
      }
      return {
        ok: true,
        provider: data.provider || settings.provider,
        model_name: data.model_name || data.model || settings.agyModel || settings.model,
        latency_ms: data.latency_ms,
        message: data.message || '模型通道连通正常',
      };
    } catch (err) {
      return {
        ok: false,
        provider: settings.provider,
        error: err instanceof Error ? err.message : '网络请求异常',
      };
    }
  },

  switchRole: async (role) => {
    const prev = get().bootstrap;
    if (!prev) return;

    let nextTab = get().activeTab;
    let nextViewMode = get().viewMode;

    if (role === 'HANDOFF') {
      nextViewMode = 'L2';
      nextTab = 'handoff';
    } else if (role === 'S-02' || role === 'S-03' || role === 'S-04' || role === 'S-05') {
      nextViewMode = 'L2';
      if (nextTab === 'audit' || nextTab === 'handoff') {
        nextTab = 'tasks';
      }
    } else if (role === 'S-01' && nextTab === 'handoff') {
      nextTab = 'audit';
    }

    const wsId = prev.workspace.workspace_id;
    persistUiView(wsId, nextViewMode, nextTab);

    set({
      viewMode: nextViewMode,
      activeTab: nextTab,
      bootstrap: {
        ...prev,
        workspace: { ...prev.workspace, active_role: role },
      },
    });

    try {
      const res = await fetch(buildApiUrl('/api/workspace/prefs'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active_role: role }),
      });
      if (res.ok) {
        const data = await res.json();
        const curr = get().bootstrap;
        if (curr && data.workspace) {
          set({ bootstrap: { ...curr, workspace: data.workspace } });
        }
      }
    } catch {
      // keep optimistic UI
    }
  },

  runEvidenceAudit: async (options) => {
    if (get().agentProgress?.active) {
      get().showToast('info', '当前已有分析任务正在运行，请等待完成或先取消');
      return false;
    }

    const settings = get().llmSettings;
    const allowOfflineFallback =
      options?.allowOfflineFallback ?? settings.allowOfflineFallback ?? false;

    const controller = new AbortController();
    activeAbortController = controller;

    set({
      errorBanner: null,
      agentProgress: {
        active: true,
        targetKind: 'audit',
        taskTitle: '全源证据复核',
        stageIndex: 2,
        stageLabel: '真模型推理',
        detailText: '正在交叉核验全部群聊、会议与跟进记录并复查转述链路...',
        startedAt: Date.now(),
        cancellable: true,
      },
    });

    try {
      const res = await fetch(buildApiUrl('/api/agents/audit'), {
        method: 'POST',
        headers: buildLlmHeaders(settings),
        signal: controller.signal,
        body: JSON.stringify({
          opportunity_id: 'OPP-101',
          forceLiveLlm: true,
          allowOfflineFallback,
        }),
      });
      const data = await res.json().catch(() => ({}));
      activeAbortController = null;

      if (!res.ok) {
        set({
          agentProgress: null,
          errorBanner: {
            title: '全源证据复核未完成',
            message: data.error || `HTTP ${res.status}`,
            details:
              data.troubleshooting_hint ||
              data.hint ||
              (data.details ? JSON.stringify(data.details) : undefined),
            showModelSettings: true,
            canOfflineFallback: true,
            lastAction: 'audit',
          },
        });
        return false;
      }

      const curr = get().bootstrap;
      const nextTrace: AgentExecutionTrace | undefined = data.trace;
      if (curr) {
        const nextDossier: AuditDossier =
          data.dossier ?? data.active_dossier ?? curr.active_dossier;
        set({
          bootstrap: {
            ...curr,
            active_dossier: nextDossier,
            execution_traces: nextTrace
              ? [nextTrace, ...curr.execution_traces.filter((t) => t.trace_id !== nextTrace.trace_id)]
              : curr.execution_traces,
          },
          agentProgress: null,
        });
      } else {
        set({ agentProgress: null });
      }
      await get().initBootstrap({ silent: true });
      get().showToast('success', '全源证据复核已完成，已同步最新核验结论', {
        action: nextTrace
          ? {
              label: '查看执行轨迹',
              onClick: () => get().openDevInspector('traces', nextTrace.trace_id),
            }
          : undefined,
      });
      return true;
    } catch (err) {
      activeAbortController = null;
      if (err instanceof DOMException && err.name === 'AbortError') {
        set({ agentProgress: null });
        return false;
      }
      set({
        agentProgress: null,
        errorBanner: {
          title: '全源证据复核请求中断',
          message: err instanceof Error ? err.message : '请求超时或网络异常',
          showModelSettings: true,
          canOfflineFallback: true,
          lastAction: 'audit',
        },
      });
      return false;
    }
  },

  runPlaybookOrchestration: async (options) => {
    if (get().agentProgress?.active) {
      get().showToast('info', '当前已有分析任务正在运行，请等待完成或先取消');
      return false;
    }

    const { selectedBlockerIds, customPlaybookInstruction, llmSettings } = get();
    if (selectedBlockerIds.length === 0) {
      get().showToast('warning', '请至少勾选 1 项本次聚焦的推进卡点');
      return false;
    }

    const allowOfflineFallback =
      options?.allowOfflineFallback ?? llmSettings.allowOfflineFallback ?? false;

    const controller = new AbortController();
    activeAbortController = controller;

    set({
      errorBanner: null,
      viewMode: 'L2',
      activeTab: 'playbook',
      agentProgress: {
        active: true,
        targetKind: 'playbook',
        taskTitle: '编排推进方案与对客话术',
        stageIndex: 1,
        stageLabel: '防串线路由',
        detailText: '读取已核验商机证据与产品能力边界...',
        startedAt: Date.now(),
        cancellable: true,
      },
    });

    try {
      const outcome = await postWithSseProgress<{
        playbook?: ActionablePlaybook;
        tasks?: ColleagueTask[];
        colleague_tasks?: ColleagueTask[];
        trace?: AgentExecutionTrace;
      }>(
        buildApiUrl('/api/agents/playbook'),
        buildLlmHeaders(llmSettings, true),
        {
          opportunity_id: 'OPP-101',
          selected_blocker_ids: selectedBlockerIds,
          user_custom_instruction: customPlaybookInstruction.trim() || undefined,
          allowOfflineFallback,
        },
        controller.signal,
        (stepIndex, label, detail) => {
          set((s) =>
            s.agentProgress
              ? {
                  agentProgress: {
                    ...s.agentProgress,
                    stageIndex: stepIndex,
                    stageLabel: label,
                    detailText: detail ?? s.agentProgress.detailText,
                  },
                }
              : s
          );
        }
      );

      activeAbortController = null;

      if (!outcome.ok || !outcome.data) {
        const errData = outcome.errorPayload;
        set({
          agentProgress: null,
          errorBanner: {
            title: '推进方案生成未完成（原有数据完整保留）',
            message: errData?.error || `HTTP ${outcome.status}`,
            details:
              errData?.troubleshooting_hint ||
              errData?.hint ||
              (errData?.details ? JSON.stringify(errData.details) : undefined),
            showModelSettings: true,
            canOfflineFallback: true,
            lastAction: 'playbook',
          },
        });
        return false;
      }

      const data = outcome.data;
      const curr = get().bootstrap;
      const trace = data.trace;
      if (curr) {
        const playbook = data.playbook;
        const tasks = data.tasks ?? data.colleague_tasks;
        set({
          bootstrap: {
            ...curr,
            current_playbook: playbook ?? curr.current_playbook,
            playbooks: playbook
              ? [playbook, ...curr.playbooks.filter((p) => p.playbook_id !== playbook.playbook_id)]
              : curr.playbooks,
            colleague_tasks: tasks ?? curr.colleague_tasks,
            execution_traces: trace
              ? [trace, ...curr.execution_traces.filter((t) => t.trace_id !== trace.trace_id)]
              : curr.execution_traces,
          },
          agentProgress: null,
          selectedTraceId: trace?.trace_id ?? get().selectedTraceId,
        });
      } else {
        set({ agentProgress: null });
      }

      await get().initBootstrap({ silent: true });
      get().setActiveTab('playbook');
      // 严禁抢走右侧原文抽屉焦点！只在底部 Toast 提供「查看执行轨迹」入口
      const isFallback = trace?.execution_mode === 'FALLBACK_RULE_ONLY';
      get().showToast(
        isFallback ? 'warning' : 'success',
        isFallback
          ? '已通过离线规则兜底生成推进方案，请在引擎诊断中核查模型连接'
          : `推进方案已生成：含 ${data.playbook?.deliverable_modules?.length ?? 0} 项执行模块、对客纠偏话术与协办草稿`,
        {
          durationMs: 5000,
          action: trace
            ? {
                label: '查看执行轨迹',
                onClick: () => get().openDevInspector('traces', trace.trace_id),
              }
            : undefined,
        }
      );
      return true;
    } catch (err) {
      activeAbortController = null;
      if (err instanceof DOMException && err.name === 'AbortError') {
        set({ agentProgress: null });
        return false;
      }
      set({
        agentProgress: null,
        errorBanner: {
          title: '方案编排请求中断',
          message: err instanceof Error ? err.message : '网络中断或模型超时',
          showModelSettings: true,
          canOfflineFallback: true,
          lastAction: 'playbook',
        },
      });
      return false;
    }
  },

  savePlaybookModuleEdits: async (params) => {
    const curr = get().bootstrap;
    if (!curr) return false;
    try {
      const res = await fetch(buildApiUrl('/api/playbook/modules'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playbook_id: curr.current_playbook?.playbook_id,
          opportunity_id: 'OPP-101',
          updates: params.updates ?? [],
          add_modules: params.add_modules ?? [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        get().showToast('error', data.error || '保存方案修改失败');
        return false;
      }

      const wsId = curr.workspace.workspace_id;
      for (const u of params.updates ?? []) {
        clearModuleDraft(wsId, u.module_id);
      }

      if (data.playbook) {
        const latest = get().bootstrap;
        if (latest) {
          set({
            bootstrap: {
              ...latest,
              current_playbook: data.playbook,
              playbooks: [
                data.playbook,
                ...latest.playbooks.filter((p) => p.playbook_id !== data.playbook.playbook_id),
              ],
            },
          });
        }
      }
      if (!params.silentToast) {
        get().showToast('success', '你的方案修改已保存，后续变更分析将以你的版本为准');
      }
      return true;
    } catch (err) {
      get().showToast('error', err instanceof Error ? err.message : '保存失败');
      return false;
    }
  },

  publishColleagueTasks: async (params) => {
    try {
      const res = await fetch(buildApiUrl('/api/tasks'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          opportunity_id: params.opportunity_id ?? 'OPP-101',
          publish: params.publish,
          tasks: params.tasks,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        get().showToast('error', data.error || '签发协办单失败');
        return false;
      }
      const curr = get().bootstrap;
      if (curr && Array.isArray(data.tasks)) {
        set({
          bootstrap: { ...curr, colleague_tasks: data.tasks },
        });
      }
      get().showToast(
        'success',
        params.publish
          ? `已签发 ${data.upserted?.length ?? params.tasks.length} 份协办单，可预览飞书卡片或切至同事视角查看`
          : '协办单草稿已保存'
      );
      return true;
    } catch (err) {
      get().showToast('error', err instanceof Error ? err.message : '操作失败');
      return false;
    }
  },

  updateColleagueTask: async (taskId, patch) => {
    const actingRole = get().bootstrap?.workspace.active_role ?? 'S-01';
    try {
      const res = await fetch(buildApiUrl(`/api/tasks/${encodeURIComponent(taskId)}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...patch,
          acting_role: actingRole,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        get().showToast('error', data.error || '更新协办单失败');
        return false;
      }
      await get().initBootstrap({ silent: true });
      const taskTitle =
        get().bootstrap?.colleague_tasks.find((t) => t.task_id === taskId)?.title ?? '协办单';
      const statusLabel =
        patch.status === 'CONFIRMED'
          ? '已确认生效并同步回写'
          : patch.status === 'BLOCKED'
            ? '已标记阻塞并通知销售'
            : '已更新';
      get().showToast('success', `${taskTitle} ${statusLabel}`);
      return true;
    } catch (err) {
      get().showToast('error', err instanceof Error ? err.message : '更新失败');
      return false;
    }
  },

  runChangeAnalysis: async (params) => {
    if (get().agentProgress?.active) {
      get().showToast('info', '当前已有分析任务正在运行，请等待完成或先取消');
      return null;
    }

    const { llmSettings } = get();
    const allowOfflineFallback =
      params.allowOfflineFallback ?? llmSettings.allowOfflineFallback ?? false;

    const controller = new AbortController();
    activeAbortController = controller;

    set({
      lastIngestPayload: {
        raw_text: params.raw_text,
        speaker_hint: params.speaker_hint,
        channel_hint: params.channel_hint,
      },
      errorBanner: null,
      ingestModalOpen: false,
      viewMode: 'L2',
      activeTab: 'changes',
      agentProgress: {
        active: true,
        targetKind: 'ingest',
        taskTitle: '分析新沟通记录与变更影响',
        stageIndex: 1,
        stageLabel: '防串线路由',
        detailText: '正在识别归属商机并排查同客户串单风险...',
        startedAt: Date.now(),
        cancellable: true,
      },
    });

    try {
      const outcome = await postWithSseProgress<{
        change_event?: ChangeImpactReport;
        report?: ChangeImpactReport;
        trace?: AgentExecutionTrace;
      }>(
        buildApiUrl('/api/agents/ingest-change'),
        buildLlmHeaders(llmSettings, true),
        {
          opportunity_id: 'OPP-101',
          raw_text: params.raw_text,
          speaker_hint: params.speaker_hint || undefined,
          channel_hint: params.channel_hint || undefined,
          allowOfflineFallback,
        },
        controller.signal,
        (stepIndex, label, detail) => {
          set((s) =>
            s.agentProgress
              ? {
                  agentProgress: {
                    ...s.agentProgress,
                    stageIndex: stepIndex,
                    stageLabel: label,
                    detailText: detail ?? s.agentProgress.detailText,
                  },
                }
              : s
          );
        }
      );

      activeAbortController = null;

      if (!outcome.ok || !outcome.data) {
        const errData = outcome.errorPayload;
        set({
          agentProgress: null,
          errorBanner: {
            title: '新记录影响分析未完成（原方案与账本未受影响）',
            message: errData?.error || `HTTP ${outcome.status}`,
            details:
              errData?.troubleshooting_hint ||
              errData?.hint ||
              (errData?.details ? JSON.stringify(errData.details) : undefined),
            showModelSettings: true,
            canOfflineFallback: true,
            lastAction: 'ingest',
          },
        });
        return null;
      }

      const data = outcome.data;
      const wsId = get().bootstrap?.workspace.workspace_id;
      if (wsId) clearIngestDraft(wsId);

      const report: ChangeImpactReport | undefined = data.change_event ?? data.report;
      const trace: AgentExecutionTrace | undefined = data.trace;

      await get().initBootstrap({ silent: true });
      const latestChangeId =
        report?.change_id ?? get().bootstrap?.change_events[0]?.change_id ?? null;

      set({
        agentProgress: null,
        viewMode: 'L2',
        activeTab: 'changes',
        selectedChangeId: latestChangeId,
        selectedTraceId: trace?.trace_id ?? get().selectedTraceId,
        dismissedBannerChangeId: null,
      });

      const traceAction = trace
        ? {
            label: '查看执行轨迹',
            onClick: () => get().openDevInspector('traces', trace.trace_id),
          }
        : undefined;

      if (report?.routing.decision === 'CROSS_OPP_BLOCKED') {
        get().showToast(
          'warning',
          `已拦截跨商机串线：该记录归属 ${report.routing.target_opportunity_id}，当前商机零污染`,
          { durationMs: 5000, action: traceAction }
        );
      } else {
        get().showToast(
          'success',
          `变更分析完成：${report?.impact_matrix.invalidated.length ?? 0} 项需修订 / ${report?.impact_matrix.still_valid.length ?? 0} 项可沿用`,
          { durationMs: 5000, action: traceAction }
        );
      }

      return report ?? null;
    } catch (err) {
      activeAbortController = null;
      if (err instanceof DOMException && err.name === 'AbortError') {
        set({ agentProgress: null });
        return null;
      }
      set({
        agentProgress: null,
        errorBanner: {
          title: '变更分析请求中断',
          message: err instanceof Error ? err.message : '请求超时或网络异常',
          showModelSettings: true,
          canOfflineFallback: true,
          lastAction: 'ingest',
        },
      });
      return null;
    }
  },

  applyChangeImpact: async (changeId, params) => {
    const curr = get().bootstrap;
    const prevModules =
      curr?.current_playbook?.deliverable_modules.map((m) => ({
        module_id: m.module_id,
        title: m.title,
        content_md: m.content_md,
      })) ?? [];

    try {
      const res = await fetch(buildApiUrl(`/api/changes/${encodeURIComponent(changeId)}/apply`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        get().showToast('error', data.error || '应用变更修订失败');
        return false;
      }

      const wsId = curr?.workspace.workspace_id;
      if (wsId) clearChangeDiffDraft(wsId, changeId);

      await get().initBootstrap({ silent: true });

      const routedSibling =
        data.change_event?.applied_status === 'ROUTED_TO_SIBLING_OPP' ||
        params.confirmed_decision === 'CROSS_OPP_BLOCKED';

      const acceptedCount = params.accepted_module_ids?.length ?? 0;

      if (routedSibling) {
        set({ lastAppliedUndoSnapshot: null });
        get().showToast(
          'success',
          '已安全隔离并转归远岚门店试点（OPP-102），同步派单傅琳跟进',
          {
            durationMs: 5000,
            action: {
              label: '查看门店线待办',
              onClick: () => {
                void get().switchRole('S-05');
              },
            },
          }
        );
      } else if (acceptedCount === 0) {
        set({ lastAppliedUndoSnapshot: null });
        get().showToast(
          'info',
          '已确认审阅本轮变更，完整保留原稿内容未作覆写',
          { durationMs: 5000 }
        );
      } else {
        set({
          lastAppliedUndoSnapshot:
            prevModules.length > 0 ? { changeId, modules: prevModules } : null,
        });
        get().showToast(
          'success',
          `已应用 ${acceptedCount} 项修订并通知受影响同事重新确认`,
          {
            durationMs: 8000,
            hasUndo: true,
            action:
              prevModules.length > 0
                ? {
                    label: '撤销修订',
                    onClick: () => void get().undoLastChangeApply(),
                  }
                : undefined,
            secondaryAction: {
              label: '查看方案',
              onClick: () => get().setActiveTab('playbook'),
            },
          }
        );
      }
      return true;
    } catch (err) {
      get().showToast('error', err instanceof Error ? err.message : '应用变更失败');
      return false;
    }
  },

  undoLastChangeApply: async () => {
    const snap = get().lastAppliedUndoSnapshot;
    if (!snap || snap.modules.length === 0) return false;
    const ok = await get().savePlaybookModuleEdits({
      updates: snap.modules,
      silentToast: true,
    });
    if (ok) {
      set({ lastAppliedUndoSnapshot: null });
      get().showToast('success', '已撤销刚才应用的方案正文修改，恢复至修订前版本');
    }
    return ok;
  },

  submitProgression: async (params) => {
    const role = get().bootstrap?.workspace.active_role ?? 'S-01';
    try {
      const res = await fetch(buildApiUrl('/api/progression'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          opportunity_id: params.opportunity_id ?? 'OPP-101',
          recorded_by_role: role,
          claimed_stage: params.claimed_stage,
          progression_proof_type: params.progression_proof_type,
          summary: params.summary,
          proof_ref_id: params.proof_ref_id,
          po_number_checked: params.po_number_checked ?? null,
          client_confirmer: params.client_confirmer ?? null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data.error || `HTTP ${res.status}` };
      }
      await get().initBootstrap({ silent: true });
      if (data.gate_passed) {
        get().showToast('success', `凭据核验通过，已更新商机阶段至 ${data.record?.verified_stage}`);
      } else {
        get().showToast(
          'warning',
          `凭据尚未满足跳级条件，已按实际依据记为 ${data.record?.verified_stage}`
        );
      }
      return {
        ok: true,
        record: data.record,
        gate_passed: data.gate_passed,
        downgraded: data.downgraded,
        downgrade_reason: data.downgrade_reason,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '登记请求异常' };
    }
  },

  resetWorkspace: async () => {
    try {
      const res = await fetch(buildApiUrl('/api/workspace/reset'), {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        get().showToast('error', data.error || '重置演示环境失败');
        return false;
      }
      const wsId = data.workspace_id || get().bootstrap?.workspace.workspace_id;
      if (wsId && typeof window !== 'undefined') {
        for (const k of Object.keys(window.localStorage)) {
          if (k.includes(wsId)) {
            window.localStorage.removeItem(k);
          }
        }
      }
      if (data.bootstrap) {
        set({
          bootstrap: data.bootstrap,
          selectedChangeId: null,
          selectedTraceId: null,
          activeTab: 'audit',
          evidenceDrawerOpen: false,
          leftDrawerOpen: false,
          clockMode: 'demo',
          resolvedClaimIds: [],
          completedMapStepIds: [],
          errorBanner: null,
          dismissedBannerChangeId: null,
          lastAppliedUndoSnapshot: null,
          devInspectorOpen: false,
          selectedBlockerIds: data.bootstrap.active_dossier.blockers
            .filter((b: { severity: string }) => b.severity === 'P0')
            .map((b: { blocker_id: string }) => b.blocker_id),
        });
      } else {
        await get().initBootstrap({ silent: true });
        set({
          devInspectorOpen: false,
          evidenceDrawerOpen: false,
          leftDrawerOpen: false,
          clockMode: 'demo',
          resolvedClaimIds: [],
          completedMapStepIds: [],
          selectedChangeId: null,
          activeTab: 'audit',
          dismissedBannerChangeId: null,
        });
      }
      get().showToast('success', '演示环境已恢复至 2026-11-18 初始基线');
      return true;
    } catch (err) {
      get().showToast('error', err instanceof Error ? err.message : '重置失败');
      return false;
    }
  },

  importWorkspaceSnapshot: async (snapshotJson) => {
    try {
      const res = await fetch(buildApiUrl('/api/workspace/snapshot'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(snapshotJson),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: data.error || `HTTP ${res.status}` };
      }
      if (data.bootstrap) {
        set({
          bootstrap: data.bootstrap,
          selectedChangeId:
            data.bootstrap.workspace.last_change_id ||
            data.bootstrap.change_events?.[0]?.change_id ||
            null,
          dismissedBannerChangeId: null,
          devInspectorOpen: false,
        });
      } else {
        await get().initBootstrap({ silent: true });
        set({ devInspectorOpen: false });
      }
      get().showToast('success', '工作区快照已校验并完整恢复');
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '导入异常' };
    }
  },
}));
