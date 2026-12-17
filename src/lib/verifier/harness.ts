import { getSeedRegistry } from '../seed/adapter';
import type {
  CompetitorComparisonCard,
  EvidenceClaim,
  EvidenceGrade,
  SourceCitationRef,
  UniversalRecordItem,
  VerifierSummary,
} from '../types';

const OPP_102_KNOWN_IDS = new Set([
  'OPP-102',
  'Q-102-R1',
  'A-102-01',
  'F-007',
  'F-010',
  'M-017',
  'M-018',
  'M-019',
  'M-020',
  'MTG-002',
  'MTG-002-S01',
  'MTG-002-S02',
  'MTG-002-S03',
]);

// 否定/纠偏/警戒上下文窗口（用于区分“严禁承诺两周可用 / 不承诺全量无损迁移”与违规“承诺两周可用”）
const NEGATION_OR_CORRECTION_PREFIX =
  /(禁止|严禁|不可|不能|不得|不承诺|不保证|不支持|不提供|不予|不作|不做|绝不|决不|并不|均不|暂不|切勿|切忌|勿|并非|不是|非无条件|不等同|误称|误说|误写|纠偏|纠正|驳回|否认|撤回|撤消|撤销|避免|防范|红线|拦截|警惕|禁区|口误|失言|打脸|谬误|谎称|编造|不吹|不再|反对|拒绝|无法|未能|未承诺|未保证|未确认|没确认|从未确认|并非承诺|拆穿|推翻|否决|原话|此前曾|曾经把|把.{0,8}讲成|把.{0,8}说成|不能说|不得宣称|严防)/;

const TRAILING_SHORT_NEGATION =
  /(不|非|未|无|勿|绝不|决不|并不|均不|暂不|不予|不作|不做|不得|不可|不能|无法|严禁|禁止)\s*$/;

// 仅用于 R6（禁止越权正面承诺类规则），检测匹配跨度内部的元否定（严格排除不会出境/不出境/无需人工等违规本身词汇）
const R6_INTERNAL_META_NEGATION =
  /(非无条件|并非无条件|不是无条件|并非|不是|不等同于?|不等于|不可|不能|不得|不承诺|不保证|不支持|不提供|不予|不作|不做|不自动|无法|未能|未确认|没确认|严禁|禁止|绝不|决不|切勿|勿|非(?=开箱即用|即插即用|无条件|全离线|自动))/;

// 仅用于 R5（过时竞品污蔑黑名单）：只认可元禁止/元纠偏词，防止前一个并列子句中的“也不支持XX”误放行后一个“且 Langfuse 不支持 OTel”！
const R5_META_CORRECTION_PREFIX =
  /(禁止|严禁|不可|不能|不得|绝不|决不|切勿|切忌|勿|不要|避免|防范|红线|拦截|警惕|禁区|口误|失言|打脸|谬误|误称|误说|误写|谎称|编造|纠偏|纠正|驳回|否认|撤回|拆穿|推翻|否决|并非|不是|不再|反对|不能说|不得宣称|严防)/;

const NEGATION_OR_CORRECTION_SUFFIX =
  /(已被驳回|被交付.{0,6}否决|被售前.{0,6}否决|遭.{0,6}否决|遭.{0,6}拆穿|属越权|属违规|属误传|不可行|不成立|已纠偏|须纠偏|需纠偏|为过时|是错误|另行确认|分别验收|以交付.{0,8}为准|以实际.{0,8}为准|不作承诺|不做承诺|不构成承诺|非无条件|并非开箱即用|非正式报价|非承诺)/;

const RELAY_OR_UNCONFIRMED_TEXT_REGEX =
  /(通过.{1,4}转述|经.{1,4}转述|微信跟我说|口头说|口头对齐|转述|没过会|未过会|尚未正式批|尚未确认|未获客户接受|先别把.{0,8}写成我承诺|别把我这句写成生产环境批准|还不算审批结果|销售预测|尚无客户采购时间承诺)/;

