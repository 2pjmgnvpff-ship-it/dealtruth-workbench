import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildDynamicAccountRoutingProfile,
} from '../dependency-graph';
import type {
  Contact,
  CustomerContact,
  DerivedChat,
  DerivedFollowup,
  DynamicAccountRoutingProfile,
  HengzhunCapabilitiesExtension,
  InternalColleague,
  PresetStressScenariosExtension,
  RawSeedAccount,
  RawSeedArtifact,
  RawSeedData,
  RawSeedMeeting,
  RawSeedMessage,
  RawSeedOpportunity,
  RecordLink,
  SeedRegistry,
  StakeholderCoverageItem,
  StakeholderEngagementStatus,
  UniversalRecordItem,
  VerifiedCompetitorExtension,
} from '../types';
import { buildOpp101BaselineDossier, buildPortfolioSummaries } from './baseline-audit';

export { buildDynamicAccountRoutingProfile };

function formatShortMonthDay(iso?: string): string {
  if (!iso) return '';
  const m = /(\d{2})-(\d{2})/.exec(iso.slice(5, 10));
  return m ? `${m[1]}-${m[2]}` : '';
}

function shortenMeetingKind(title: string): string {
  if (title.includes('评审')) return '评审会';
  if (title.includes('复盘')) return '复盘会';
  if (title.includes('对齐')) return '对齐会';
  if (title.includes('沟通')) return '沟通会';
  if (title.includes('演示')) return '演示会';
  if (title.includes('启动')) return '启动会';
  return '会议';
}

function extractRelayedSpeakerName(note: string): string | null {
  const m = /([\u4e00-\u9fa5]{2,3})通过[\u4e00-\u9fa5]{2,3}转述/.exec(note);
  return m?.[1] ?? null;
}

function resolveDataDir(): string {
  const cwdCandidate = path.join(process.cwd(), 'src', 'data');
  if (fs.existsSync(path.join(cwdCandidate, 'seed-raw.json'))) {
    return cwdCandidate;
  }
  // Fallback when invoked from nested scripts or unusual working directories
  const relativeCandidate = path.resolve(__dirname, '../../data');
  if (fs.existsSync(path.join(relativeCandidate, 'seed-raw.json'))) {
    return relativeCandidate;
  }
  throw new Error(
    `[SeedDataAdapter] Could not locate src/data/seed-raw.json (tried ${cwdCandidate} and ${relativeCandidate})`
  );
}

export function isCustomerContact(contact: Contact): contact is CustomerContact {
  return contact.side === '客户';
}

export function isInternalColleague(contact: Contact): contact is InternalColleague {
  return contact.side === '衡准';
}

function detectRelayedParticipantWarning(
  note: string,
  participantIds: string[],
  contactsById: Map<string, Contact>
): { warning: string | null; relayedContactIds: Set<string> } {
  const relayedContactIds = new Set<string>();
  const warnings: string[] = [];

  // 精确捕捉 “XX通过YY转述” 脏数据暗坑（如 F-008：顾苒通过沈澄转述，但 participant_ids 却写入了 C-04）
  const relayRegex = /([\u4e00-\u9fa5]{2,3})通过([\u4e00-\u9fa5]{2,3})转述/g;
  let match: RegExpExecArray | null;
  while ((match = relayRegex.exec(note)) !== null) {
    const [, sourceName, relayName] = match;
    for (const pid of participantIds) {
      const c = contactsById.get(pid);
      if (c && c.name === sourceName) {
        relayedContactIds.add(pid);
        warnings.push(
          `口径核验提示：${sourceName}系通过${relayName}二手转述，并未直接参会，不可仅凭本条 CRM 跟进判为客户亲口确认。`
        );
      }
    }
  }

  return {
    warning: warnings.length > 0 ? warnings.join(' ') : null,
    relayedContactIds,
  };
}

let cachedRegistry: SeedRegistry | null = null;

