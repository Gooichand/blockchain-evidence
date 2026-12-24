/**
 * Step 4 of the Azure move: Document Intelligence reads the text out of an
 * evidence file, and nothing about that can break an upload.
 *
 * fetch and Supabase are mocked, so these tests never touch the network, the
 * live database or the Azure resource.
 */
const mockRows = new Map();
const mockUpserts = [];
let mockTableMissing = false;

jest.mock('../config', () => {
  const rows = new Map();
  const upserts = [];
  const state = { tableMissing: false };

  function from(table) {
    if (table !== 'evidence_document_text') throw new Error(`unexpected table ${table}`);
    return {
      upsert(payload) {
        return {
          select() {
            return {
              async maybeSingle() {
                if (state.tableMissing) {
                  return {
                    data: null,
                    error: { code: 'PGRST205', message: "Could not find the table 'public.evidence_document_text'" },
                  };
                }
                upserts.push({ ...payload });
                rows.set(payload.evidence_id, { ...(rows.get(payload.evidence_id) || {}), ...payload });
                return { data: rows.get(payload.evidence_id), error: null };
              },
            };
          },
        };
      },
      select() {
        return {
          eq(_column, value) {
            return {
              async maybeSingle() {
                if (state.tableMissing) {
                  return {
                    data: null,
                    error: { code: 'PGRST205', message: "Could not find the table 'public.evidence_document_text'" },
                  };
                }
                return { data: rows.get(Number(value)) || null, error: null };
              },
            };
          },
          in(_column, values) {
            return Promise.resolve({
              data: values.filter((v) => rows.has(Number(v))).map((v) => rows.get(Number(v))),
              error: null,
            });
          },
        };
      },
    };
  }

  const supabase = { from };
  // Test hooks
  supabase.__rows = rows;
  supabase.__upserts = upserts;
  supabase.__state = state;
  return { supabase };
});

const { supabase } = require('../config');
const docIntelligence = require('../services/docIntelligence');
const documentText = require('../services/documentText');

const ENV = {
  DOC_INTELLIGENCE_ENDPOINT: 'https://example.cognitiveservices.azure.com/',
  DOC_INTELLIGENCE_KEY: 'test-key-not-a-real-one',
};

const PDF_MIME = 'application/pdf';

function response({ status = 200, body = null, headers = {} }) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get: (name) => {
        const key = String(name).toLowerCase();
        for (const [k, v] of Object.entries(headers)) {
          if (String(k).toLowerCase() === key) return v;
        }
        return null;
      },
    },
    async json() {
      return body;
    },
    async text() {
      return typeof body === 'string' ? body : JSON.stringify(body);
    },
  };
}

beforeEach(() => {
  supabase.__rows.clear();
  supabase.__upserts.length = 0;
  supabase.__state.tableMissing = false;
});

describe('docIntelligence configuration', () => {
  test('is not configured without endpoint and key', () => {
    expect(docIntelligence.isConfigured({})).toBe(false);
    expect(docIntelligence.isConfigured({ DOC_INTELLIGENCE_ENDPOINT: 'https://x' })).toBe(false);
  });

  test('is configured with both names set', () => {
    expect(docIntelligence.isConfigured(ENV)).toBe(true);
  });

  test('describe never leaks the key', () => {
    const described = docIntelligence.describe(ENV);
    expect(described.configured).toBe(true);
    expect(JSON.stringify(described)).not.toContain(ENV.DOC_INTELLIGENCE_KEY);
  });

  test('knows which file types it can read', () => {
    expect(docIntelligence.supportsMimeType('application/pdf')).toBe(true);
    expect(docIntelligence.supportsMimeType('image/png')).toBe(true);
    expect(docIntelligence.supportsMimeType('video/mp4')).toBe(false);
    expect(docIntelligence.supportsMimeType('')).toBe(false);
  });
});

