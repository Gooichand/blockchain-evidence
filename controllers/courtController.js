const { supabase } = require('../config');
const { resolveIdentity } = require('../middleware/identity');

/**
 * Court Official: the court office.
 *
 * No new tables. Every court record (docket entry, order, summons, hearing,
 * exhibit, objection, certified copy) is one row in court_orders. The row's
 * order_type holds the record type and order_content holds a small JSON
 * document. Rows written by the older plain-text endpoint still read fine.
 */

const COURT_ROLES = ['admin', 'court_official', 'legal_professional'];

/** type -> { kind, label, action (activity log), notify (tell the Evidence Manager) } */
const TYPES = {
  DOCKET_ENTRY: { kind: 'docket', label: 'Docket entry', action: 'court_case_docketed', notify: true },
  OBJECTION: { kind: 'objection', label: 'Registry objection', action: 'court_objection_raised', notify: true },
  PRODUCTION_ORDER: { kind: 'order', label: 'Production order', action: 'court_order_issued', notify: true },
  SUMMONS: { kind: 'order', label: 'Summons / notice', action: 'court_order_issued', notify: true },
  DIRECTIONS: { kind: 'order', label: 'Directions', action: 'court_order_issued', notify: true },
  PRESERVATION_ORDER: { kind: 'order', label: 'Preservation / sealing order', action: 'court_order_issued', notify: true },
  ADMISSION_ORDER: { kind: 'order', label: 'Order admitting evidence', action: 'court_order_issued', notify: true },
  ADJOURNMENT: { kind: 'order', label: 'Adjournment order', action: 'court_order_issued', notify: true },
  FINAL_ORDER: { kind: 'order', label: 'Final order / disposal', action: 'court_order_issued', notify: true },
  ORDER: { kind: 'order', label: 'Order', action: 'court_order_issued', notify: true },
  HEARING: { kind: 'hearing', label: 'Hearing', action: 'court_hearing_scheduled', notify: true },
  HEARING_OUTCOME: { kind: 'outcome', label: 'Hearing outcome', action: 'court_hearing_outcome', notify: true },
  EXHIBIT: { kind: 'exhibit', label: 'Exhibit marked', action: 'court_exhibit_marked', notify: true },
  JUDGMENT: { kind: 'order', label: 'Judgment', action: 'court_order_issued', notify: true },
  BAIL_ORDER: { kind: 'order', label: 'Bail / bond order', action: 'court_order_issued', notify: true },
  SERVICE_RETURN: { kind: 'service', label: 'Service return', action: 'court_service_recorded', notify: false },
  REGISTER_ENTRY: { kind: 'register', label: 'Register entry', action: 'court_register_entry', notify: false },
  COMPLIANCE: { kind: 'compliance', label: 'Compliance report', action: 'court_order_complied', notify: false, reserved: true },
  PUBLIC_RELEASE: { kind: 'release', label: 'Public release', action: 'court_public_release', notify: false, reserved: true },
  CERTIFIED_COPY: { kind: 'copy', label: 'Certified copy', action: 'court_copy_certified', notify: false },
  ARCHIVE_SEAL: { kind: 'archive', label: 'Case closed and archived', action: 'court_case_closed', notify: false, reserved: true },
  ARCHIVE_CHECK: { kind: 'archive', label: 'Archive integrity check', action: 'archive_integrity_check', notify: false, reserved: true },
  ARCHIVE_PULL: { kind: 'archive', label: 'Archive retrieval', action: 'archive_retrieval', notify: false, reserved: true },
  ARCHIVE_RETENTION: { kind: 'archive', label: 'Archive retention', action: 'archive_retention', notify: false, reserved: true },
};
const OUTCOMES = ['HELD', 'ADJOURNED', 'CONCLUDED', 'CANCELLED'];
const SERVICE_STATES = ['SERVED', 'NOT_SERVED', 'REFUSED', 'EVADING', 'APPEARED'];
const COMPLIANCE_STATES = ['COMPLIED', 'PARTIAL', 'UNABLE'];
const REGISTERS = ['BAIL', 'MISC'];

const pad = (n, w) => String(n).padStart(w, '0');
const yearOf = (d) => new Date(d || Date.now()).getFullYear();

