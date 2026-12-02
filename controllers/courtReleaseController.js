const { supabase } = require('../config');
const { resolveIdentity } = require('../middleware/identity');
const { parseRecord } = require('./courtController');

/**
 * Court public release.
 *
 * The Court alone decides what the public may see. No new tables: every
 * release or withdrawal is one court_orders row of type PUBLIC_RELEASE whose
 * JSON holds a snapshot of exactly the words and fields the Court approved.
 * The public view is built only from those snapshots, never from live case
 * data, so nothing the Court did not release can reach it.
 *
 * Latest row per (case, kind, item) wins: RELEASED shows, WITHDRAWN hides.
 * A case is visible only while its own CASE release is live.
 */
const KINDS = ['CASE', 'REPORT', 'EVIDENCE', 'ORDER'];
const MAX_TEXT = 6000;

const keyOf = (caseId, kind, itemId) => `${caseId}|${kind}|${kind === 'CASE' ? '-' : itemId}`;

/** Replace each phrase the Court chose to hide. Case-insensitive, plain text. */
function redact(text, phrases) {
  let out = String(text || '');
  let count = 0;
  (phrases || []).forEach((p) => {
    const ph = String(p || '').trim();
    if (!ph) return;
    const esc = ph.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(esc, 'gi'), () => { count++; return '[REDACTED]'; });
  });
  return { text: out, count };
}

function cleanPhrases(list) {
  const arr = Array.isArray(list) ? list : String(list || '').split(/\r?\n/);
  return arr.map((x) => String(x).trim()).filter(Boolean).slice(0, 50).map((x) => x.slice(0, 200));
}

/** Newest release row per item. Returns Map key -> parsed record. */
function latestReleases(rows) {
  const recs = (rows || []).map(parseRecord).filter((r) => r.type === 'PUBLIC_RELEASE' && r.release);
  recs.sort((a, b) => a.id - b.id);
  const map = new Map();
  recs.forEach((r) => map.set(keyOf(r.case_id, r.release.kind, r.release.itemId), r));
  return map;
}

async function resolveCase(caseId) {
  const n = parseInt(caseId, 10);
  let q = supabase.from('cases').select('*');
  q = !isNaN(n) ? q.eq('id', n) : q.eq('case_number', String(caseId));
  const { data, error } = (await q.maybeSingle()) || {};
  return error || !data ? null : data;
}

const caseRefs = (c) => [String(c.id), String(c.case_number || c.id)];

/**
 * POST /api/court/release
 * { caseId, kind: CASE|REPORT|EVIDENCE|ORDER, itemId, action: RELEASE|WITHDRAW,
 *   publicTitle, publicSummary, redactions: [phrases] }
 */
