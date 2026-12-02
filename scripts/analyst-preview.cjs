// Local preview of the Analyst workstation on FAKE data only (no Supabase, no network to live data).
//   node scripts/analyst-preview.cjs [port]
const fs = require('fs');
const path = require('path');
const http = require('http');
const root = path.resolve(__dirname, '../public');
const mime = { '.js': 'application/javascript', '.mjs': 'application/javascript', '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const now = Date.now();
const day = 86400000;
const names = ['seized-laptop-image.E01', 'whatsapp-export.zip', 'cctv-gate-3.mp4', 'router-config.bin', 'invoice-scan-0412.pdf', 'phone-dump-android.tar', 'voice-note-17.m4a', 'usb-stick-sandisk.dd', 'email-archive.pst', 'dashcam-clip.mov', 'bank-statements.xlsx', 'ransom-note.png', 'memory-capture.raw', 'chat-logs.sqlite'];
const types = ['E01', 'zip', 'mp4', 'bin', 'pdf', 'tar', 'm4a', 'dd', 'pst', 'mov', 'xlsx', 'png', 'raw', 'sqlite'];
const stat = ['pending', 'in_progress', 'completed', 'pending', 'in_progress', 'completed', 'pending', 'completed', 'in_progress', 'pending', 'completed', 'in_progress', 'pending', 'completed'];
const prio = ['critical', 'high', 'medium', 'high', 'critical', 'low', 'medium', 'high', 'medium', 'low', 'high', 'critical', 'medium', 'low'];
const hex = (i) => Array.from({ length: 64 }, (_, k) => ((i * 7 + k * 13 + (k % 5) * 3) % 16).toString(16)).join('');
const tasks = names.map((n, i) => ({
  id: 100 + i, evidence_id: 200 + i, case_id: 300 + (i % 4), status: stat[i], priority: prio[i],
  progress: stat[i] === 'completed' ? 100 : stat[i] === 'pending' ? 0 : 20 + ((i * 17) % 70),
  assigned_at: new Date(now - (i + 1) * 0.6 * day).toISOString(), started_at: stat[i] === 'pending' ? null : new Date(now - i * 0.5 * day).toISOString(),
  completed_at: stat[i] === 'completed' ? new Date(now - i * 0.3 * day).toISOString() : null,
  requested_by: ['Insp. Rao', 'Insp. Meera', 'Insp. Khan'][i % 3], notes: i === 4 ? 'Check slack space and timestamps for the 12 Apr entries.' : '', estimated_time_minutes: 30 + i * 15,
  created_at: new Date(now - (i + 1) * day).toISOString(),
  evidence: { id: 200 + i, name: n, file_type: types[i], hash: hex(i), ipfs_cid: 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi', blockchain_tx_hash: i % 3 === 0 ? '0x' + hex(i + 50) : null, blockchain_block_number: 1234500 + i, blockchain_verified: i % 3 !== 1, blockchain_timestamp: null, timestamp: new Date(now - (i + 3) * day).toISOString(), redaction_status: 'Sealed', file_size: 2048 * 1024 * (i + 1) + 311, description: 'Fake evidence ' + i },
  case_number: 'CASE-2026-0' + (41 + (i % 4)),
}));
const cases = [0, 1, 2, 3].map((i) => ({ id: 300 + i, case_number: 'CASE-2026-0' + (41 + i), title: ['Cyber fraud ring, Hyderabad', 'Insider data theft', 'Ransomware on hospital network', 'Online harassment, deepfake'][i], status: 'active', priority: ['high', 'critical', 'critical', 'medium'][i], created_at: new Date(now - (20 + i) * day).toISOString(), evidence_count: 3 + i, my_evidence_count: 3 + i }));
const reports = tasks.filter((t) => t.status !== 'pending').map((t, k) => ({
  id: 500 + k, task_id: t.id, evidence_id: t.evidence_id, case_id: t.case_id, status: ['draft', 'submitted', 'approved', 'rejected'][k % 4],
  report_hash: hex(k + 90), report_hash_version: 'canonical-json-v2', result_summary: 'Hash matched the sealed record. No signs of tampering in file system metadata. Timeline consistent with the reported seizure.',
  findings: 'Acquired image verified. 3 deleted partitions recovered. Browser history shows access to the exchange at 02:14.', blockchain_verified: k % 2 === 0,
  created_at: new Date(now - (k + 1) * day).toISOString(), updated_at: new Date(now - k * 0.7 * day).toISOString(), submitted_at: null, revision: 2,
  evidence: { id: t.evidence_id, name: t.evidence.name, file_type: t.evidence.file_type, hash: t.evidence.hash }, case_number: t.case_number,
}));
const acts = ['analysis_started', 'report_saved', 'report_submitted', 'evidence_verified', 'analysis_completed', 'evidence_viewed'];
const recent = Array.from({ length: 24 }, (_, i) => ({ action: acts[i % acts.length], timestamp: new Date(now - i * 0.45 * day - i * 600000).toISOString() }));
const stats = () => ({
  assigned_evidence: tasks.length, assigned_cases: 4, pending: tasks.filter((t) => t.status === 'pending').length, in_progress: tasks.filter((t) => t.status === 'in_progress').length,
  completed: tasks.filter((t) => t.status === 'completed').length, evidence_verified: tasks.filter((t) => t.evidence.blockchain_verified).length,
  critical_priority: tasks.filter((t) => ['critical', 'high'].includes(t.priority) && t.status !== 'completed').length, average_processing_minutes: 47, integrity_score: 91,
  blockchain: { state: 'synced', network: 'fake-net (preview)', block: 1234567 },
  lab_equipment: [{ name: 'Forensic Imager', status: 'online', category: 'digital', detail: 'bench 1', version: 'v2.1' }],
  recent_activity: recent, generated_at: new Date(now).toISOString(),
});
const ok = (res, obj) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
const paged = (rows, url) => { const page = Math.max(+url.searchParams.get('page') || 1, 1); const limit = Math.min(Math.max(+url.searchParams.get('limit') || 20, 1), 100); return { success: true, data: rows.slice((page - 1) * limit, page * limit), pagination: { page, limit, total: rows.length, pages: Math.ceil(rows.length / limit) } }; };
const timeline = (t) => [
  { stage: 'Collected', title: 'Evidence collected and sealed', timestamp: t.evidence.timestamp, detail: 'Hash recorded at intake' },
  { stage: 'Assigned', title: 'Assigned to analyst', timestamp: t.assigned_at },
  ...(t.started_at ? [{ stage: 'Analysis', title: 'Analysis started', timestamp: t.started_at }] : []),
  ...(t.completed_at ? [{ stage: 'Complete', title: 'Analysis completed', timestamp: t.completed_at }] : []),
];
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) {
    const p = url.pathname.replace(/^\/api/, '');
    if (p === '/analyst/stats') return ok(res, { success: true, data: stats() });
    if (p === '/analyst/queue') { let rows = tasks; const s = url.searchParams.get('status'); if (s) rows = rows.filter((t) => t.status === s); return ok(res, paged(rows, url)); }
    if (p === '/analyst/reports') return ok(res, paged(reports, url));
    if (p === '/analyst/evidence') return ok(res, paged(tasks.map((t) => ({ id: t.evidence_id, name: t.evidence.name, case_number: t.case_number, file_type: t.evidence.file_type, task_status: t.status, timestamp: t.evidence.timestamp, task_id: t.id })), url));
    if (p === '/analyst/cases') return ok(res, paged(cases, url));
    let m = p.match(/^\/analyst\/tasks\/(\d+)$/);
    if (m) { const t = tasks.find((x) => x.id === +m[1]); const r = reports.find((x) => x.task_id === +m[1]); return ok(res, { success: true, data: { task: t, case: { title: (cases.find((c) => c.id === t.case_id) || {}).title }, report: r ? Object.assign({}, r, { status: 'draft' }) : null, custody_timeline: timeline(t) } }); }
    if (/^\/analyst\/evidence\/\d+\/blockchain$/.test(p)) return ok(res, { success: true, data: { immutable: false } });
    if (p === '/analyst/search') return ok(res, { success: true, data: { cases: [], evidence: [], reports: [] } });
    if (p === '/analyst/tools') return ok(res, { success: true, data: { equipment: stats().lab_equipment } });
    if (req.method !== 'GET') return ok(res, { success: true, data: {} });
    return ok(res, { success: true, data: [] });
  }
  const rel = decodeURIComponent(url.pathname === '/' ? '/dashboard-analyst.html' : url.pathname);
  const f = path.resolve(root, '.' + rel);
  if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.statusCode = 404; return res.end('Not found'); }
  res.setHeader('Content-Type', mime[path.extname(f)] || 'application/octet-stream');
  res.end(fs.readFileSync(f));
});
server.listen(Number(process.argv[2]) || 4180, '127.0.0.1', () => console.log('Analyst preview (fake data) on http://127.0.0.1:' + (Number(process.argv[2]) || 4180)));