/** One court_orders row -> a flat record the pages can use. */
function parseRecord(row) {
  let c = null;
  try { c = JSON.parse(row.order_content); } catch (_) { c = null; }
  const structured = c && typeof c === 'object' && c.v === 1;
  const type = String(row.order_type || 'ORDER').toUpperCase();
  const meta = TYPES[type] || TYPES.ORDER;
  const base = {
    id: row.id,
    case_id: row.case_id,
    type,
    kind: meta.kind,
    label: meta.label,
    created_by: row.created_by,
    created_at: row.created_at,
    ref_no: meta.kind === 'order' ? `ORD/${yearOf(row.created_at)}/${pad(row.id, 4)}` : null,
  };
  if (!structured) return Object.assign(base, { title: meta.label, text: String(row.order_content || '') });
  return Object.assign(base, {
    title: c.title || meta.label,
    text: c.text || '',
    evidence_id: c.evidenceId != null ? c.evidenceId : null,
    transfer_id: c.transferId != null ? c.transferId : null,
    hearing_at: c.hearingAt || null,
    court_room: c.courtRoom || null,
    ref_id: c.refId != null ? c.refId : null,
    outcome: c.outcome || null,
    next_at: c.nextAt || null,
    exhibit_no: c.exhibitNo || null,
    copy_of: c.copyOf != null ? c.copyOf : null,
    digest: c.digest || null,
    party: c.party || null,
    amount: c.amount || null,
    release: c.release || null,
    archive: c.archive || null,
  });
}

/** Docket number of a case = number of its earliest docket entry. */
function withDocketNumbers(records) {
  const first = {};
  records.filter((r) => r.type === 'DOCKET_ENTRY').forEach((r) => {
    const k = String(r.case_id);
    if (!first[k] || r.id < first[k].id) first[k] = r;
  });
  return records.map((r) => {
    const f = first[String(r.case_id)];
    return f ? Object.assign({}, r, { docket_no: `DKT/${yearOf(f.created_at)}/${pad(f.id, 4)}` }) : r;
  });
}

/** Records keep the case number; add the case's numeric id (case_pk) so other roles can match evidence.case_id. */
async function withCasePk(records) {
  try {
    const { data } = await supabase.from('cases').select('*').limit(1000);
    const byNo = {};
    (data || []).forEach((c) => { byNo[String(c.case_number || c.id)] = c.id; });
    return records.map((r) => Object.assign({}, r, { case_pk: byNo[String(r.case_id)] != null ? byNo[String(r.case_id)] : null }));
  } catch (_) { return records; }
}

async function resolveCase(caseId) {
  const numericId = parseInt(caseId, 10);
  let q = supabase.from('cases').select('*');
  q = !isNaN(numericId) ? q.eq('id', numericId) : q.eq('case_number', String(caseId));
  const { data, error } = (await q.maybeSingle()) || {};
  if (error || !data) return null;
  return data;
}

/** Who sent this case to the court: the Evidence Manager on the latest handover. */
async function senderFor(caseKey, evidenceId) {
  try {
    let q = supabase.from('evidence_transfers').select('*').eq('status', 'accepted').order('id', { ascending: false }).limit(20);
    if (evidenceId != null) q = q.eq('evidence_id', evidenceId);
    else q = q.eq('case_id', parseInt(caseKey, 10));
    const { data } = await q;
    const { data: courts } = await supabase.from('users').select('id, wallet_address, role').eq('role', 'court_official');
    const sids = new Set((courts || []).map((u) => u.wallet_address || `user_${u.id}`));
    const hit = (data || []).find((t) => sids.has(t.to_user));
    return hit ? hit.from_user : null;
  } catch (_) { return null; }
}

async function notifySender(userSid, title, message, data) {
  if (!userSid) return;
  try {
    const { notifyUser } = require('../services/notificationService');
    await notifyUser(userSid, title, message, 'court_update', data || {});
  } catch (e) { console.error('court notification failed:', e); }
}

/**
 * POST /api/court/record { caseId, type, title, text, evidenceId, transferId,
 *   hearingAt, courtRoom, refId, outcome, nextAt, exhibitNo, copyOf, digest }
 * The older contract POST /api/court/order { caseId, order } still works.
 */