const setRelease = async (req, res) => {
  try {
    const b = req.body || {};
    const kind = String(b.kind || '').toUpperCase();
    const action = String(b.action || 'RELEASE').toUpperCase();
    if (!b.caseId) return res.status(400).json({ success: false, error: 'caseId is required' });
    if (!KINDS.includes(kind)) return res.status(400).json({ success: false, error: 'Unknown item kind' });
    if (!['RELEASE', 'WITHDRAW'].includes(action)) return res.status(400).json({ success: false, error: 'Unknown action' });
    if (kind !== 'CASE' && (b.itemId == null || b.itemId === '')) return res.status(400).json({ success: false, error: 'itemId is required' });
    const identity = resolveIdentity(req);
    if (!identity) return res.status(401).json({ success: false, error: 'Authentication required' });

    const caseRow = await resolveCase(b.caseId);
    if (!caseRow) return res.status(404).json({ success: false, error: 'Case not found' });
    const caseKey = String(caseRow.case_number || caseRow.id);
    const itemId = kind === 'CASE' ? null : String(b.itemId);

    const phrases = cleanPhrases(b.redactions);
    const note = String(b.publicSummary || '').trim();
    const pubTitle = String(b.publicTitle || '').trim();
    if (pubTitle.length > 200) return res.status(400).json({ success: false, error: 'Public title is too long (max 200 characters)' });
    if (note.length > MAX_TEXT) return res.status(400).json({ success: false, error: `Public text is too long (max ${MAX_TEXT} characters)` });

    let snap = null;
    let redacted = 0;
    if (action === 'RELEASE') {
      if (kind === 'CASE') {
        if (!pubTitle) return res.status(400).json({ success: false, error: 'A public title is required' });
        if (!note) return res.status(400).json({ success: false, error: 'A plain-language public summary is required' });
        const t = redact(pubTitle, phrases); const s = redact(note, phrases); redacted = t.count + s.count;
        snap = { title: t.text, summary: s.text, status: caseRow.status_name || caseRow.status || 'ACTIVE', case_type: caseRow.case_type || null, jurisdiction: caseRow.jurisdiction || null };
      } else if (kind === 'EVIDENCE') {
        const { data: ev } = (await supabase.from('evidence').select('*').eq('id', parseInt(itemId, 10)).maybeSingle()) || {};
        if (!ev || !caseRefs(caseRow).includes(String(ev.case_id))) return res.status(404).json({ success: false, error: 'Evidence item is not part of this case' });
        const t = redact(pubTitle || ev.title || ev.file_name || `Evidence ${ev.id}`, phrases); const s = redact(note, phrases); redacted = t.count + s.count;
        snap = { title: t.text, note: s.text, file_type: ev.type || ev.file_type || null, hash: ev.hash || null, ipfs_cid: ev.ipfs_cid || null,
          blockchain_tx_hash: ev.blockchain_tx_hash || null, blockchain_verified: Boolean(ev.blockchain_verified) };
      } else if (kind === 'REPORT') {
        const { data: rep } = (await supabase.from('analysis_reports').select('*').eq('id', parseInt(itemId, 10)).maybeSingle()) || {};
        if (!rep || rep.status === 'draft') return res.status(404).json({ success: false, error: 'Report not found' });
        const { data: ev } = (await supabase.from('evidence').select('id, case_id').eq('id', rep.evidence_id).maybeSingle()) || {};
        if (!ev || !caseRefs(caseRow).includes(String(ev.case_id))) return res.status(404).json({ success: false, error: 'Report is not part of this case' });
        if (!note) return res.status(400).json({ success: false, error: 'Write the public version of the report' });
        const t = redact(pubTitle || rep.title || 'Analyst report', phrases); const s = redact(note, phrases); redacted = t.count + s.count;
        snap = { title: t.text, summary: s.text, report_hash: rep.report_hash || null, evidence_id: rep.evidence_id };
      } else {
        const { data: row } = (await supabase.from('court_orders').select('*').eq('id', parseInt(itemId, 10)).maybeSingle()) || {};
        const rec = row ? parseRecord(row) : null;
        if (!rec || rec.kind !== 'order' || String(rec.case_id) !== caseKey) return res.status(404).json({ success: false, error: 'Order is not part of this case' });
        const t = redact(pubTitle || rec.title, phrases); const s = redact(note || rec.text, phrases); redacted = t.count + s.count;
        snap = { title: t.text, text: s.text, label: rec.label, ref_no: rec.ref_no, order_date: rec.created_at };
      }
    }

    const content = {
      v: 1,
      title: `${action === 'RELEASE' ? 'Released' : 'Withdrawn'}: ${kind.toLowerCase()}${itemId ? ' ' + itemId : ''}`,
      text: action === 'RELEASE' ? 'Released to the public view.' : (String(b.reason || '').trim().slice(0, 500) || 'Withdrawn from the public view.'),
      outcome: action === 'RELEASE' ? 'RELEASED' : 'WITHDRAWN',
      release: { kind, itemId, snap, redactions: redacted },
    };
    const { data: row, error } = (await supabase.from('court_orders').insert({
      case_id: caseKey, order_type: 'PUBLIC_RELEASE', order_content: JSON.stringify(content), created_by: identity.display,
    }).select().single()) || {};
    if (error) throw error;

    await supabase.from('activity_logs').insert({
      user_id: identity.display,
      action: action === 'RELEASE' ? 'court_public_release' : 'court_public_withdraw',
      details: JSON.stringify({ case_id: caseKey, record_id: row.id, kind, item_id: itemId, redactions: redacted }),
      timestamp: new Date().toISOString(),
    });
    res.json({ success: true, record: parseRecord(row) });
  } catch (error) {
    console.error('Court release error:', error);
    res.status(500).json({ success: false, error: 'Could not update the public release' });
  }
};

/**
 * GET /api/court/release/:caseId
 * What the Court can release for a case, with the current state of each item.
 */
