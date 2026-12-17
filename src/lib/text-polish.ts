// 前端统一业务文案清洗器（P2-1 / P1-4 / P1-5 / P1-7）
// 仅作用于展示层文案，绝不篡改原文证据 raw_text 或后端持久化锚点 ID。

const SPEC_CODE_MAP: Record<string, string> = {
  'KB-SPEC-01': '链路采集规范',
  'KB-SPEC-02': '试用排期规范',
  'KB-SPEC-03': '内网离线部署规范',
  'KB-SPEC-04': '接入与字段清单规范',
  'KB-SPEC-05': '评测样本与验收规范',
  'KB-SPEC-06': '安全审计与权限规范',
  'KB-SPEC-07': '报价与商务审批规范',
  'KB-SPEC-08': '数据出境边界规范',
  'KB-SPEC-09': '产品交付边界规范',
};

const ARTIFACT_CODE_MAP: Record<string, string> = {
  'A-101-01': '首轮演示方案',
  'A-101-02': '部署与数据说明',
  'A-101-03': 'PoC 范围草稿',
  'Q-101-R1': '首版报价单',
  'Q-101-R2': '二版报价单',
};

const CN_NUMBER_UNIT_REPLACEMENTS: Array<[RegExp, string]> = [
  [/一百八十天/g, '180 天'],
  [/一百二十条/g, '120 条'],
  [/九十天/g, '90 天'],
  [/六十条/g, '60 条'],
  [/三十条/g, '30 条'],
  [/二十六条/g, '26 条'],
  [/十四天/g, '14 天'],
  [/十二天/g, '12 天'],
  [/十二店/g, '12 店'],
  [/十二家/g, '12 家'],
  [/十天/g, '10 天'],
  [/七天/g, '7 天'],
  [/六天/g, '6 天'],
  [/五天/g, '5 天'],
  [/四天/g, '4 天'],
  [/三天/g, '3 天'],
  [/两天/g, '2 天'],
  [/一天/g, '1 天'],
  [/两名工程师/g, '2 名工程师'],
  [/两名研发/g, '2 名研发'],
  [/两套应用/g, '2 套应用'],
];

const SIGNAL_KEYWORD_RULES: Array<{ test: RegExp; label: string }> = [
  { test: /180\s*天.*审计|审计.*180\s*天|日志留存\s*180/i, label: '180 天审计' },
  { test: /安全审计|对接.*审计/i, label: '安全审计' },
  { test: /内网离线|纯内网|内网部署|离线部署/i, label: '内网离线' },
  { test: /禁止.*托管|取消.*托管|不接受.*托管|不能.*托管/i, label: '取消托管' },
  { test: /私有.*模型|自建.*模型|内网.*模型/i, label: '私有模型' },
  { test: /唐问溪|C-06/i, label: '唐问溪' },
  { test: /沈澄|C-01/i, label: '沈澄' },
  { test: /周启屿|C-02/i, label: '周启屿' },
  { test: /郁宁|C-03/i, label: '郁宁' },
  { test: /顾苒|C-04/i, label: '顾苒' },
  { test: /许行|C-05/i, label: '许行' },
  { test: /傅琳|S-05/i, label: '傅琳' },
  { test: /PR-STORE-19/i, label: 'PR-STORE-19' },
  { test: /PR-TECH-06/i, label: 'PR-TECH-06' },
  { test: /华东\s*12\s*店|12\s*店|门店试点|门店运营/i, label: '华东 12 店' },
  { test: /16\.8\s*万|168,?000/i, label: '16.8 万预算' },
  { test: /区域预算会|12\s*月上旬/i, label: '区域预算会' },
  { test: /60\s*条.*门店|门店.*60\s*条|60\s*条制度/i, label: '60 条门店题' },
  { test: /48\.6\s*万|486,?000/i, label: '48.6 万报价' },
  { test: /30\s*[-–—~]\s*35\s*万/i, label: '30-35 万测算' },
  { test: /OTEL|OpenTelemetry|字段清单/i, label: 'OTEL 字段' },
  { test: /prompt_version|提示词版本/i, label: '提示词版本' },
  { test: /数据不出境|境内存储|数据出境/i, label: '数据出境' },
  { test: /两周可用|两周试用/i, label: '两周排期' },
  { test: /Langfuse/i, label: 'Langfuse' },
  { test: /企业技术部|平台组|总部平台/i, label: '总部平台线' },
  { test: /OPP-102/i, label: 'OPP-102' },
  { test: /OPP-101/i, label: 'OPP-101' },
];

