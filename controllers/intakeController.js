const { supabase } = require('../config');
const { stableUserId } = require('../middleware/caseAccess');
const { logCustody } = require('./custodyController');

/**
 * Evidence intake queue (Investigator -> Evidence Manager handover).
 *
 * The Investigator is the only role that uploads evidence, and every upload is
 * a handover to the Evidence Manager. Until a manager takes custody, the item
 * sits in the investigator's custody and belongs in this queue. "Awaiting
 * intake" is therefore computed from custody state rather than stored as a
 * separate flag: an item is awaiting intake while no transfer for it has been
 * accepted and none is pending with a specific recipient.
 *
 * Accepting an item here writes the same evidence_transfers row an ordinary
 * handover writes (status accepted), so the custody ledger, the case custodian
 * view and the "in my custody" list all agree without a second code path.
 */

const INTAKE_ROLES = ['evidence_manager', 'admin'];

function nameOf(u) {
  return (u && (u.full_name || u.name || u.email)) || null;
}

function sidOf(row) {
  return row.wallet_address || `user_${row.id}`;
}

/** Evidence rows that no manager has received yet, newest first. */
async function awaitingIntake() {
  const { data: evRows, error } = await supabase
    .from('evidence')
    .select(
      'id, title, file_name, type, case_id, hash, submitted_by, timestamp, status, blockchain_tx_hash',
    )
    .order('id', { ascending: false })
    .limit(500);
  if (error) throw error;
  const rows = evRows || [];
  if (!rows.length) return [];

  const { data: trRows, error: trErr } = await supabase
    .from('evidence_transfers')
    .select('evidence_id, to_user, to_name, status')
    .limit(5000);
  if (trErr) throw trErr;

  const claimed = new Set();
  (trRows || []).forEach((t) => {
    if (t.status === 'accepted' || t.status === 'pending') claimed.add(String(t.evidence_id));
  });
  const awaiting = rows.filter((r) => !claimed.has(String(r.id)));
  if (!awaiting.length) return [];

  // Uploader names and case labels, resolved in one pass each.
  const { data: userRows } = await supabase
    .from('users')
    .select('id, full_name, email, wallet_address')
    .limit(2000);
  const nameBySid = {};
  (userRows || []).forEach((u) => {
    nameBySid[sidOf(u)] = nameOf(u);
  });

  const caseIds = [...new Set(awaiting.map((r) => r.case_id).filter((c) => c != null && c !== ''))];
  const caseById = {};
  if (caseIds.length) {
    const { data: caseRows } = await supabase
      .from('cases')
      .select('id, case_number, title')
      .limit(2000);
    (caseRows || []).forEach((c) => {
      caseById[String(c.id)] = c;
    });
  }

  return awaiting.map((r) => {
    const c = caseById[String(r.case_id)] || {};
    return {
      id: r.id,
      title: r.title || r.file_name || 'Untitled',
      type: r.type || null,
      case_id: r.case_id,
      case_number: c.case_number || null,
      case_title: c.title || null,
      hash: r.hash || null,
      submitted_by: r.submitted_by || null,
      uploader_name: nameBySid[r.submitted_by] || r.submitted_by || null,
      submitted_at: r.timestamp || null,
      status: r.status || null,
      blockchain_tx_hash: r.blockchain_tx_hash || null,
      anchored: !!r.blockchain_tx_hash,
    };
  });
}

// GET /api/intake/queue
const intakeQueue = async (req, res) => {
  try {
    if (!INTAKE_ROLES.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        error: 'Only the Evidence Manager can receive evidence',
      });
    }
    const items = await awaitingIntake();
    res.json({ success: true, items, count: items.length });
  } catch (e) {
    console.error('intakeQueue error:', e);
    res.status(500).json({ success: false, error: 'Failed to load the intake queue' });
  }
};

// POST /api/intake/:id/accept
const acceptIntake = async (req, res) => {
  try {
    if (!INTAKE_ROLES.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        error: 'Only the Evidence Manager can receive evidence',
      });
    }
    const evId = parseInt(req.params.id, 10);
    if (isNaN(evId)) return res.status(400).json({ success: false, error: 'Invalid evidence id' });

    const { data: ev, error } = await supabase
      .from('evidence')
      .select('*')
      .eq('id', evId)
      .maybeSingle();
    if (error) throw error;
    if (!ev) return res.status(404).json({ success: false, error: 'Evidence not found' });

    const { data: openRows, error: openErr } = await supabase
      .from('evidence_transfers')
      .select('id, status, to_user, to_name')
      .eq('evidence_id', evId)
      .limit(20);
    if (openErr) throw openErr;
    const open = openRows || [];
    const accepted = open.find((t) => t.status === 'accepted');
    if (accepted) {
      return res.status(409).json({
        success: false,
        error: `This item was already received by ${accepted.to_name || accepted.to_user}`,
      });
    }
    const pending = open.find((t) => t.status === 'pending');
    if (pending) {
      return res.status(409).json({
        success: false,
        error: `A handover for this item is already pending with ${pending.to_name || pending.to_user}`,
      });
    }

    const sid = stableUserId(req.user);
    const myName = nameOf(req.user);
    const fromSid = ev.submitted_by || 'unknown';
    const fromName = nameOf(await uploaderRow(ev.submitted_by)) || fromSid;

    const { data: transfer, error: insErr } = await supabase
      .from('evidence_transfers')
      .insert({
        evidence_id: evId,
        case_id: ev.case_id != null && ev.case_id !== '' ? parseInt(ev.case_id, 10) || null : null,
        from_user: fromSid,
        from_name: fromName,
        to_user: sid,
        to_name: myName,
        reason: 'Intake: evidence received from the Investigator',
        status: 'accepted',
        responded_at: new Date().toISOString(),
      })
      .select()
      .single();
    if (insErr) throw insErr;

    await logCustody({
      evidenceId: evId,
      caseId: transfer.case_id,
      action: 'transfer_accepted',
      user: req.user,
      details: {
        transfer_id: transfer.id,
        via: 'intake',
        from_user: fromSid,
        from_name: fromName,
        reason: transfer.reason,
      },
      req,
    });

    try {
      const { notifyUser } = require('../services/notificationService');
      await notifyUser(
        fromSid,
        'Evidence received by the Evidence Manager',
        `Evidence #${evId} (${ev.title || ev.file_name || 'untitled'}) was received into the Evidence Manager's custody.`,
        'evidence_transfer',
        { transfer_id: transfer.id, evidence_id: evId, stage: 'with_manager' },
      );
    } catch (notifyErr) {
      console.error('intake notification failed:', notifyErr);
    }

    res.json({ success: true, transfer });
  } catch (e) {
    console.error('acceptIntake error:', e);
    res.status(500).json({ success: false, error: 'Failed to receive this evidence' });
  }
};

async function uploaderRow(sid) {
  if (!sid) return null;
  try {
    if (/^user_\d+$/.test(sid)) {
      const { data } = await supabase
        .from('users')
        .select('id, full_name, email')
        .eq('id', parseInt(sid.slice(5), 10))
        .maybeSingle();
      return data || null;
    }
    const { data } = await supabase
      .from('users')
      .select('id, full_name, email, wallet_address')
      .eq('wallet_address', sid)
      .maybeSingle();
    return data || null;
  } catch (e) {
    return null;
  }
}

module.exports = { intakeQueue, acceptIntake, awaitingIntake, INTAKE_ROLES };
