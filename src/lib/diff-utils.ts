import type { ChangeImpactReport, ChangeInvalidatedItem, UniversalRecordItem } from './types';

// ==================== 1. 与后端 R2 完全一致的标点归一化原文高亮 ====================

const QUOTE_STRIP_REGEX = /[“”"'‘’`]/;
const PUNCT_SPACE_REGEX = /[，,。\.；;：:！!？?\(\)（）【】\[\]《》<>、\s\-—–_\/|]/;

function isIgnoredForQuoteMatch(ch: string): boolean {
  return QUOTE_STRIP_REGEX.test(ch) || PUNCT_SPACE_REGEX.test(ch);
}

/** 与后端 harness.ts normalizeForQuoteMatch 保持 100% 一致的归一化函数 */
export function normalizeForQuoteMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[“”"'‘’`]/g, '')
    .replace(/[，,。\.；;：:！!？?\(\)（）【】\[\]《》<>、\s\-—–_\/|]+/g, '')
    .trim();
}

export interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

/**
 * 在 rawText 中定位 excerpt 的精确区间（与后端 R2 标点/空白归一化口径 100% 同步）。
 * 返回切分后的段落列表，保证只要 R2 校验通过，前端 100% 命中荧光高亮。
 */
export function splitWithNormalizedHighlight(
  rawText: string,
  excerpt?: string | null
): HighlightSegment[] {
  if (!rawText) return [];
  if (!excerpt || excerpt.trim().length < 2) {
    return [{ text: rawText, highlighted: false }];
  }

  const trimmed = excerpt.trim();

  // 1) 精确子串优先命中
  const exactIdx = rawText.indexOf(trimmed);
  if (exactIdx !== -1) {
    return buildSegments(rawText, exactIdx, exactIdx + trimmed.length);
  }

  // 2) 建立归一化字符到原文索引的精确映射表
  const normChars: string[] = [];
  const rawIndices: number[] = [];
  for (let i = 0; i < rawText.length; i += 1) {
    const ch = rawText[i];
    if (!isIgnoredForQuoteMatch(ch)) {
      normChars.push(ch.toLowerCase());
      rawIndices.push(i);
    }
  }
  const normRaw = normChars.join('');
  const normQuote = normalizeForQuoteMatch(trimmed);

  if (!normQuote || !normRaw) {
    return [{ text: rawText, highlighted: false }];
  }

  // 2a) 归一化全串直接命中
  const normIdx = normRaw.indexOf(normQuote);
  if (normIdx !== -1) {
    const startRaw = rawIndices[normIdx];
    const endNormIdx = normIdx + normQuote.length - 1;
    const endRaw = (rawIndices[endNormIdx] ?? rawText.length - 1) + 1;
    return buildSegments(rawText, startRaw, endRaw);
  }

  // 2b) 首尾锚点滑窗命中（应对偶发省略号或轻微增删词）
  if (normQuote.length >= 10) {
    const headProbe = normQuote.slice(0, Math.min(12, Math.floor(normQuote.length * 0.45)));
    const headIdx = normRaw.indexOf(headProbe);
    if (headIdx !== -1) {
      const startRaw = rawIndices[headIdx];
      const approxEndNorm = Math.min(normRaw.length - 1, headIdx + normQuote.length - 1);
      const endRaw = (rawIndices[approxEndNorm] ?? rawText.length - 1) + 1;
      return buildSegments(rawText, startRaw, endRaw);
    }
  }

  // 2c) Bigram 最佳滑动窗口兜底（与 R2 Bigram Containment 一致）
  if (normQuote.length >= 4 && normRaw.length >= 4) {
    const quoteBigrams = new Set<string>();
    for (let i = 0; i < normQuote.length - 1; i += 1) {
      quoteBigrams.add(normQuote.slice(i, i + 2));
    }
    const winLen = Math.min(normRaw.length, Math.max(normQuote.length, Math.ceil(normQuote.length * 1.15)));
    let bestStart = -1;
    let bestHits = 0;
    const step = Math.max(1, Math.floor(normQuote.length / 8));
    for (let s = 0; s <= normRaw.length - winLen; s += step) {
      const slice = normRaw.slice(s, s + winLen);
      let hits = 0;
      for (const bg of quoteBigrams) {
        if (slice.includes(bg)) hits += 1;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestStart = s;
      }
    }
    if (bestStart !== -1 && bestHits / quoteBigrams.size >= 0.55) {
      const startRaw = rawIndices[bestStart];
      const endRaw = (rawIndices[Math.min(normRaw.length - 1, bestStart + winLen - 1)] ?? rawText.length - 1) + 1;
      return buildSegments(rawText, startRaw, endRaw);
    }
  }

  return [{ text: rawText, highlighted: false }];
}

function buildSegments(rawText: string, start: number, end: number): HighlightSegment[] {
  const segs: HighlightSegment[] = [];
  if (start > 0) segs.push({ text: rawText.slice(0, start), highlighted: false });
  if (end > start) segs.push({ text: rawText.slice(start, end), highlighted: true });
  if (end < rawText.length) segs.push({ text: rawText.slice(end), highlighted: false });
  return segs;
}

// ==================== 2. 中文词/句级单栏内联逐字 Diff 算法 ====================

export type DiffOpType = 'equal' | 'delete' | 'insert';

export interface InlineDiffToken {
  type: DiffOpType;
  text: string;
}

/**
 * 面向中英混排业务文本的轻量分词器：
 * - 英文词/代码编号（如 PR-TECH-06, OTEL, 180天, 48.6万）保持完整词元
 * - 中文按字切分以获得高精度逐字增删对比，随后相邻同类型 diff 片段会自动合并为自然短语
 */
function tokenizeForBusinessDiff(text: string): string[] {
  const regex = /([A-Za-z0-9]+(?:[-_.\/][A-Za-z0-9]+)*|\d+(?:\.\d+)?%?|\s+|[\u4e00-\u9fff]|[^\sA-Za-z0-9\u4e00-\u9fff])/g;
  const matches = text.match(regex);
  return matches ?? [];
}

/**
 * 基于 LCS（含公共前后缀裁剪防超长退化）计算内联逐字 Diff，并自动合并连续同类段。
 */
export function computeInlineWordDiff(beforeText: string, afterText: string): InlineDiffToken[] {
  if (beforeText === afterText) {
    return beforeText ? [{ type: 'equal', text: beforeText }] : [];
  }
  if (!beforeText) {
    return afterText ? [{ type: 'insert', text: afterText }] : [];
  }
  if (!afterText) {
    return [{ type: 'delete', text: beforeText }];
  }

  const a = tokenizeForBusinessDiff(beforeText);
  const b = tokenizeForBusinessDiff(afterText);

  // 裁剪公共前缀和公共后缀以显著减小 DP 规模
  let prefixLen = 0;
  const minLen = Math.min(a.length, b.length);
  while (prefixLen < minLen && a[prefixLen] === b[prefixLen]) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    a[a.length - 1 - suffixLen] === b[b.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const midA = a.slice(prefixLen, a.length - suffixLen);
  const midB = b.slice(prefixLen, b.length - suffixLen);

  const rawTokens: InlineDiffToken[] = [];
  if (prefixLen > 0) {
    rawTokens.push({ type: 'equal', text: a.slice(0, prefixLen).join('') });
  }

  // 安全阈值保护：极端超长文本降级为按句切分 LCS
  const MAX_CELLS = 180_000;
  if (midA.length * midB.length > MAX_CELLS) {
    const sentA = midA.join('').split(/(?<=[。！？；\n])/).filter(Boolean);
    const sentB = midB.join('').split(/(?<=[。！？；\n])/).filter(Boolean);
    rawTokens.push(...runLcsDiff(sentA, sentB));
  } else {
    rawTokens.push(...runLcsDiff(midA, midB));
  }

  if (suffixLen > 0) {
    rawTokens.push({ type: 'equal', text: a.slice(a.length - suffixLen).join('') });
  }

  return mergeAdjacentDiffTokens(rawTokens);
}

function runLcsDiff(a: string[], b: string[]): InlineDiffToken[] {
  const m = a.length;
  const n = b.length;
  if (m === 0 && n === 0) return [];
  if (m === 0) return [{ type: 'insert', text: b.join('') }];
  if (n === 0) return [{ type: 'delete', text: a.join('') }];

  const width = n + 1;
  const dp = new Uint16Array((m + 1) * width);

  for (let i = m - 1; i >= 0; i -= 1) {
    const rowOff = i * width;
    const nextRowOff = (i + 1) * width;
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[rowOff + j] = dp[nextRowOff + j + 1] + 1;
      } else {
        const down = dp[nextRowOff + j];
        const right = dp[rowOff + j + 1];
        dp[rowOff + j] = down >= right ? down : right;
      }
    }
  }

  const out: InlineDiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ type: 'equal', text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      out.push({ type: 'delete', text: a[i] });
      i += 1;
    } else {
      out.push({ type: 'insert', text: b[j] });
      j += 1;
    }
  }
  while (i < m) {
    out.push({ type: 'delete', text: a[i] });
    i += 1;
  }
  while (j < n) {
    out.push({ type: 'insert', text: b[j] });
    j += 1;
  }
  return out;
}