/**
 * 全站展示层业务文案统一清洗器：
 * - 清除 Emoji、【已驳回…】括号前缀、感叹号、机械分隔符「｜等待确认：」
 * - 将正文残留的 KB-SPEC-* / A-101-* / Q-101-* / 底层枚举替换为可读中文名称
 * - 统一常见中文数字为阿拉伯数字
 */
export function polishBusinessText(input?: string | null): string {
  if (!input) return '';
  let text = String(input);

  // 1. 移除 Emoji
  text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '');

  // 2. 移除所有【...】标签前缀
  text = text.replace(/【[^】]{1,28}】\s*/g, '');

  // 3. 清洗底层枚举与系统代码
  text = text
    .replace(/\bCROSS_OPP_GUARD\b/g, '跨商机防串线提醒')
    .replace(/\bDB_USER_EDITED\b/g, '基于你刚才修改的版本')
    .replace(/\bDB_ACTIVE_PLAYBOOK\b/g, '基于当前生效方案')
    .replace(/\bNEEDS_RECONFIRM\b/g, '待重新确认')
    .replace(/\bG_ISO\b/g, '门店线联动')
    .replace(/\bREDLINE-\d+\b/g, '产品能力边界');

  // 4. 替换内部规范编号 KB-SPEC-*
  text = text.replace(/\bKB-SPEC-\d+\b/g, (code) => SPEC_CODE_MAP[code] ?? '产品能力边界规范');

  // 5. 替换物料/报价编号（先剥离括号内的冗余编号说明）
  text = text.replace(/[（(]\s*(?:A-\d{3}-\d{2}|Q-\d{3}-R\d+)(?:\s*升级|\s*更新|\s*草稿|\s*初版)?\s*[）)]/g, '');
  text = text.replace(/\b(?:A-\d{3}-\d{2}|Q-\d{3}-R\d+)\b/g, (code) => {
    if (ARTIFACT_CODE_MAP[code]) return ARTIFACT_CODE_MAP[code];
    return code.startsWith('Q-') ? '报价单' : '方案材料';
  });

  // 6. 移除正文括号内多余的联系人/群聊/消息内部编号如 （C-06）（F-008）（G-02）
  text = text.replace(/[（(]\s*(?:C-\d{2}|S-\d{2}|F-\d{3}|M-\d{3}|G-\d{2}|E-\d{2}|TSK-\d{3}|CHG-\d{3})\s*[）)]/g, '');
  text = text.replace(/CRM\s*纪要\s*F-\d{3}/g, 'CRM 跟进纪要');
  text = text.replace(/CRM\s*跟进\s*F-\d{3}/g, 'CRM 跟进记录');
  text = text.replace(/CRM\s*F-\d{3}/g, 'CRM 跟进记录');
  text = text.replace(/安全\s*C-06/g, '安全负责人唐问溪');
  text = text.replace(/总监\s*C-21/g, '总监易之舟');
  text = text.replace(/傅琳\s*S-05/g, '傅琳');
  text = text.replace(/易之舟\s*C-21/g, '易之舟');
  text = text.replace(/运营总监\s*C-21/g, '运营总监易之舟');
  text = text.replace(/在\s*G-\d{2}\s*群/g, '在客户群');
  text = text.replace(/严防\s*G-02\s*混群串线/g, '严防内部群混群串线');

  // 7. 清洗机械竖线拼接符
  text = text
    .replace(/\s*[｜|]\s*等待确认[:：]?\s*/g, '，待确认：')
    .replace(/\s*[｜|]\s*待确认[:：]?\s*/g, '，待确认：')
    .replace(/\s*[｜|]\s*/g, '；');

  // 8. 统一中文数字为阿拉伯数字
  for (const [pattern, replacement] of CN_NUMBER_UNIT_REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }

  // 9. 移除感叹号（避免情绪化标点，同时保留自然句读）
  text = text
    .replace(/[！!]+\s*(?=[。，；：”’）】)])/g, '')
    .replace(/[！!]+(?=\s*$)/g, '')
    .replace(/[！!]+/g, '。');

  // 10. 清理多余空白与重复标点
  text = text
    .replace(/。。+/g, '。')
    .replace(/，。/g, '。')
    .replace(/；。/g, '。')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  return text;
}