const issueCourtRecord = async (req, res) => {
  try {
    const b = req.body || {};
    const caseId = b.caseId;
    if (!caseId) return res.status(400).json({ success: false, error: 'caseId is required' });

    const type = String(b.type || 'ORDER').toUpperCase();
    const meta = TYPES[type];
    if (!meta) return res.status(400).json({ success: false, error: 'Unknown record type' });

    const text = String(b.text != null ? b.text : (b.order != null ? b.order : '')).trim();
    const title = String(b.title || '').trim();
    if (title.length > 200) return res.status(400).json({ success: false, error: 'title is too long (max 200 characters)' });
    if (text.length > 20000) return res.status(400).json({ success: false, error: 'text is too long (max 20000 characters)' });
    const needsText = ['order', 'objection', 'outcome'].includes(meta.kind);
    if (needsText && !text) return res.status(400).json({ success: false, error: 'order content is required' });
    if (meta.kind === 'hearing') {
      if (!b.hearingAt || isNaN(new Date(b.hearingAt).getTime())) return res.status(400).json({ success: false, error: 'A valid hearing date and time is required' });
    }
    if (meta.kind === 'outcome') {
      if (b.refId == null) return res.status(400).json({ success: false, error: 'refId (the hearing) is required' });
      if (!OUTCOMES.includes(String(b.outcome || '').toUpperCase())) return res.status(400).json({ success: false, error: 'Unknown hearing outcome' });
      if (b.nextAt && isNaN(new Date(b.nextAt).getTime())) return res.status(400).json({ success: false, error: 'Invalid next hearing date' });
    }
    if (meta.reserved) return res.status(400).json({ success: false, error: 'This record type is written through its own endpoint' });
    if (meta.kind === 'service') {
      if (b.refId == null || b.refId === '') return res.status(400).json({ success: false, error: 'refId (the summons) is required' });
      if (!SERVICE_STATES.includes(String(b.outcome || '').toUpperCase())) return res.status(400).json({ success: false, error: 'Unknown service status' });
    }
    if (meta.kind === 'register') {
      if (!REGISTERS.includes(String(b.outcome || '').toUpperCase())) return res.status(400).json({ success: false, error: 'Unknown register' });
      if (!title) return res.status(400).json({ success: false, error: 'A party or subject is required' });
      if (b.nextAt && isNaN(new Date(b.nextAt).getTime())) return res.status(400).json({ success: false, error: 'Invalid due date' });
    }
    if (meta.kind === 'exhibit' && !String(b.exhibitNo || '').trim()) return res.status(400).json({ success: false, error: 'An exhibit number is required' });

    const identity = resolveIdentity(req);
    if (!identity) return res.status(401).json({ success: false, error: 'Authentication required' });

    const caseRecord = await resolveCase(caseId);
    if (!caseRecord) return res.status(404).json({ success: false, error: 'Case not found' });
    const caseKey = String(caseRecord.case_number || caseRecord.id);

    const content = {
      v: 1,
      title: title || meta.label,
      text,
    };
    if (b.evidenceId != null && b.evidenceId !== '') content.evidenceId = b.evidenceId;
    if (b.transferId != null && b.transferId !== '') content.transferId = b.transferId;
    if (b.hearingAt) content.hearingAt = new Date(b.hearingAt).toISOString();
    if (b.courtRoom) content.courtRoom = String(b.courtRoom).slice(0, 60);
    if (b.refId != null && b.refId !== '') content.refId = b.refId;
    if (b.outcome) content.outcome = String(b.outcome).toUpperCase();
    if (b.nextAt) content.nextAt = new Date(b.nextAt).toISOString();
    if (b.exhibitNo) content.exhibitNo = String(b.exhibitNo).slice(0, 40);
    if (b.copyOf != null && b.copyOf !== '') content.copyOf = b.copyOf;
    if (b.digest) content.digest = String(b.digest).slice(0, 128);
    if (b.party) content.party = String(b.party).slice(0, 120);
    if (b.amount) content.amount = String(b.amount).slice(0, 40);

    const { data: row, error } = (await supabase
      .from('court_orders')
      .insert({
        case_id: caseKey,
        order_type: type,
        order_content: JSON.stringify(content),
        created_by: identity.display,
      })
      .select()
      .single()) || {};
    if (error) throw error;

    const { error: logError } = (await supabase.from('activity_logs').insert({
      user_id: identity.display,
      action: meta.action,
      details: JSON.stringify({ case_id: caseKey, record_id: row.id, record_type: type, evidence_id: content.evidenceId || null }),
      timestamp: new Date().toISOString(),
    })) || {};
    if (logError) console.error('Failed to log court record:', logError);

    if (meta.notify && b.notifyManager !== false) {
      const sender = await senderFor(caseRecord.id, content.evidenceId != null ? parseInt(content.evidenceId, 10) : null);
      await notifySender(sender, `Court: ${meta.label.toLowerCase()} on case ${caseKey}`,
        `${meta.label} recorded on case ${caseKey}: ${content.title}.` + (content.hearingAt ? ` Hearing on ${new Date(content.hearingAt).toLocaleString('en-IN')}.` : ''),
        { case_id: caseKey, record_id: row.id, record_type: type });
    }

    const record = withDocketNumbers([parseRecord(row)])[0];
    res.json({ success: true, order: row, record });
  } catch (error) {
    console.error('Issue court record error:', error);
    res.status(500).json({ success: false, error: 'Failed to record court entry' });
  }
};