function mergeAdjacentDiffTokens(tokens: InlineDiffToken[]): InlineDiffToken[] {
  const merged: InlineDiffToken[] = [];
  for (const tok of tokens) {
    if (!tok.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.type === tok.type) {
      prev.text += tok.text;
    } else {
      merged.push({ ...tok });
    }
  }
  return merged;
}

export function getDiffChangeStats(tokens: InlineDiffToken[]): {
  addedChars: number;
  removedChars: number;
  hasChanges: boolean;
} {
  let addedChars = 0;
  let removedChars = 0;
  for (const t of tokens) {
    if (t.type === 'insert') addedChars += t.text.trim().length;
    if (t.type === 'delete') removedChars += t.text.trim().length;
  }
  return { addedChars, removedChars, hasChanges: addedChars > 0 || removedChars > 0 };
}

/**
 * P1-5：计算前后文本的改动比例（增删字符总和占前后文本总长度之比，范围 0 ~ 1）。
 * 当 >= 0.35（35%）时视为大幅改写，默认切至「修订全文 + 查看原文」模式，避免逐字 Diff 碎裂。
 */
export function computeChangeRatio(beforeText: string, afterText: string): number {
  const cleanBefore = beforeText.replace(/\s+/g, '');
  const cleanAfter = afterText.replace(/\s+/g, '');
  if (cleanBefore === cleanAfter) return 0;
  const totalLen = cleanBefore.length + cleanAfter.length;
  if (totalLen === 0) return 0;

  const tokens = computeInlineWordDiff(beforeText, afterText);
  let changed = 0;
  for (const tok of tokens) {
    if (tok.type === 'insert' || tok.type === 'delete') {
      changed += tok.text.replace(/\s+/g, '').length;
    }
  }
  return Math.min(1, changed / totalLen);
}