export function getSeedRegistry(): SeedRegistry {
  if (cachedRegistry) return cachedRegistry;

  const dataDir = resolveDataDir();
  const seedRawPath = path.join(dataDir, 'seed-raw.json');
  const seedRawBytes = fs.readFileSync(seedRawPath);
  const seedFingerprintSha256 = crypto.createHash('sha256').update(seedRawBytes).digest('hex');

  const raw = JSON.parse(seedRawBytes.toString('utf-8')) as RawSeedData;
  const capabilitiesExt = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'extensions', 'hengzhun-capabilities.json'), 'utf-8')
  ) as HengzhunCapabilitiesExtension;
  const competitorExt = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'extensions', 'verified-competitor-facts.json'), 'utf-8')
  ) as VerifiedCompetitorExtension;
  const stressScenariosExt = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'extensions', 'presetted-stress-scenarios.json'), 'utf-8')
  ) as PresetStressScenariosExtension;

  // ==================== 坑 1：判别联合联系人 + Map 索引（兼容 C-08/C-09 空号） ====================
  const accountsById = new Map<string, RawSeedAccount>();
  for (const acc of raw.accounts) accountsById.set(acc.account_id, acc);

  const contactsById = new Map<string, Contact>();
  const contactsNameById = new Map<string, string>();
  const internalColleagues: InternalColleague[] = [];
  const customerContacts: CustomerContact[] = [];

  for (const c of raw.contacts) {
    contactsById.set(c.contact_id, c);
    contactsNameById.set(c.contact_id, c.name);
    if (isInternalColleague(c)) {
      internalColleagues.push(c);
    } else {
      customerContacts.push(c);
    }
  }

  const opportunitiesById = new Map<string, RawSeedOpportunity>();
  for (const opp of raw.opportunities) opportunitiesById.set(opp.opportunity_id, opp);

  const artifactsById = new Map<string, RawSeedArtifact>();
  for (const art of raw.artifacts) artifactsById.set(art.artifact_id, art);

  // ==================== 坑 3：G-02 跨商机混合群防御 ====================
  const chatsById = new Map<string, DerivedChat>();
  for (const ch of raw.feishu_chats) {
    const isMultiOpp = ch.opportunity_ids.length > 1;
    const isInternal =
      ch.chat_name.includes('内部') ||
      ch.participant_ids.every((pid) => {
        const contact = contactsById.get(pid);
        return contact ? contact.side === '衡准' : false;
      });
    chatsById.set(ch.chat_id, {
      ...ch,
      is_multi_opp_chat: isMultiOpp,
      is_internal_chat: isInternal,
    });
  }

  const messagesById = new Map<string, RawSeedMessage>();
  for (const msg of raw.feishu_messages) messagesById.set(msg.message_id, msg);

  const meetingsById = new Map<string, RawSeedMeeting>();
  for (const mtg of raw.feishu_meetings) meetingsById.set(mtg.meeting_id, mtg);

  // ==================== 坑 5：sales_followups 二手标注 + 转述脏数据识别 + 独立 recordLinks ====================
  const followupsById = new Map<string, DerivedFollowup>();
  const relayedContactsByFollowup = new Map<string, Set<string>>();
  const recordLinks: RecordLink[] = [];

  for (const f of raw.sales_followups) {
    const { warning, relayedContactIds } = detectRelayedParticipantWarning(
      f.note,
      f.participant_ids,
      contactsById
    );
    relayedContactsByFollowup.set(f.followup_id, relayedContactIds);

    let hasRetroactive = false;
    for (const mid of f.source_feishu_message_ids ?? []) {
      recordLinks.push({ from_id: f.followup_id, to_id: mid, link_type: 'source_message' });
    }
    for (const mid of f.related_feishu_message_ids ?? []) {
      const m = messagesById.get(mid);
      const isRetro = Boolean(m && new Date(m.sent_at).getTime() > new Date(f.recorded_at).getTime());
      if (isRetro) hasRetroactive = true;
      recordLinks.push({
        from_id: f.followup_id,
        to_id: mid,
        link_type: 'related_message',
        is_retroactive: isRetro,
      });
    }
    for (const mtgId of f.related_feishu_meeting_ids ?? []) {
      recordLinks.push({ from_id: f.followup_id, to_id: mtgId, link_type: 'related_meeting' });
    }
    for (const aid of f.artifact_ids ?? []) {
      recordLinks.push({ from_id: f.followup_id, to_id: aid, link_type: 'artifact_ref' });
    }

    followupsById.set(f.followup_id, {
      ...f,
      is_secondhand_crm_log: true,
      relayed_participant_warning: warning,
      has_retroactive_message_link: hasRetroactive,
    });
  }

  for (const mtg of raw.feishu_meetings) {
    for (const fid of mtg.related_followup_ids ?? []) {
      recordLinks.push({ from_id: mtg.meeting_id, to_id: fid, link_type: 'related_followup' });
    }
    for (const aid of mtg.related_artifact_ids ?? []) {
      recordLinks.push({ from_id: mtg.meeting_id, to_id: aid, link_type: 'artifact_ref' });
    }
  }

  // ==================== 坑 4：StakeholderCoverageIndex（点亮 C-06 / C-07 / C-21 盲区与 C-04 转述） ====================
  const stakeholderCoverageByOpp = new Map<string, StakeholderCoverageItem[]>();

  for (const opp of raw.opportunities) {
    const oppId = opp.opportunity_id;
    const candidateIds = new Set<string>(opp.primary_contact_ids);
    for (const c of customerContacts) {
      if (c.opportunity_roles.some((r) => r.opportunity_id === oppId)) {
        candidateIds.add(c.contact_id);
      }
    }

    const oppMessages = raw.feishu_messages.filter((m) => m.opportunity_id === oppId);
    const oppMeetings = raw.feishu_meetings.filter((m) => m.opportunity_id === oppId);
    const oppFollowups = raw.sales_followups.filter((f) => f.opportunity_id === oppId);
    const oppChats = Array.from(chatsById.values()).filter((ch) =>
      ch.opportunity_ids.includes(oppId)
    );

    const coverageItems: StakeholderCoverageItem[] = [];
    for (const cid of candidateIds) {
      const contact = contactsById.get(cid);
      if (!contact || !isCustomerContact(contact)) continue;

      const roleEntry = contact.opportunity_roles.find((r) => r.opportunity_id === oppId);
      const roleNote = roleEntry?.role_note ?? '商机主要联系人';
      const allOppIds = contact.opportunity_roles.map((r) => r.opportunity_id);
      const isCrossDeal = allOppIds.length > 1;

      const messageCount = oppMessages.filter((m) => m.author_id === cid).length;
      const meetingCount = oppMeetings.filter(
        (mtg) =>
          mtg.participant_ids.includes(cid) ||
          mtg.transcript_excerpt.some((ex) => ex.speaker_id === cid)
      ).length;

      let directFollowupCount = 0;
      let relayedFollowupCount = 0;
      for (const f of oppFollowups) {
        if (!f.participant_ids.includes(cid)) continue;
        const relayedSet = relayedContactsByFollowup.get(f.followup_id);
        if (relayedSet?.has(cid)) {
          relayedFollowupCount += 1;
        } else {
          directFollowupCount += 1;
        }
      }

      const inChatIds = oppChats
        .filter((ch) => ch.participant_ids.includes(cid))
        .map((ch) => ch.chat_id);

      let engagementStatus: StakeholderEngagementStatus;
      if (messageCount > 0 || meetingCount > 0 || directFollowupCount > 0) {
        engagementStatus = 'ACTIVE';
      } else if (relayedFollowupCount > 0) {
        engagementStatus = 'RELAYED_ONLY';
      } else {
        engagementStatus = 'GHOST_UNREACHED';
      }

      let warning: string | null = null;
      if (engagementStatus === 'GHOST_UNREACHED') {
        warning =
          inChatIds.length > 0
            ? `虽在群聊 ${inChatIds.join('/')} 名单中，但零发言、零会议、零直接跟进（挂名未触达盲区）`
            : '从未进群、从未参会、零触达盲区';
      } else if (engagementStatus === 'RELAYED_ONLY') {
        warning = '从未与衡准直接开会或群内发言，仅通过中间人二手转述';
      } else if (!opp.primary_contact_ids.includes(cid) && isCrossDeal) {
        warning = `跨商机联系人（未在 ${oppId} 主联系人表，主战场在 ${allOppIds.filter((id) => id !== oppId).join('/')}）`;
      }

      coverageItems.push({
        contact_id: cid,
        name: contact.name,
        title: contact.title,
        organization: contact.organization,
        role_note: roleNote,
        in_primary_contacts: opp.primary_contact_ids.includes(cid),
        is_cross_deal: isCrossDeal,
        cross_deal_opp_ids: allOppIds,
        message_count: messageCount,
        meeting_count: meetingCount,
        direct_followup_count: directFollowupCount,
        relayed_followup_count: relayedFollowupCount,
        in_chat_ids: inChatIds,
        engagement_status: engagementStatus,
        warning,
      });
    }

    stakeholderCoverageByOpp.set(oppId, coverageItems);
  }

  // ==================== 统一 156 条原文锚点索引 UniversalRecordIndex ====================
  // 137 原始（9 ACC + 10 OPP + 14 ART + 28 FUP + 36 MSG + 10 MTG + 30 EXCERPT）+ 19 扩展（9 SPEC + 4 CASE + 6 COMP）
  const universalIndex = new Map<string, UniversalRecordItem>();

  // 1) Accounts (9)
  for (const acc of raw.accounts) {
    const owner = contactsById.get(acc.account_owner_contact_id);
    universalIndex.set(acc.account_id, {
      record_id: acc.account_id,
      kind: 'crm_account',
      title: `客户档案｜${acc.name}（${acc.industry}）`,
      display_label: `${acc.name} · 客户档案`,
      account_id: acc.account_id,
      is_internal_chat: false,
      is_secondhand_crm_log: false,
      speaker_id: acc.account_owner_contact_id,
      speaker_name: owner?.name,
      speaker_role: owner?.title,
      speaker_side: '系统',
      timestamp: raw.snapshot_at,
      raw_text: `【客户】${acc.name}（${acc.industry}）｜简介：${acc.company_profile}｜现有工具：${acc.current_tools}`,
    });
  }

  // 2) Opportunities (10)
  for (const opp of raw.opportunities) {
    const owner = contactsById.get(opp.owner_contact_id);
    universalIndex.set(opp.opportunity_id, {
      record_id: opp.opportunity_id,
      kind: 'crm_opportunity',
      title: `CRM 商机｜${opp.opportunity_id} ${opp.name}`,
      display_label: `CRM 商机 · ${opp.opportunity_id}`,
      opportunity_id: opp.opportunity_id,
      account_id: opp.account_id,
      is_internal_chat: false,
      is_secondhand_crm_log: false,
      speaker_id: opp.owner_contact_id,
      speaker_name: owner?.name,
      speaker_role: owner?.title,
      speaker_side: '系统',
      timestamp: opp.crm_updated_at,
      raw_text: `【商机 ${opp.opportunity_id}】${opp.name}（${opp.business_unit} / 采购号 ${opp.po_request_id}）｜阶段：${opp.stage}｜金额：${opp.amount_cny} 元（${opp.amount_basis}）｜预计成交日：${opp.expected_close_date}（${opp.expected_close_date_source}）｜描述：${opp.description}｜最新备注：${opp.crm_latest_note}`,
      related_artifact_ids: opp.amount_reference_id ? [opp.amount_reference_id] : [],
    });
  }

  // 3) Artifacts (14)
  for (const art of raw.artifacts) {
    const opp = opportunitiesById.get(art.opportunity_id);
    const shortArtName = art.name.length > 10 ? `${art.name.slice(0, 10)}` : art.name;
    universalIndex.set(art.artifact_id, {
      record_id: art.artifact_id,
      kind: 'artifact',
      title: `材料/报价｜${art.artifact_id} ${art.name}（${art.status}）`,
      display_label: `${shortArtName} · ${art.artifact_id}`,
      opportunity_id: art.opportunity_id,
      account_id: opp?.account_id,
      is_internal_chat: false,
      is_secondhand_crm_log: false,
      speaker_side: '系统',
      timestamp: raw.snapshot_at,
      raw_text: `【${art.artifact_id} · ${art.name}】状态：${art.status}${art.amount_cny ? `｜金额：${art.amount_cny} ${art.currency ?? 'CNY'}` : ''}｜摘要：${art.summary}`,
    });
  }

  // 4) Sales Followups (28)
  for (const f of followupsById.values()) {
    const firstInternal = f.participant_ids
      .map((pid) => contactsById.get(pid))
      .find((c) => c && c.side === '衡准');
    const relayedName = extractRelayedSpeakerName(f.note);
    const md = formatShortMonthDay(f.recorded_at);
    const displayLabel = relayedName
      ? `${relayedName}(转述) · CRM${md ? ` ${md}` : ''}`
      : `${firstInternal?.name ?? '销售'} · CRM${md ? ` ${md}` : ''}`;

    universalIndex.set(f.followup_id, {
      record_id: f.followup_id,
      kind: 'sales_followup',
      title: `CRM 跟进｜${f.followup_id}（${f.channel}）`,
      display_label: displayLabel,
      opportunity_id: f.opportunity_id,
      account_id: f.account_id,
      is_internal_chat: false,
      is_secondhand_crm_log: true,
      speaker_id: firstInternal?.contact_id,
      speaker_name: firstInternal?.name,
      speaker_role: firstInternal?.title,
      speaker_side: '衡准',
      timestamp: f.recorded_at,
      raw_text: f.note,
      related_artifact_ids: f.artifact_ids,
      dirty_data_warning: f.relayed_participant_warning ?? null,
    });
  }

  // 5) Feishu Messages (36)
  for (const msg of raw.feishu_messages) {
    const chat = chatsById.get(msg.chat_id);
    const author = contactsById.get(msg.author_id);
    const opp = opportunitiesById.get(msg.opportunity_id);
    const md = formatShortMonthDay(msg.sent_at);
    const chatKindLabel = chat?.is_internal_chat ? '内部群' : '外部群';
    const displayLabel = `${author?.name ?? msg.author_id} · ${chatKindLabel}${md ? ` ${md}` : ''}`;

    universalIndex.set(msg.message_id, {
      record_id: msg.message_id,
      kind: 'feishu_message',
      title: `飞书消息｜${msg.message_id}（${chat?.chat_name ?? msg.chat_id}）`,
      display_label: displayLabel,
      opportunity_id: msg.opportunity_id,
      account_id: opp?.account_id ?? chat?.account_id,
      chat_id: msg.chat_id,
      chat_name: chat?.chat_name,
      is_internal_chat: chat?.is_internal_chat ?? false,
      is_secondhand_crm_log: false,
      speaker_id: msg.author_id,
      speaker_name: author?.name,
      speaker_role: author?.title,
      speaker_side: author?.side,
      timestamp: msg.sent_at,
      raw_text: msg.text,
      related_artifact_ids: msg.artifact_ids,
      dirty_data_warning: chat?.is_multi_opp_chat
        ? `出自跨商机混合内部群 ${chat.chat_id}（关联 ${chat.opportunity_ids.join('/')}），不按群默认商机自动归属。`
        : null,
    });
  }

  // 6) Feishu Meetings (10) & Excerpts (30)
  for (const mtg of raw.feishu_meetings) {
    const md = formatShortMonthDay(mtg.start_at);
    const mtgShort = shortenMeetingKind(mtg.title);
    const fullTranscript = mtg.transcript_excerpt
      .map((ex) => {
        const sp = contactsById.get(ex.speaker_id);
        return `[${ex.excerpt_id}] ${sp?.name ?? ex.speaker_id}：${ex.text}`;
      })
      .join('\n');

    universalIndex.set(mtg.meeting_id, {
      record_id: mtg.meeting_id,
      kind: 'feishu_meeting',
      title: `飞书会议｜${mtg.meeting_id} ${mtg.title}`,
      display_label: `${mtgShort}${md ? ` · ${md}` : ''}`,
      opportunity_id: mtg.opportunity_id,
      account_id: mtg.account_id,
      is_internal_chat: false,
      is_secondhand_crm_log: false,
      speaker_side: '系统',
      timestamp: mtg.start_at,
      raw_text: `【会议 ${mtg.meeting_id}】${mtg.title}\n${fullTranscript}`,
      related_artifact_ids: mtg.related_artifact_ids,
    });

    for (const ex of mtg.transcript_excerpt) {
      const speaker = contactsById.get(ex.speaker_id);
      universalIndex.set(ex.excerpt_id, {
        record_id: ex.excerpt_id,
        kind: 'feishu_meeting_excerpt',
        title: `会议发言｜${ex.excerpt_id}（${mtg.title}）`,
        display_label: `${speaker?.name ?? ex.speaker_id} · ${mtgShort}${md ? ` ${md}` : ''}`,
        opportunity_id: mtg.opportunity_id,
        account_id: mtg.account_id,
        is_internal_chat: false,
        is_secondhand_crm_log: false,
        speaker_id: ex.speaker_id,
        speaker_name: speaker?.name,
        speaker_role: speaker?.title,
        speaker_side: speaker?.side,
        timestamp: mtg.start_at,
        raw_text: ex.text,
        related_artifact_ids: mtg.related_artifact_ids,
      });
    }
  }

  // 计算同群对话流、同会议发言流与同商机跟进流的 neighbor_record_ids（前后各 1–2 条上下文）
  const messagesByChat = new Map<string, RawSeedMessage[]>();
  for (const msg of raw.feishu_messages) {
    const list = messagesByChat.get(msg.chat_id) ?? [];
    list.push(msg);
    messagesByChat.set(msg.chat_id, list);
  }
  for (const chatMessages of messagesByChat.values()) {
    chatMessages.sort((a, b) => {
      const diff = new Date(a.sent_at).getTime() - new Date(b.sent_at).getTime();
      return diff !== 0 ? diff : a.message_id.localeCompare(b.message_id);
    });
    for (let i = 0; i < chatMessages.length; i += 1) {
      const target = universalIndex.get(chatMessages[i].message_id);
      if (!target) continue;
      target.neighbor_record_ids = {
        prev: chatMessages.slice(Math.max(0, i - 2), i).map((m) => m.message_id),
        next: chatMessages.slice(i + 1, i + 3).map((m) => m.message_id),
      };
    }
  }

  for (const mtg of raw.feishu_meetings) {
    const sortedExcerpts = [...mtg.transcript_excerpt].sort((a, b) => {
      const diff = a.offset_seconds - b.offset_seconds;
      return diff !== 0 ? diff : a.excerpt_id.localeCompare(b.excerpt_id);
    });
    for (let i = 0; i < sortedExcerpts.length; i += 1) {
      const target = universalIndex.get(sortedExcerpts[i].excerpt_id);
      if (!target) continue;
      target.neighbor_record_ids = {
        prev: sortedExcerpts.slice(Math.max(0, i - 2), i).map((e) => e.excerpt_id),
        next: sortedExcerpts.slice(i + 1, i + 3).map((e) => e.excerpt_id),
      };
    }
  }

  const followupsByOpp = new Map<string, DerivedFollowup[]>();
  for (const f of followupsById.values()) {
    const list = followupsByOpp.get(f.opportunity_id) ?? [];
    list.push(f);
    followupsByOpp.set(f.opportunity_id, list);
  }
  for (const oppFups of followupsByOpp.values()) {
    oppFups.sort((a, b) => {
      const diff = new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime();
      return diff !== 0 ? diff : a.followup_id.localeCompare(b.followup_id);
    });
    for (let i = 0; i < oppFups.length; i += 1) {
      const target = universalIndex.get(oppFups[i].followup_id);
      if (!target) continue;
      target.neighbor_record_ids = {
        prev: oppFups.slice(Math.max(0, i - 1), i).map((f) => f.followup_id),
        next: oppFups.slice(i + 1, i + 2).map((f) => f.followup_id),
      };
    }
  }

  const rawIndexCount = universalIndex.size;

  // 7) Extension: Hengzhun Specs (9)
  for (const spec of capabilitiesExt.specs) {
    universalIndex.set(spec.record_id, {
      record_id: spec.record_id,
      kind: 'hengzhun_spec',
      title: `衡准说明书｜${spec.section}`,
      display_label: '衡准能力边界',
      is_internal_chat: false,
      is_secondhand_crm_log: false,
      speaker_side: '衡准',
      raw_text: `${spec.raw_text}\n【能力红线提示】${spec.boundary_note}`,
    });
  }

  // 8) Extension: Hengzhun Cases (4)
  for (const cs of capabilitiesExt.cases) {
    universalIndex.set(cs.record_id, {
      record_id: cs.record_id,
      kind: 'hengzhun_case',
      title: `衡准参考案例｜${cs.title}`,
      display_label: `参考案例 · ${cs.title.slice(0, 6)}`,
      is_internal_chat: false,
      is_secondhand_crm_log: false,
      speaker_side: '衡准',
      raw_text: `${cs.raw_text}\n【前置范围声明】${cs.scope_condition}`,
    });
  }

  // 9) Extension: Verified Competitor Facts (6)
  for (const fact of competitorExt.facts) {
    universalIndex.set(fact.record_id, {
      record_id: fact.record_id,
      kind: 'verified_competitor',
      title: `独立核实竞品事实｜${fact.record_id} ${fact.topic}`,
      display_label: 'Langfuse 官方核实',
      is_internal_chat: false,
      is_secondhand_crm_log: false,
      speaker_name: 'Langfuse / ClickHouse 官方文档',
      speaker_side: '外部官方',
      timestamp: fact.verified_at,
      raw_text: fact.raw_text,
      source_url: fact.source_url,
    });
  }

  const totalIndexCount = universalIndex.size;
  const extensionIndexCount = totalIndexCount - rawIndexCount;

  if (rawIndexCount !== 137 || extensionIndexCount !== 19 || totalIndexCount !== 156) {
    throw new Error(
      `[SeedDataAdapter] Anchor index count invariant failed: raw=${rawIndexCount} (expected 137), ext=${extensionIndexCount} (expected 19), total=${totalIndexCount} (expected 156)`
    );
  }

  const portfolioSummaries = buildPortfolioSummaries({
    raw,
    accountsById,
    contactsNameById,
    universalIndex,
    stakeholderCoverageByOpp,
  });

  const { dossier: opp101BaselineDossier, trace: opp101BaselineTrace } =
    buildOpp101BaselineDossier({
      snapshotAt: raw.snapshot_at,
      universalIndex,
      competitorExt,
      capabilitiesExt,
    });

  cachedRegistry = {
    raw,
    snapshotAt: raw.snapshot_at,
    seedFingerprintSha256,
    accountsById,
    contactsById,
    internalColleagues,
    customerContacts,
    opportunitiesById,
    artifactsById,
    chatsById,
    followupsById,
    messagesById,
    meetingsById,
    recordLinks,
    universalIndex,
    rawIndexCount,
    extensionIndexCount,
    totalIndexCount,
    stakeholderCoverageByOpp,
    portfolioSummaries,
    opp101BaselineDossier,
    opp101BaselineTrace,
    capabilitiesExt,
    competitorExt,
    stressScenariosExt,
  };

  // 为全部客户预派生动态兄弟商机防串线路由指纹
  const routingProfilesByAccount = new Map<string, DynamicAccountRoutingProfile>();
  for (const acc of raw.accounts) {
    routingProfilesByAccount.set(
      acc.account_id,
      buildDynamicAccountRoutingProfile(cachedRegistry, acc.account_id)
    );
  }
  cachedRegistry.routingProfilesByAccount = routingProfilesByAccount;

  return cachedRegistry;
}