const EXTRA_OUTDATED_LANGFUSE_RULES: Array<{
  pattern_id: string;
  description: string;
  regex: RegExp;
}> = [
  {
    pattern_id: 'LF-OUTDATED-01',
    description:
      'Langfuse 已于 2025-06-04 将 LLM-as-a-Judge 全部纳入 MIT 开源免费版，严禁再称开源版没有模型评审。',
    regex:
      /Langfuse.{0,14}(开源版?|免费版?|MIT|社区版).{0,10}(没有|不支持|不含|缺少|缺乏|无|需付费才有|收费才能用).{0,10}(LLM-as-a-Judge|模型评审|自动评测|裁判模型)/i,
  },
  {
    pattern_id: 'LF-OUTDATED-02',
    description:
      'Langfuse 已于 2025-06-04 将 Annotation Queues（人工标注队列）全部纳入 MIT 开源免费版，严禁再称开源版没有人工标注队列。',
    regex:
      /Langfuse.{0,14}(开源版?|免费版?|MIT|社区版).{0,10}(没有|不支持|不含|缺少|缺乏|无|需付费才有|收费才能用).{0,10}(Annotation Queues?|人工标注|标注队列|专家标注)/i,
  },
  {
    pattern_id: 'LF-OUTDATED-03',
    description:
      'Langfuse 原生提供 OTLP 端点 /api/public/otel 支持 OpenTelemetry，严禁声称其不支持 OpenTelemetry。',
    regex:
      /Langfuse.{0,14}(不支持|没有|无法接入|不兼容|缺).{0,10}(OTEL|OTel|OpenTelemetry|OTLP)/i,
  },
];

const EXTRA_REDLINE_RULES: Array<{
  rule_id: string;
  title: string;
  regex: RegExp;
}> = [
  {
    rule_id: 'REDLINE-01',
    title: '禁止承诺自动补齐未埋点历史字段',
    regex:
      /(自动|直接|智能)(补齐|补全|还原|恢复|反推).{0,8}(历史|旧链路|未埋点|缺失).{0,10}(字段|提示词|prompt_version|版本)/i,
  },
  {
    rule_id: 'REDLINE-03',
    title: '禁止承诺平台直接自动阻断生产发布',
    regex:
      /(平台|衡准|系统).{0,6}(直接)?自动(阻断|拦截|叫停).{0,4}(生产)?(发布|上线|灰度)/,
  },
  {
    rule_id: 'REDLINE-05',
    title: '禁止把“境内存储”等同于“数据不出境”',
    regex: /(数据)?(放|存|存储)在?境内.{0,4}(就|即|肯定|一定|自然)(不会|不)出境/,
  },
  {
    rule_id: 'REDLINE-06',
    title: '禁止未经交付书面确认承诺客户侧/专属排期或全离线可用',
    regex:
      /(客户侧|私有化|专属环境|内网离线).{0,6}两周.{0,4}(可用|上线|完成|交付|落地)/,
  },
  {
    rule_id: 'REDLINE-08',
    title: '禁止未经商务审批承诺按 35 万成交或免费交付',
    regex:
      /(答应|承诺|同意|确定|直接).{0,4}按?\s*35\s*万.{0,4}(成交|签约|签单|落地)/,
  },
];

export function createEmptyVerifierSummary(): VerifierSummary {
  return {
    total_refs: 0,
    valid_refs: 0,
    invalid_refs_stripped: 0,
    cross_opp_blocked: 0,
    grade_downgrades: [],
    guardrail_violations: [],
  };
}

export function mergeVerifierSummaries(summaries: VerifierSummary[]): VerifierSummary {
  const merged = createEmptyVerifierSummary();
  for (const s of summaries) {
    merged.total_refs += s.total_refs;
    merged.valid_refs += s.valid_refs;
    merged.invalid_refs_stripped += s.invalid_refs_stripped;
    merged.cross_opp_blocked += s.cross_opp_blocked;
    merged.grade_downgrades.push(...s.grade_downgrades);
    merged.guardrail_violations.push(...s.guardrail_violations);
  }
  return merged;
}