/** 清洗短标题/卡片标题，顺带去掉尾部孤立句号与冒号 */
export function polishHeadline(input?: string | null): string {
  return polishBusinessText(input).replace(/[。；;：:，,]+$/g, '').trim();
}

/**
 * 剥离方案模块标题中的物料编号（如「专属部署数据边界（A-101-01 升级）」→ cleanTitle + extractedRef）
 */
export function stripModuleCodeFromTitle(rawTitle: string): {
  cleanTitle: string;
  extractedRef: string | null;
} {
  let extractedRef: string | null = null;
  const parenMatch = rawTitle.match(/[（(]\s*((?:A-\d{3}-\d{2}|Q-\d{3}-R\d+)[^）)]*)\s*[）)]/);
  if (parenMatch) {
    extractedRef = parenMatch[1].trim();
  } else {
    const inlineMatch = rawTitle.match(/\b(A-\d{3}-\d{2}|Q-\d{3}-R\d+)\b/);
    if (inlineMatch) {
      extractedRef = inlineMatch[1].trim();
    }
  }

  const withoutParens = rawTitle
    .replace(/[（(]\s*(?:A-\d{3}-\d{2}|Q-\d{3}-R\d+)[^）)]*[）)]/g, '')
    .replace(/\b(?:A-\d{3}-\d{2}|Q-\d{3}-R\d+)\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return {
    cleanTitle: polishHeadline(withoutParens) || polishHeadline(rawTitle),
    extractedRef,
  };
}

/**
 * P1-4：确保识别依据标签始终为 2–6 字（最多 8 字）短关键词，杜绝整句撑乱布局。
 */
export function compactSignalLabel(rawSignal: string): string {
  const cleaned = polishHeadline(rawSignal).replace(/^[·•\-—\s]+/, '');
  if (!cleaned) return '';

  // 先尝试精准关键词映射（特别是长句或含核心特征词）
  if (cleaned.length > 8) {
    for (const rule of SIGNAL_KEYWORD_RULES) {
      if (rule.test.test(cleaned)) {
        return rule.label;
      }
    }
  } else {
    // 即使长度 <= 8，如含编号括号也清洗后返回
    return cleaned;
  }

  // 兜底提炼：去除“发言人/要求/明确/提及/归属/命中”等修饰语，截取前 6-7 字
  const stripped = cleaned
    .replace(/^(发言人|客户|明确要求|要求|提及|涉及|命中|包含|识别到|检测到|归属|属于|显示|指向)\s*/g, '')
    .replace(/[，,。；;：:].*$/, '')
    .trim();

  if (stripped.length >= 2 && stripped.length <= 8) {
    return stripped;
  }
  return stripped.slice(0, 7).trim() || cleaned.slice(0, 7).trim();
}

/** 对识别依据数组做规整 + 去重（最多 6 枚短标签） */
export function compactAndDedupeSignals(signals: string[], maxCount = 6): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const sig of signals) {
    const label = compactSignalLabel(sig);
    if (!label) continue;
    const key = label.toLowerCase().replace(/\s+/g, '');
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(label);
    if (result.length >= maxCount) break;
  }
  return result;
}

/**
 * P1-5：为大幅改写（>=35%）生成顶部一句话核心变化摘要。
 */
export function buildRevisionSummary(
  beforeText: string,
  afterText: string,
  reason?: string | null
): string {
  const cleanedReason = polishHeadline(reason);
  if (cleanedReason) {
    const firstClause = cleanedReason.split(/[。；;\n]/)[0]?.trim() ?? cleanedReason;
    if (firstClause.length <= 76) return firstClause;
    return `${firstClause.slice(0, 74).replace(/[，,、：:\s]+$/, '')}…`;
  }

  const cleanAfter = polishHeadline(afterText);
  const firstSentence = cleanAfter.split(/[。；;\n]/)[0]?.trim() ?? cleanAfter;
  if (!firstSentence) return '已按最新客户要求重写本模块内容';
  if (firstSentence.length <= 76) return firstSentence;
  return `${firstSentence.slice(0, 74).replace(/[，,、：:\s]+$/, '')}…`;
}