describe('docIntelligence.analyzeBuffer', () => {
  test('posts the bytes, polls the operation and returns text with the page count', async () => {
    const calls = [];
    let pollCount = 0;
    const fetchImpl = async (url, options) => {
      calls.push({ url, method: options.method, contentType: options.headers['Content-Type'] });
      if (options.method === 'POST') {
        return response({
          status: 202,
          headers: { 'Operation-Location': 'https://example.cognitiveservices.azure.com/operations/abc' },
        });
      }
      pollCount += 1;
      if (pollCount === 1) return response({ status: 200, body: { status: 'running' } });
      return response({
        status: 200,
        body: {
          status: 'succeeded',
          analyzeResult: {
            modelId: 'prebuilt-read',
            content: 'FIRST INFORMATION REPORT\nSection 154 CrPC',
            pages: [{ pageNumber: 1 }, { pageNumber: 2 }],
          },
        },
      });
    };

    const result = await docIntelligence.analyzeBuffer(Buffer.from('%PDF-1.4 test'), PDF_MIME, {
      env: ENV,
      fetchImpl,
      pollIntervalMs: 1,
    });

    expect(result.text).toContain('FIRST INFORMATION REPORT');
    expect(result.pageCount).toBe(2);
    expect(result.model).toBe('prebuilt-read');
    expect(calls[0].url).toContain('prebuilt-read:analyze');
    expect(calls[0].contentType).toBe(PDF_MIME);
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(2);
  });

  test('a failed analysis surfaces the service message', async () => {
    const fetchImpl = async (url, options) => {
      if (options.method === 'POST') {
        return response({
          status: 202,
          headers: { 'Operation-Location': 'https://example/operations/fail' },
        });
      }
      return response({
        status: 200,
        body: { status: 'failed', error: { message: 'The file is corrupt or password protected.' } },
      });
    };

    await expect(
      docIntelligence.analyzeBuffer(Buffer.from('x'), PDF_MIME, { env: ENV, fetchImpl, pollIntervalMs: 1 }),
    ).rejects.toThrow(/password protected/);
  });

  test('a rejected request is an error, not a silent empty result', async () => {
    const fetchImpl = async () =>
      response({ status: 401, body: { error: { code: '401', message: 'Access denied due to invalid subscription key.' } } });

    await expect(
      docIntelligence.analyzeBuffer(Buffer.from('x'), PDF_MIME, { env: ENV, fetchImpl, pollIntervalMs: 1 }),
    ).rejects.toThrow(/invalid subscription key/);
  });

  test('refuses a file type it cannot read before spending a request', async () => {
    let called = false;
    const fetchImpl = async () => {
      called = true;
      return response({ status: 202 });
    };
    await expect(
      docIntelligence.analyzeBuffer(Buffer.from('x'), 'video/mp4', { env: ENV, fetchImpl }),
    ).rejects.toThrow(/does not read video\/mp4/);
    expect(called).toBe(false);
  });

  test('refuses to run unconfigured', async () => {
    await expect(docIntelligence.analyzeBuffer(Buffer.from('x'), PDF_MIME, { env: {} })).rejects.toThrow(
      /not configured/,
    );
  });
});

describe('documentText storage', () => {
  const analyze = docIntelligence.analyzeBuffer;

  afterEach(() => {
    docIntelligence.analyzeBuffer = analyze;
  });

  test('a successful read is stored against the evidence row with its page count', async () => {
    docIntelligence.analyzeBuffer = jest.fn().mockResolvedValue({
      text: 'Evidence text from the PDF',
      pageCount: 3,
      model: 'prebuilt-read',
      apiVersion: '2024-11-30',
    });

    const result = await documentText.extractFromBuffer(59, Buffer.from('%PDF'), PDF_MIME, 'fir.pdf', { env: ENV });

    expect(result.status).toBe('done');
    expect(result.pageCount).toBe(3);
    const stored = supabase.__rows.get(59);
    expect(stored.status).toBe('done');
    expect(stored.text).toBe('Evidence text from the PDF');
    expect(stored.page_count).toBe(3);
    expect(stored.char_count).toBe('Evidence text from the PDF'.length);
    expect(stored.attempts).toBe(1);
  });

  test('a failure is recorded on the row and never thrown at the caller', async () => {
    docIntelligence.analyzeBuffer = jest.fn().mockRejectedValue(new Error('Document Intelligence poll failed (500)'));

    const result = await documentText.extractFromBuffer(60, Buffer.from('%PDF'), PDF_MIME, 'fir.pdf', { env: ENV });

    expect(result.status).toBe('failed');
    const stored = supabase.__rows.get(60);
    expect(stored.status).toBe('failed');
    expect(stored.error).toMatch(/poll failed/);
    expect(stored.page_count).toBe(0);
  });

  test('an unreadable file type is skipped, not sent', async () => {
    docIntelligence.analyzeBuffer = jest.fn();
    const result = await documentText.extractFromBuffer(61, Buffer.from('x'), 'video/mp4', 'clip.mp4', {
      env: ENV,
    });
    expect(result.status).toBe('skipped');
    expect(docIntelligence.analyzeBuffer).not.toHaveBeenCalled();
    expect(supabase.__rows.get(61).status).toBe('skipped');
  });

  test('switched off: nothing is stored and nothing is sent', async () => {
    docIntelligence.analyzeBuffer = jest.fn();
    const result = await documentText.extractFromBuffer(62, Buffer.from('x'), PDF_MIME, 'fir.pdf', { env: {} });
    expect(result.status).toBe('skipped');
    expect(docIntelligence.analyzeBuffer).not.toHaveBeenCalled();
    expect(supabase.__rows.size).toBe(0);
  });

  test('a missing table is logged and swallowed, so an upload still succeeds', async () => {
    supabase.__state.tableMissing = true;
    docIntelligence.analyzeBuffer = jest.fn().mockResolvedValue({ text: 'abc', pageCount: 1 });
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const result = await documentText.extractFromBuffer(63, Buffer.from('x'), PDF_MIME, 'fir.pdf', { env: ENV });

    expect(result.status).toBe('done');
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  test('status map for a case carries counts but not the text', async () => {
    supabase.__rows.set(1, { evidence_id: 1, status: 'done', page_count: 2, char_count: 40, text: 'secret text' });
    supabase.__rows.set(2, { evidence_id: 2, status: 'failed', error: 'boom' });

    const map = await documentText.getStatusForEvidenceIds([1, 2, 3]);

    expect(map[1].page_count).toBe(2);
    expect(map[1].text).toBeUndefined();
    expect(map[2].status).toBe('failed');
    expect(map[3]).toBeUndefined();
  });

  test('scheduleExtraction is a no-op for a file type the reader cannot handle', () => {
    expect(documentText.scheduleExtraction(70, Buffer.from('x'), 'video/mp4', 'clip.mp4', { env: ENV })).toBe(false);
  });
});