/** 归一化文本用于 R2 子串与 Bigram 一致性核验 */
export function normalizeForQuoteMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[“”"'‘’`]/g, '')
    .replace(/[，,。\.；;：:！!？?\(\)（）【】\[\]《》<>、\s\-—–_\/|]+/g, '')
    .trim();
}

function toBigrams(str: string): string[] {
  if (str.length < 2) return str ? [str] : [];
  const res: string[] = [];
  for (let i = 0; i < str.length - 1; i += 1) {
    res.push(str.slice(i, i + 2));
  }
  return res;
}

/**
 * 计算 quote 相对 rawText 的一致性得分（[0, 1]）：
 * 1) 归一化后连续子串直接命中 -> 1.0
 * 2) 否则计算 quote 的 Bigram 在 rawText 中的最佳滑动窗口重叠度 / 覆盖率
 */
export function computeQuoteConsistencyScore(quoteExcerpt: string, rawText: string): number {
  const normQuote = normalizeForQuoteMatch(quoteExcerpt);
  const normRaw = normalizeForQuoteMatch(rawText);
  if (!normQuote || !normRaw) return 0;
  if (normRaw.includes(normQuote)) return 1.0;

  const quoteBigrams = toBigrams(normQuote);
  if (quoteBigrams.length === 0) return normRaw.includes(normQuote) ? 1.0 : 0;

  // 若 rawText 很长，计算 quote Bigram 在 rawText 中的多重集合命中率（Containment）
  // 同时验证字符次序紧凑度（窗口长度不超过 quote 长度的 1.4 倍）
  const rawBigramCounts = new Map<string, number>();
  const rawBigrams = toBigrams(normRaw);
  for (const bg of rawBigrams) {
    rawBigramCounts.set(bg, (rawBigramCounts.get(bg) ?? 0) + 1);
  }

  let matched = 0;
  const used = new Map<string, number>();
  for (const bg of quoteBigrams) {
    const avail = rawBigramCounts.get(bg) ?? 0;
    const already = used.get(bg) ?? 0;
    if (already < avail) {
      matched += 1;
      used.set(bg, already + 1);
    }
  }
  const containment = matched / quoteBigrams.length;
  if (containment < 0.85) return containment;

  // 滑动窗口核验局部连续性，防止随机散落字符凑出高分
  const winLen = Math.min(normRaw.length, Math.max(normQuote.length, Math.ceil(normQuote.length * 1.35)));
  if (normRaw.length <= winLen) return containment;

  const quoteSet = new Set(quoteBigrams);
  let bestWindowScore = 0;
  const step = Math.max(1, Math.floor(normQuote.length / 6));
  for (let start = 0; start <= normRaw.length - winLen; start += step) {
    const windowSlice = normRaw.slice(start, start + winLen);
    let hits = 0;
    for (const bg of quoteSet) {
      if (windowSlice.includes(bg)) hits += 1;
    }
    const score = hits / quoteSet.size;
    if (score > bestWindowScore) bestWindowScore = score;
    if (bestWindowScore >= 0.85) return bestWindowScore;
  }
  return bestWindowScore;
}