const getReleaseState = async (req, res) => {
  try {
    const caseRow = await resolveCase(req.params.caseId);
    if (!caseRow) return res.status(404).json({ success: false, error: 'Case not found' });
    const caseKey = String(caseRow.case_number || caseRow.id);
    const refs = caseRefs(caseRow);

    const { data: rel } = await supabase.from('court_orders').select('*').eq('case_id', caseKey).order('id', { ascending: false }).limit(500);
    const rows = rel || [];
    const latest = latestReleases(rows);
    const stateOf = (kind, id) => { const r = latest.get(keyOf(caseKey, kind, id)); return r ? { state: r.outcome, release_id: r.id, at: r.created_at, redactions: r.release.redactions || 0, snap: r.release.snap } : { state: 'NOT_RELEASED' }; };

    const evidence = [];
    for (const ref of refs) {
      const { data } = await supabase.from('evidence').select('id, case_id, title, file_name, type, hash, blockchain_verified, blockchain_tx_hash').eq('case_id', ref);
      (data || []).forEach((e) => { if (!evidence.some((x) => x.id === e.id)) evidence.push(e); });
    }
    let reports = [];
    const evIds = evidence.map((e) => e.id);
    if (evIds.length) {
      const { data } = await supabase.from('analysis_reports').select('id, evidence_id, status, title, summary, report_hash').in('evidence_id', evIds).neq('status', 'draft');
      reports = data || [];
    }
    const orders = rows.map(parseRecord).filter((r) => r.kind === 'order');
    const history = rows.map(parseRecord).filter((r) => r.type === 'PUBLIC_RELEASE').slice(0, 40).map((r) => ({ id: r.id, outcome: r.outcome, kind: r.release && r.release.kind, item_id: r.release && r.release.itemId, by: r.created_by, at: r.created_at, text: r.text }));

    res.json({
      success: true,
      case: { id: caseRow.id, case_number: caseKey, title: caseRow.title || 'Untitled', status: caseRow.status_name || caseRow.status || 'ACTIVE' },
      release: stateOf('CASE', null),
      evidence: evidence.map((e) => Object.assign({}, e, stateOf('EVIDENCE', e.id))),
      reports: reports.map((r) => Object.assign({}, r, stateOf('REPORT', r.id))),
      orders: orders.map((o) => ({ id: o.id, title: o.title, label: o.label, ref_no: o.ref_no, text: o.text, created_at: o.created_at, ...stateOf('ORDER', o.id) })),
      history,
    });
  } catch (error) {
    console.error('Court release state error:', error);
    res.status(500).json({ success: false, error: 'Could not load the release state' });
  }
};

/** Live items of a case, from snapshots only. */
function liveItems(latest, caseKey) {
  const out = { reports: [], evidence: [], orders: [] };
  latest.forEach((r) => {
    if (String(r.case_id) !== caseKey || r.outcome !== 'RELEASED') return;
    const { kind, snap } = r.release;
    const base = { released_on: r.created_at, redacted: (r.release.redactions || 0) > 0 };
    if (kind === 'REPORT') out.reports.push(Object.assign({ title: snap.title, summary: snap.summary, report_hash: snap.report_hash }, base));
    else if (kind === 'EVIDENCE') out.evidence.push(Object.assign({ title: snap.title, note: snap.note, file_type: snap.file_type, hash: snap.hash, ipfs_cid: snap.ipfs_cid, blockchain_tx_hash: snap.blockchain_tx_hash, blockchain_verified: snap.blockchain_verified }, base));
    else if (kind === 'ORDER') out.orders.push(Object.assign({ title: snap.title, text: snap.text, label: snap.label, ref_no: snap.ref_no, order_date: snap.order_date }, base));
  });
  return out;
}

/** GET /api/public/court/cases : registry of cases the Court has released. Anonymous. */
const publicRegistry = async (req, res) => {
  try {
    const { data } = await supabase.from('court_orders').select('*').eq('order_type', 'PUBLIC_RELEASE').order('id', { ascending: false }).limit(2000);
    const latest = latestReleases(data || []);
    const cases = [];
    latest.forEach((r) => {
      if (r.release.kind !== 'CASE' || r.outcome !== 'RELEASED') return;
      const items = liveItems(latest, String(r.case_id));
      cases.push({ reference: String(r.case_id), title: r.release.snap.title, summary: r.release.snap.summary, status: r.release.snap.status, case_type: r.release.snap.case_type, released_on: r.created_at,
        counts: { reports: items.reports.length, evidence: items.evidence.length, orders: items.orders.length } });
    });
    cases.sort((a, b) => new Date(b.released_on) - new Date(a.released_on));
    res.json({ success: true, data: cases });
  } catch (error) {
    console.error('Public court registry error:', error);
    res.status(500).json({ success: false, error: 'Failed to load released cases' });
  }
};

/** GET /api/public/court/cases/:ref : one released case, only what the Court released. Anonymous. */
const publicCase = async (req, res) => {
  try {
    const ref = String(req.params.ref || '').slice(0, 80);
    const { data } = await supabase.from('court_orders').select('*').eq('order_type', 'PUBLIC_RELEASE').eq('case_id', ref).order('id', { ascending: false }).limit(500);
    const latest = latestReleases(data || []);
    const head = latest.get(keyOf(ref, 'CASE', null));
    if (!head || head.outcome !== 'RELEASED') return res.status(404).json({ success: false, error: 'This case has not been released to the public' });
    const items = liveItems(latest, ref);
    res.json({ success: true, data: { reference: ref, title: head.release.snap.title, summary: head.release.snap.summary, status: head.release.snap.status, released_on: head.created_at,
      jurisdiction: head.release.snap.jurisdiction, case_type: head.release.snap.case_type, reports: items.reports, evidence: items.evidence, orders: items.orders,
      notice: 'Released by the Court. The Court decides what is shown here and may withdraw it at any time.' } });
  } catch (error) {
    console.error('Public court case error:', error);
    res.status(500).json({ success: false, error: 'Failed to load the released case' });
  }
};

module.exports = { setRelease, getReleaseState, publicRegistry, publicCase, redact, latestReleases };