export function isMajorRewrite(
  beforeText: string,
  afterText: string,
  threshold = 0.35
): boolean {
  return computeChangeRatio(beforeText, afterText) >= threshold;
}

// ==================== 3. 业务安全辅助与字段隔离封装 ====================

/** 判断变更项的旧稿是否源自用户手工编辑（避免业务组件直接出现底层枚举字面量） */
export function isUserEditedDiffSource(item: ChangeInvalidatedItem): boolean {
  return item.before_text_source === 'DB_USER_EDITED';
}

/** 读取未立项波及清单（保持业务视图语义洁净） */
export function getUnplannedImpactAlerts(change: ChangeImpactReport) {
  return change.impact_matrix.unplanned_risk_alerts ?? [];
}

function stripTrailingLabelPunctuation(text: string): string {
  return text.replace(/[｜|·\-—、，,\s]+$/g, '').trim();
}

/** 格式化前端人话引文短标（优先保留清晰区分度并避免尾部孤立分隔符） */
export function getReadableCitationLabel(
  record: (UniversalRecordItem & { display_label?: string }) | undefined,
  recordId: string
): string {
  if (!record) return recordId;

  // 衡准能力边界条目：始终展示清晰短标题，避免 5 枚全部显示相同「衡准能力边界」
  if (record.kind === 'hengzhun_spec') {
    const shortTitle = record.title
      ? stripTrailingLabelPunctuation(
          record.title.replace(/^\d+\.\s*/, '').split(/[、与及和]/)[0].slice(0, 8)
        )
      : '';
    return shortTitle ? `能力 · ${shortTitle}` : `能力边界 · ${recordId}`;
  }

  // 衡准客户案例：从「CS-01｜澄海云服把...」精准提取客户简称，避免裸露内部编号
  if (record.kind === 'hengzhun_case') {
    if (record.title) {
      const parts = record.title.split(/[｜|]/).map((s) => s.trim()).filter(Boolean);
      if (parts.length >= 2) {
        const clientShort = parts[1].slice(0, 6);
        return `案例 · ${clientShort}`;
      }
      return `案例 · ${stripTrailingLabelPunctuation(record.title.slice(0, 10))}`;
    }
    return `客户案例`;
  }

  if (record.display_label && record.display_label.trim()) {
    const cleaned = stripTrailingLabelPunctuation(record.display_label.trim());
    if (cleaned) return cleaned;
  }

  const shortDate = record.timestamp ? record.timestamp.replace('T', ' ').slice(5, 10) : '';
  if (record.kind === 'verified_competitor') {
    return record.title
      ? stripTrailingLabelPunctuation(record.title.slice(0, 12))
      : '官方竞品核实';
  }
  if (record.kind === 'artifact') {
    return record.title
      ? stripTrailingLabelPunctuation(record.title.slice(0, 14))
      : `附件 ${recordId}`;
  }
  if (record.speaker_name) {
    const suffix = record.is_secondhand_crm_log
      ? '(转述)'
      : record.kind === 'feishu_meeting_excerpt'
        ? ' · 会议'
        : '';
    return shortDate
      ? `${record.speaker_name}${suffix} · ${shortDate}`
      : `${record.speaker_name}${suffix}`;
  }
  return record.title ? stripTrailingLabelPunctuation(record.title.slice(0, 14)) : recordId;
}