const issueCourtOrder = issueCourtRecord;

/**
 * GET /api/court/overview
 * Everything the court office pages draw from, in one call: cases, filings
 * sent by Evidence Managers, the register of court records and the legal
 * reports and analyst reports that travel with them.
 */
const getOverview = async (req, res) => {
  try {
    const { data: courts } = await supabase.from('users').select('id, full_name, wallet_address, role').eq('role', 'court_official');
    const courtSids = (courts || []).map((u) => u.wallet_address || `user_${u.id}`);

    // dir 'in': sent to the court by an Evidence Manager. dir 'out': sent back by the court.
    let transfers = [];
    if (courtSids.length) {
      const { data, error } = await supabase.from('evidence_transfers').select('*').in('to_user', courtSids).order('id', { ascending: false }).limit(300);
      if (error) throw error;
      const { data: back, error: backErr } = await supabase.from('evidence_transfers').select('*').in('from_user', courtSids).order('id', { ascending: false }).limit(300);
      if (backErr) throw backErr;
      transfers = (data || []).map((t) => Object.assign({}, t, { dir: 'in' })).concat((back || []).map((t) => Object.assign({}, t, { dir: 'out' })));
      transfers.sort((a, b) => b.id - a.id);
    }
    const evIds = [...new Set(transfers.map((t) => t.evidence_id))];
    let evidence = [];
    if (evIds.length) {
      const { data } = await supabase.from('evidence').select('id, case_id, title, file_name, type, hash, blockchain_verified, blockchain_tx_hash, submitted_by').in('id', evIds);
      evidence = data || [];
    }
    const { data: cases } = await supabase.from('cases').select('*').order('id', { ascending: false }).limit(300);
    const { data: rows, error: rowErr } = await supabase.from('court_orders').select('*').order('id', { ascending: false }).limit(500);
    if (rowErr) throw rowErr;
    const records = await withCasePk(withDocketNumbers((rows || []).map(parseRecord)));
    const { data: opinions } = await supabase.from('legal_opinions').select('id, evidence_id, case_id, action, created_by, created_at').order('id', { ascending: false }).limit(300);
    let reports = [];
    if (evIds.length) {
      const { data } = await supabase.from('analysis_reports').select('id, evidence_id, status').in('evidence_id', evIds).neq('status', 'draft');
      reports = data || [];
    }

    res.json({
      success: true,
      generated_at: new Date().toISOString(),
      me: resolveIdentity(req) ? resolveIdentity(req).display : null,
      cases: (cases || []).map((c) => ({ id: c.id, case_number: c.case_number || String(c.id), title: c.title || 'Untitled', status: c.status_name || c.status || 'ACTIVE', created_at: c.created_at || null })),
      transfers,
      evidence,
      records,
      opinions: opinions || [],
      reports,
    });
  } catch (error) {
    console.error('Court overview error:', error);
    res.status(500).json({ success: false, error: 'Failed to load the court office' });
  }
};

/**
 * GET /api/court/casefile/:evidenceId
 * One evidence item as the court sees it: the item, its case and sibling
 * items, the analyst and legal reports, the handover trail and every court
 * record on the case.
 */