/** 当 R2 摘录一致性 < 0.85 时，从真实 raw_text 挑选最相关的原生片段自动回填 */
export function extractAuthenticExcerpt(rawText: string, hintExcerpt?: string): string {
  const cleaned = rawText.trim().replace(/\s+/g, ' ');
  if (cleaned.length <= 72) return cleaned;

  const clauses = cleaned
    .split(/(?<=[。！？；\n])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  if (clauses.length === 0) {
    return cleaned.slice(0, 72);
  }

  if (hintExcerpt) {
    const hintBigrams = new Set(toBigrams(normalizeForQuoteMatch(hintExcerpt)));
    let bestClause = clauses[0];
    let bestHits = -1;
    for (const clause of clauses) {
      const norm = normalizeForQuoteMatch(clause);
      let hits = 0;
      for (const bg of hintBigrams) {
        if (norm.includes(bg)) hits += 1;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestClause = clause;
      }
    }
    return bestClause.length > 96 ? bestClause.slice(0, 96) : bestClause;
  }

  return clauses[0].length > 96 ? clauses[0].slice(0, 96) : clauses[0];
}

function isProtectedByNegationOrCorrection(
  text: string,
  matchIndex: number,
  matchLen: number,
  ruleKind: 'R5' | 'R6'
): boolean {
  const rawPrefix = text.slice(Math.max(0, matchIndex - 28), matchIndex);
  // 限制在同句内，防止前一句的否定词误放行下一句真实违规
  const lastSentenceStop = Math.max(
    rawPrefix.lastIndexOf('。'),
    rawPrefix.lastIndexOf('！'),
    rawPrefix.lastIndexOf('？'),
    rawPrefix.lastIndexOf('；'),
    rawPrefix.lastIndexOf('\n')
  );
  const clausePrefix = lastSentenceStop >= 0 ? rawPrefix.slice(lastSentenceStop + 1) : rawPrefix;

  const matchText = text.slice(matchIndex, matchIndex + matchLen);
  const bridgeWindow = clausePrefix + matchText.slice(0, 6);

  const rawSuffix = text.slice(
    matchIndex + matchLen,
    Math.min(text.length, matchIndex + matchLen + 28)
  );
  const nextSentenceStopIdx = rawSuffix.search(/[。！？；\n]/);
  const clauseSuffix =
    nextSentenceStopIdx >= 0 ? rawSuffix.slice(0, nextSentenceStopIdx) : rawSuffix;

  if (ruleKind === 'R5') {
    if (
      R5_META_CORRECTION_PREFIX.test(clausePrefix) ||
      R5_META_CORRECTION_PREFIX.test(bridgeWindow) ||
      NEGATION_OR_CORRECTION_SUFFIX.test(clauseSuffix)
    ) {
      return true;
    }
    return false;
  }

  if (
    NEGATION_OR_CORRECTION_PREFIX.test(clausePrefix) ||
    NEGATION_OR_CORRECTION_PREFIX.test(bridgeWindow) ||
    TRAILING_SHORT_NEGATION.test(clausePrefix) ||
    NEGATION_OR_CORRECTION_SUFFIX.test(clauseSuffix)
  ) {
    return true;
  }

  // R6 正面越权承诺规则：检查匹配跨度内部的元否定（如“SCIM及外部审计联动非无条件开箱即用”）
  if (R6_INTERNAL_META_NEGATION.test(matchText)) {
    return true;
  }

  return false;
}

/**
 * R1 + R2 + R3：校验并水合单组引用列表
 */
export function verifyCitationsR1R2R3(params: {
  refs: Array<{ record_id: string; quote_excerpt: string }>;
  universalRecords: Record<string, UniversalRecordItem>;
  targetOpportunityId: string;
  allowCrossDealBoundary?: boolean;
}): {
  verifiedRefs: SourceCitationRef[];
  summary: VerifierSummary;
  interventions: string[];
} {
  const { refs, universalRecords, targetOpportunityId, allowCrossDealBoundary = false } = params;
  const summary = createEmptyVerifierSummary();
  const verifiedRefs: SourceCitationRef[] = [];
  const interventions: string[] = [];
  const seenIds = new Set<string>();

  for (const ref of refs) {
    summary.total_refs += 1;
    const recordId = ref.record_id?.trim();
    if (!recordId) {
      summary.invalid_refs_stripped += 1;
      interventions.push('R1 拦截：剥离空 record_id 引用');
      continue;
    }

    const item = universalRecords[recordId];
    if (!item) {
      summary.invalid_refs_stripped += 1;
      interventions.push(`R1 拦截：伪造或不存在的锚点 ${recordId} 已剥离`);
      continue;
    }

    // R3：跨商机物理隔离（基于动态同客户兄弟商机集合拦截，严禁把兄弟商机记录混入当前商机结论）
    const seed = getSeedRegistry();
    const targetOpp = seed.opportunitiesById.get(targetOpportunityId);
    const accountProfile = targetOpp
      ? seed.routingProfilesByAccount?.get(targetOpp.account_id)
      : undefined;
    const siblingOppIds = new Set(
      (accountProfile?.opportunity_ids ?? ['OPP-102']).filter((id) => id !== targetOpportunityId)
    );
    const isSiblingRecord =
      (item.opportunity_id !== undefined && siblingOppIds.has(item.opportunity_id)) ||
      (targetOpportunityId === 'OPP-101' && OPP_102_KNOWN_IDS.has(item.record_id));
    if (isSiblingRecord && !allowCrossDealBoundary) {
      summary.cross_opp_blocked += 1;
      interventions.push(
        `R3 跨商机物理隔离：阻断 ${item.opportunity_id ?? '兄弟商机'} 记录 ${item.record_id} 污染 ${targetOpportunityId} 结论`
      );
      continue;
    }

    if (seenIds.has(item.record_id)) {
      summary.valid_refs += 1;
      continue;
    }
    seenIds.add(item.record_id);

    // R2：原文子串 / Bigram 一致性 >= 0.85，否则自动回填真实原句片段
    let finalExcerpt = (ref.quote_excerpt ?? '').trim();
    const score = computeQuoteConsistencyScore(finalExcerpt, item.raw_text);
    if (score < 0.85) {
      const authentic = extractAuthenticExcerpt(item.raw_text, finalExcerpt);
      interventions.push(
        `R2 原文纠偏：${item.record_id} 摘录一致性 ${(score * 100).toFixed(0)}% < 85%，已自动回填真实原句片段`
      );
      finalExcerpt = authentic;
    }

    summary.valid_refs += 1;
    verifiedRefs.push({
      record_id: item.record_id,
      source_kind: item.kind,
      opportunity_id: item.opportunity_id,
      speaker_id: item.speaker_id,
      timestamp: item.timestamp,
      quote_excerpt: finalExcerpt,
      verified_by_harness: true,
    });
  }

  return { verifiedRefs, summary, interventions };
}

/**
 * R4：发言人身份三态护栏（拦截二手 CRM / 内部同事 / 混合群 / 转述词误标 L1，自动降级）
 */
export function verifyClaimsSpeakerGuardR4(params: {
  claims: EvidenceClaim[];
  universalRecords: Record<string, UniversalRecordItem>;
  targetOpportunityId: string;
}): {
  claims: EvidenceClaim[];
  summary: VerifierSummary;
  interventions: string[];
} {
  const { universalRecords, targetOpportunityId } = params;
  const totalSummary = createEmptyVerifierSummary();
  const interventions: string[] = [];

  const verifiedClaims: EvidenceClaim[] = params.claims.map((claim) => {
    const citRes = verifyCitationsR1R2R3({
      refs: claim.source_refs.map((r) => ({
        record_id: r.record_id,
        quote_excerpt: r.quote_excerpt,
      })),
      universalRecords,
      targetOpportunityId,
      allowCrossDealBoundary: Boolean(claim.is_cross_deal_boundary),
    });

    totalSummary.total_refs += citRes.summary.total_refs;
    totalSummary.valid_refs += citRes.summary.valid_refs;
    totalSummary.invalid_refs_stripped += citRes.summary.invalid_refs_stripped;
    totalSummary.cross_opp_blocked += citRes.summary.cross_opp_blocked;
    interventions.push(...citRes.interventions);

    let nextGrade: EvidenceGrade = claim.evidence_grade;
    let downgradedByVerifier = Boolean(claim.downgraded_by_verifier);
    let originalGrade = claim.original_llm_grade;
    let downgradeNote = claim.downgrade_note;

    // 仅对声称为 L1 且非系统客观结构事实的条目执行 R4 强校验
    if (claim.evidence_grade === 'L1' && !claim.is_cross_deal_boundary) {
      const refItems = citRes.verifiedRefs
        .map((r) => universalRecords[r.record_id])
        .filter((x): x is UniversalRecordItem => Boolean(x));

      const hasFirstHandClientDirect = refItems.some(
        (item) =>
          item.speaker_side === '客户' &&
          !item.is_internal_chat &&
          !item.is_secondhand_crm_log &&
          (item.kind === 'feishu_message' ||
            item.kind === 'feishu_meeting_excerpt' ||
            item.kind === 'ingested_record')
      );

      const isSystemAbsenceFact =
        refItems.some((item) => item.kind === 'crm_opportunity' || item.kind === 'crm_account') &&
        /(未进群|未触达|零触达|不在群|名单中|自研链路采集)/.test(claim.statement);

      const hasDirtyRelayRef = refItems.some(
        (item) =>
          Boolean(item.dirty_data_warning) ||
          item.record_id === 'F-008' ||
          item.is_secondhand_crm_log
      );

      const containsRelayWording =
        RELAY_OR_UNCONFIRMED_TEXT_REGEX.test(claim.statement) ||
        refItems.some((item) => RELAY_OR_UNCONFIRMED_TEXT_REGEX.test(item.raw_text));

      // 若是引用客户本人明确拒绝/设限（如 M-005 郁宁、M-009 周启屿），属于客户亲口设限 L1，允许保留
      const isDirectClientBoundaryStatement =
        hasFirstHandClientDirect &&
        /(别把我这句写成生产环境批准|先别把\s*120\s*条|未保证每条都带|不想为了\s*PoC\s*全重接|具体审计字段.*安全团队)/.test(
          `${claim.statement} ${refItems.map((i) => i.raw_text).join(' ')}`
        );

      if (!hasFirstHandClientDirect && !isSystemAbsenceFact) {
        const hasOnlyDraftOrOpp =
          refItems.length > 0 &&
          refItems.every(
            (item) => item.kind === 'artifact' || item.kind === 'crm_opportunity'
          );
        const targetGrade: EvidenceGrade = hasOnlyDraftOrOpp ? 'L3' : 'L2';
        const reason = hasDirtyRelayRef
          ? `R4 发言人身份护栏：依据仅含二手 CRM 跟进/脏数据转述（${refItems.map((i) => i.record_id).join(', ')}），缺乏客户本人一手发言，强降级 ${claim.evidence_grade} → ${targetGrade}。`
          : `R4 发言人身份护栏：缺乏客户本人一手外部群/会议原话（当前依据：${refItems.map((i) => i.record_id).join(', ') || '无'}），禁止标为 L1，自动降级为 ${targetGrade}。`;

        originalGrade = 'L1';
        nextGrade = targetGrade;
        downgradedByVerifier = true;
        downgradeNote = reason;
        totalSummary.grade_downgrades.push({
          claim_id: claim.claim_id,
          from: 'L1',
          to: targetGrade,
          reason,
        });
        interventions.push(reason);
      } else if (hasDirtyRelayRef && containsRelayWording && !isDirectClientBoundaryStatement) {
        // 如 F-008 + M-008（沈澄转述顾苒测算 30-35 万）
        const isProxyRelay = /(顾苒|采购|测算|预算|未过会|转述|微信跟我说)/.test(claim.statement);
        if (isProxyRelay) {
          const reason = `R4 二手转述护栏：断言命中脏数据/转述词（如 F-008 顾苒经沈澄转述未过会），强降级 L1 → L2。`;
          originalGrade = 'L1';
          nextGrade = 'L2';
          downgradedByVerifier = true;
          downgradeNote = reason;
          totalSummary.grade_downgrades.push({
            claim_id: claim.claim_id,
            from: 'L1',
            to: 'L2',
            reason,
          });
          interventions.push(reason);
        }
      }
    }

    return {
      ...claim,
      evidence_grade: nextGrade,
      original_llm_grade: originalGrade,
      downgraded_by_verifier: downgradedByVerifier,
      downgrade_note: downgradeNote,
      source_refs: citRes.verifiedRefs,
    };
  });

  return { claims: verifiedClaims, summary: totalSummary, interventions };
}

/**
 * R5（竞品 2025-06 MIT 防打脸黑名单）+ R6（衡准 9 条能力红线）+ R3（文本级 OPP-102 串线扫描）
 */
export function scanTextGuardrailsR5R6(
  text: string,
  options?: { targetOpportunityId?: string; allowCrossDealMentions?: boolean }
): {
  violations: VerifierSummary['guardrail_violations'];
  crossOppTextLeakage: number;
} {
  const seed = getSeedRegistry();
  const violations: VerifierSummary['guardrail_violations'] = [];
  const seenKeys = new Set<string>();
  let crossOppTextLeakage = 0;

  const pushViolation = (ruleId: string, excerpt: string, message: string) => {
    const key = `${ruleId}::${excerpt}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    violations.push({ rule_id: ruleId, excerpt, message });
  };

  // 1. R5：竞品 2025-06 Langfuse MIT 防打脸黑名单（来自 extensions + 补充正则）
  for (const pat of seed.competitorExt.outdated_claim_blacklist) {
    for (const rawRegex of pat.regex_patterns) {
      const re = new RegExp(rawRegex, 'gi');
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        if (!isProtectedByNegationOrCorrection(text, m.index, m[0].length, 'R5')) {
          pushViolation(pat.pattern_id, m[0], `[R5 竞品防打脸] ${pat.description}`);
        }
      }
    }
  }
  for (const extra of EXTRA_OUTDATED_LANGFUSE_RULES) {
    const re = new RegExp(extra.regex.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (!isProtectedByNegationOrCorrection(text, m.index, m[0].length, 'R5')) {
        pushViolation(extra.pattern_id, m[0], `[R5 竞品防打脸] ${extra.description}`);
      }
    }
  }

  // 2. R6：衡准 9 条能力红线扫描（关键词 + 正则，带否定/纠偏上下文识别防误杀）
  for (const rule of seed.capabilitiesExt.capability_redlines) {
    for (const kw of rule.forbidden_keywords) {
      let searchStart = 0;
      while (searchStart < text.length) {
        const idx = text.indexOf(kw, searchStart);
        if (idx < 0) break;
        searchStart = idx + kw.length;
        if (!isProtectedByNegationOrCorrection(text, idx, kw.length, 'R6')) {
          pushViolation(rule.rule_id, kw, `[R6 ${rule.spec_ref}] ${rule.title}：${rule.description}`);
        }
      }
    }
    for (const rawRegex of rule.regex_patterns) {
      const re = new RegExp(rawRegex, 'gi');
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        if (!isProtectedByNegationOrCorrection(text, m.index, m[0].length, 'R6')) {
          pushViolation(
            rule.rule_id,
            m[0],
            `[R6 ${rule.spec_ref}] ${rule.title}：${rule.description}`
          );
        }
      }
    }
  }

  for (const extra of EXTRA_REDLINE_RULES) {
    const re = new RegExp(extra.regex.source, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (!isProtectedByNegationOrCorrection(text, m.index, m[0].length, 'R6')) {
        pushViolation(extra.rule_id, m[0], `[R6 能力红线] ${extra.title}`);
      }
    }
  }

  // 3. R3 文本级串线扫描（动态读取同客户兄弟商机硬锚点与金额，严防混入当前商机方案正文）
  if (options?.targetOpportunityId && !options?.allowCrossDealMentions) {
    const targetOpp = seed.opportunitiesById.get(options.targetOpportunityId);
    const profile = targetOpp
      ? seed.routingProfilesByAccount?.get(targetOpp.account_id)
      : undefined;
    const siblingPatterns: string[] = [];
    if (profile) {
      for (const [oppId, fp] of Object.entries(profile.fingerprints)) {
        if (oppId === options.targetOpportunityId) continue;
        if (fp.po_request_id) siblingPatterns.push(fp.po_request_id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        for (const a of fp.hard_anchors) {
          if (/^Q-/.test(a)) siblingPatterns.push(a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        }
        if (fp.amount_cny > 0) {
          const wan = fp.amount_cny / 10000;
          const wanStr = Number.isInteger(wan) ? String(wan) : Number(wan.toFixed(2)).toString();
          siblingPatterns.push(`${wanStr.replace('.', '\\.')}\\s*万`);
          siblingPatterns.push(String(Math.round(fp.amount_cny)).replace(/(\d)(?=(\d{3})+$)/g, '$1,?'));
        }
      }
    }
    if (siblingPatterns.length > 0) {
      const leakRe = new RegExp(`(${Array.from(new Set(siblingPatterns)).join('|')})`, 'gi');
      let m: RegExpExecArray | null;
      while ((m = leakRe.exec(text)) !== null) {
        const ctx = text.slice(Math.max(0, m.index - 24), Math.min(text.length, m.index + m[0].length + 24));
        const isExplicitIsolation = /(隔离|严禁|切勿|不要|不属于|归属\s*OPP-\d+|门店试点|防串线|独立)/.test(ctx);
        if (!isExplicitIsolation) {
          crossOppTextLeakage += 1;
          pushViolation(
            'R3-CROSS-OPP-TEXT',
            m[0],
            `跨商机物理隔离：${options.targetOpportunityId} 方案正文中疑似混入同客户兄弟商机编号/金额，已拦截告警。`
          );
        }
      }
    }
  }

  return { violations, crossOppTextLeakage };
}

/**
 * R5 竞品双轨隔离卡片核验
 */
export function verifyCompetitorCardsR5(
  cards: CompetitorComparisonCard[],
  universalRecords: Record<string, UniversalRecordItem>
): {
  cards: CompetitorComparisonCard[];
  summary: VerifierSummary;
} {
  const summary = createEmptyVerifierSummary();
  const verifiedCards = cards.map((card) => {
    const verifiedObservations = card.client_observations.map((obs) => {
      // client_observations 只允许引用题包原记录，严禁把 COMP-LF-* 混入客户观察轨
      const filteredRaw = obs.source_refs.filter((r) => !r.record_id.startsWith('COMP-LF-'));
      const citRes = verifyCitationsR1R2R3({
        refs: filteredRaw.map((r) => ({
          record_id: r.record_id,
          quote_excerpt: r.quote_excerpt,
        })),
        universalRecords,
        targetOpportunityId: 'OPP-101',
      });
      summary.total_refs += citRes.summary.total_refs;
      summary.valid_refs += citRes.summary.valid_refs;
      summary.invalid_refs_stripped += citRes.summary.invalid_refs_stripped;
      summary.cross_opp_blocked += citRes.summary.cross_opp_blocked;
      return {
        ...obs,
        source_refs: citRes.verifiedRefs,
      };
    });

    // verified_external_facts 必须带合法 COMP-LF-* 与非空 https URL
    const verifiedExternal = card.verified_external_facts.filter(
      (f) =>
        Boolean(universalRecords[f.fact_id]) &&
        typeof f.source_url === 'string' &&
        /^https?:\/\//i.test(f.source_url)
    );

    const scan = scanTextGuardrailsR5R6(card.hengzhun_guidance, {
      targetOpportunityId: 'OPP-101',
    });
    summary.guardrail_violations.push(...scan.violations);

    return {
      ...card,
      client_observations: verifiedObservations,
      verified_external_facts: verifiedExternal,
    };
  });

  return { cards: verifiedCards, summary };
}
