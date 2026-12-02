const { supabase } = require('../config');
const { resolveIdentity } = require('../middleware/identity');

const LEGAL_ROLES = ['admin', 'legal_professional'];
const OPINION_ACTIONS = ['ADMISSIBLE', 'ADMISSIBLE_WITH_CONDITIONS', 'NOT_ADMISSIBLE', 'NEEDS_MORE_INFORMATION', 'VERIFIED'];

/**
 * Issue a legal opinion on evidence (Legal dashboard).
 * Frontend contract: POST /api/legal/opinion { evidenceId, opinion, action }
 *   → { success: true }
 */
const issueLegalOpinion = async (req, res) => {
  try {
    const { evidenceId, opinion, action } = req.body;

    if (!evidenceId) {
      return res.status(400).json({ success: false, error: 'evidenceId is required' });
    }
    if (!opinion || typeof opinion !== 'string') {
      return res.status(400).json({ success: false, error: 'opinion text is required' });
    }

    if (opinion.length > 20000) {
      return res.status(400).json({ success: false, error: 'opinion text is too long (max 20000 characters)' });
    }
    if (action && !OPINION_ACTIONS.includes(action)) {
      return res.status(400).json({ success: false, error: 'Unknown opinion action' });
    }

    const identity = resolveIdentity(req);
    if (!identity) {
      return res.status(401).json({ success: false, error: 'Authentication required' });
    }

    // Ensure evidence exists
    const { data: evidence, error: fetchError } = (await supabase
      .from('evidence')
      .select('id, case_id')
      .eq('id', evidenceId)
      .single()) || {};
    if (fetchError || !evidence) {
      return res.status(404).json({ success: false, error: 'Evidence not found' });
    }

    const { data: record, error } = (await supabase
      .from('legal_opinions')
      .insert({
        evidence_id: evidenceId,
        case_id: evidence.case_id || null,
        opinion,
        action: action || 'VERIFIED',
        created_by: identity.display,
      })
      .select()
      .single()) || {};
    if (error) throw error;

    // Audit trail entry
    const { error: logError } = (await supabase.from('activity_logs').insert({
      user_id: identity.display,
      action: 'legal_opinion_issued',
      details: JSON.stringify({
        evidence_id: evidenceId,
        case_id: evidence.case_id || null,
        opinion_action: action || 'VERIFIED',
        opinion_id: record.id,
      }),
      timestamp: new Date().toISOString(),
    })) || {};
    if (logError) console.error('Failed to log legal opinion:', logError);

    res.json({ success: true, opinion: record });
  } catch (error) {
    console.error('Issue legal opinion error:', error);
    res.status(500).json({ success: false, error: 'Failed to issue legal opinion' });
  }
};

/**
 * GET /api/legal/casefile/:evidenceId
 * Everything a legal professional needs to examine one evidence item:
 * the evidence record, its case, the analyst's submitted report(s) and
 * any legal opinions already issued.
 */
const getCaseFile = async (req, res) => {
  try {
    const evidenceId = parseInt(req.params.evidenceId, 10);
    if (isNaN(evidenceId)) return res.status(400).json({ success: false, error: 'Invalid evidence id' });

    const { data: evidence, error: evErr } = await supabase
      .from('evidence').select('*').eq('id', evidenceId).maybeSingle();
    if (evErr) throw evErr;
    if (!evidence) return res.status(404).json({ success: false, error: 'Evidence not found' });

    let caseRow = null;
    if (evidence.case_id !== null && evidence.case_id !== undefined && evidence.case_id !== '') {
      const cid = parseInt(evidence.case_id, 10);
      if (!isNaN(cid)) {
        const { data } = await supabase.from('cases').select('*').eq('id', cid).maybeSingle();
        caseRow = data || null;
      }
    }

    const { data: reports, error: repErr } = await supabase
      .from('analysis_reports').select('*').eq('evidence_id', evidenceId).neq('status', 'draft')
      .order('id', { ascending: false }).limit(5);
    if (repErr) console.error('legal casefile reports error:', repErr);

    const { data: opinions, error: opErr } = await supabase
      .from('legal_opinions').select('*').eq('evidence_id', evidenceId)
      .order('id', { ascending: false }).limit(20);
    if (opErr) console.error('legal casefile opinions error:', opErr);

    res.json({ success: true, evidence, case: caseRow, analysis_reports: reports || [], opinions: opinions || [] });
  } catch (error) {
    console.error('Get legal case file error:', error);
    res.status(500).json({ success: false, error: 'Failed to load case file' });
  }
};

/**
 * GET /api/legal/opinions?evidence_id=ID
 * Legal reports issued so far (newest first). Readable by the roles that
 * receive or act on them.
 */
const listOpinions = async (req, res) => {
  try {
    let q = supabase.from('legal_opinions').select('*').order('id', { ascending: false }).limit(200);
    const ev = parseInt(req.query.evidence_id, 10);
    if (!isNaN(ev)) q = q.eq('evidence_id', ev);
    const { data, error } = await q;
    if (error) throw error;
    res.json({ success: true, opinions: data || [] });
  } catch (error) {
    console.error('List legal opinions error:', error);
    res.status(500).json({ success: false, error: 'Failed to load legal reports' });
  }
};

module.exports = { issueLegalOpinion, getCaseFile, listOpinions, OPINION_ACTIONS };