const getCaseFile = async (req, res) => {
  try {
    const evidenceId = parseInt(req.params.evidenceId, 10);
    if (isNaN(evidenceId)) return res.status(400).json({ success: false, error: 'Invalid evidence id' });

    const { data: evidence, error: evErr } = await supabase.from('evidence').select('*').eq('id', evidenceId).maybeSingle();
    if (evErr) throw evErr;
    if (!evidence) return res.status(404).json({ success: false, error: 'Evidence not found' });

    let caseRow = null;
    let siblings = [];
    const cid = parseInt(evidence.case_id, 10);
    if (!isNaN(cid)) {
      const { data } = await supabase.from('cases').select('*').eq('id', cid).maybeSingle();
      caseRow = data || null;
      const { data: sib } = await supabase.from('evidence').select('id, title, file_name, type, hash, blockchain_verified').eq('case_id', String(evidence.case_id));
      siblings = sib || [];
    }
    const { data: reports } = await supabase.from('analysis_reports').select('*').eq('evidence_id', evidenceId).neq('status', 'draft').order('id', { ascending: false }).limit(5);
    const { data: opinions } = await supabase.from('legal_opinions').select('*').eq('evidence_id', evidenceId).order('id', { ascending: false }).limit(20);
    const { data: transfers } = await supabase.from('evidence_transfers').select('*').eq('evidence_id', evidenceId).order('id', { ascending: true }).limit(50);
    let records = [];
    if (caseRow) {
      const { data: rows } = await supabase.from('court_orders').select('*').eq('case_id', String(caseRow.case_number || caseRow.id)).order('id', { ascending: false }).limit(200);
      records = withDocketNumbers((rows || []).map(parseRecord));
    }
    res.json({ success: true, evidence, case: caseRow, siblings, analysis_reports: reports || [], opinions: opinions || [], transfers: transfers || [], records });
  } catch (error) {
    console.error('Get court case file error:', error);
    res.status(500).json({ success: false, error: 'Failed to load case file' });
  }
};

/**
 * GET /api/court/orders?case_id=X
 * Court records, newest first. Readable by the roles that receive them.
 */
const listRecords = async (req, res) => {
  try {
    let q = supabase.from('court_orders').select('*').order('id', { ascending: false }).limit(300);
    if (req.query && req.query.case_id) q = q.eq('case_id', String(req.query.case_id));
    const { data, error } = await q;
    if (error) throw error;
    res.json({ success: true, records: await withCasePk(withDocketNumbers((data || []).map(parseRecord))) });
  } catch (error) {
    console.error('List court records error:', error);
    res.status(500).json({ success: false, error: 'Failed to load court records' });
  }
};

/**
 * POST /api/court/comply { refId, status, text }
 * The Evidence Manager reports on an order addressed to them: complied, partly, unable.
 */
const complyOrder = async (req, res) => {
  try {
    const b = req.body || {};
    const status = String(b.status || '').toUpperCase();
    const text = String(b.text || '').trim();
    if (b.refId == null || b.refId === '') return res.status(400).json({ success: false, error: 'refId (the order) is required' });
    if (!COMPLIANCE_STATES.includes(status)) return res.status(400).json({ success: false, error: 'Unknown compliance status' });
    if (!text) return res.status(400).json({ success: false, error: 'Say what was done' });
    if (text.length > 5000) return res.status(400).json({ success: false, error: 'text is too long (max 5000 characters)' });
    const identity = resolveIdentity(req);
    if (!identity) return res.status(401).json({ success: false, error: 'Authentication required' });
    const { data: orderRow } = (await supabase.from('court_orders').select('*').eq('id', b.refId).maybeSingle()) || {};
    if (!orderRow || parseRecord(orderRow).kind !== 'order') return res.status(404).json({ success: false, error: 'Order not found' });
    const content = { v: 1, title: 'Compliance: ' + (parseRecord(orderRow).title), text, refId: orderRow.id, outcome: status };
    const { data: row, error } = (await supabase.from('court_orders').insert({
      case_id: orderRow.case_id, order_type: 'COMPLIANCE', order_content: JSON.stringify(content), created_by: identity.display,
    }).select().single()) || {};
    if (error) throw error;
    await supabase.from('activity_logs').insert({
      user_id: identity.display, action: 'court_order_complied',
      details: JSON.stringify({ case_id: orderRow.case_id, record_id: row.id, order_id: orderRow.id, status }),
      timestamp: new Date().toISOString(),
    });
    res.json({ success: true, record: parseRecord(row) });
  } catch (e) {
    console.error('court comply error:', e);
    res.status(500).json({ success: false, error: 'Could not record compliance' });
  }
};

module.exports = {
  complyOrder, issueCourtOrder, issueCourtRecord, getOverview, getCaseFile, listRecords, parseRecord, withDocketNumbers, TYPES, OUTCOMES, COURT_ROLES };