/** 将任意日期/时间字符串提取为 HTML `<input type="date">` 合法值 YYYY-MM-DD */
export function toDateInputValue(rawDueAt?: string | null): string {
  if (!rawDueAt) return '2026-11-19';
  const m = rawDueAt.match(/(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const shortM = rawDueAt.match(/(\d{1,2})-(\d{1,2})/);
  if (shortM) {
    return `2026-${shortM[1].padStart(2, '0')}-${shortM[2].padStart(2, '0')}`;
  }
  return '2026-11-19';
}

/** 对防串线信号做前端兜底去重（防空白/大小写重复与碎片冗余，最多 6 条） */
export function dedupeDisplaySignals(signals: string[]): string[] {
  const cleaned = signals
    .map((s) => s.trim())
    .filter(Boolean);
  const seenNorm = new Set<string>();
  const unique: string[] = [];
  for (const s of cleaned) {
    const norm = s.toLowerCase().replace(/\s+/g, '');
    if (seenNorm.has(norm)) continue;
    seenNorm.add(norm);
    unique.push(s);
  }
  // 剔除被更长信号完全包含的纯数字/短碎片
  const filtered = unique.filter((s, idx) => {
    const normS = s.toLowerCase().replace(/\s+/g, '');
    return !unique.some((other, oIdx) => {
      if (idx === oIdx) return false;
      const normO = other.toLowerCase().replace(/\s+/g, '');
      return normO.length > normS.length && normO.includes(normS);
    });
  });
  return filtered.slice(0, 6);
}

/** 清洗历史或后端文案中的内部枚举名与 Emoji，保证业务主界面始终呈自然中文 */
export function cleanBusinessCopy(text: string): string {
  return text
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\bCROSS_OPP_GUARD\b/g, '跨商机防串线提醒')
    .replace(/\bDB_USER_EDITED\b/g, '基于你刚才修改的版本')
    .replace(/\bDB_ACTIVE_PLAYBOOK\b/g, '基于当前生效方案')
    .replace(/\bNEEDS_RECONFIRM\b/g, '需重新确认')
    .replace(/\bG_ISO\b/g, '门店线联动')
    .replace(/\bREDLINE-\d+\b/g, '产品能力边界')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

