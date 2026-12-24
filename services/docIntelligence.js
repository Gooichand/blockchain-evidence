/**
 * Azure Document Intelligence - read the text out of an evidence document.
 *
 * Step 4 of the EVID-DGC Azure move. One job: given a file's bytes, return the
 * text Document Intelligence reads from it, plus how many pages it billed for.
 * Nothing here touches hashes, custody, roles or storage - it reads bytes and
 * returns text.
 *
 * The model is `prebuilt-read`: plain text in reading order, which is what a
 * searchable evidence record needs. Layout/tables would cost more per page and
 * add nothing to text search.
 *
 * Configuration (names only, never values in code):
 *   DOC_INTELLIGENCE_ENDPOINT  e.g. https://centralindia.api.cognitive.microsoft.com/
 *   DOC_INTELLIGENCE_KEY       resource key 1
 *   DOC_INTELLIGENCE_API_VERSION   optional, default 2024-11-30
 *
 * When the two required names are absent the service reports itself as not
 * configured and callers skip extraction. Nothing else in the app changes.
 *
 * The REST call is two steps by design: POST returns 202 with an
 * Operation-Location header, then that URL is polled until the analysis
 * succeeds. `fetchImpl` is injectable so the tests never touch the network.
 */

const DEFAULT_API_VERSION = '2024-11-30';
const LEGACY_API_VERSION = '2023-07-31';
const MODERN_ANALYZE_PATH = 'documentintelligence/documentModels/prebuilt-read:analyze';
const LEGACY_ANALYZE_PATH = 'formrecognizer/documentModels/prebuilt-read:analyze';
const MODEL_ID = 'prebuilt-read';

// Pages Document Intelligence can read directly. Anything else (video, audio,
// archives, executables kept as evidence) is skipped rather than sent and
// rejected, so the failure is ours and it is explicit.
const SUPPORTED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/tiff',
  'image/bmp',
  'image/heif',
  'image/heic',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/html',
]);

const DEFAULT_TIMEOUT_MS = 120000;
const POLL_INTERVAL_MS = 1500;
const MAX_POLL_ATTEMPTS = 60;

function normaliseEndpoint(raw) {
  const value = String(raw == null ? '' : raw)
    .trim()
    .replace(/\/+$/, '');
  return value;
}

function config(env = process.env) {
  const endpoint = normaliseEndpoint(env.DOC_INTELLIGENCE_ENDPOINT);
  const key = String(env.DOC_INTELLIGENCE_KEY || '').trim();
  return {
    endpoint,
    key,
    apiVersion: String(env.DOC_INTELLIGENCE_API_VERSION || DEFAULT_API_VERSION).trim(),
    timeoutMs: Number(env.DOC_INTELLIGENCE_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS,
  };
}

function isConfigured(env = process.env) {
  const { endpoint, key } = config(env);
  return Boolean(endpoint && key);
}

function supportsMimeType(mimeType) {
  return SUPPORTED_MIME_TYPES.has(String(mimeType || '').toLowerCase().split(';')[0].trim());
}

// Safe for a status endpoint: names and booleans only, never the key.
function describe(env = process.env) {
  const { endpoint, apiVersion } = config(env);
  return {
    configured: isConfigured(env),
    endpoint: endpoint || null,
    apiVersion,
    model: MODEL_ID,
    supportedMimeTypes: [...SUPPORTED_MIME_TYPES],
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractErrorText(body) {
  if (!body) return '';
  if (typeof body === 'string') return body.slice(0, 500);
  const inner = body.error || body;
  return String(inner.message || inner.code || JSON.stringify(inner)).slice(0, 500);
}

/**
 * Read one document.
 *
 * Returns { text, pageCount, model, apiVersion, requestId }.
 * Throws an Error with a short, log-safe message on any failure - the caller
 * records it against the evidence row and lets the upload stand.
 */
async function analyzeBuffer(buffer, mimeType, options = {}) {
  const env = options.env || process.env;
  const { endpoint, key, apiVersion, timeoutMs } = config(env);
  if (!endpoint || !key) {
    throw new Error('Document Intelligence is not configured (DOC_INTELLIGENCE_ENDPOINT / DOC_INTELLIGENCE_KEY)');
  }
  if (!buffer || !buffer.length) {
    throw new Error('No file bytes to analyze');
  }
  if (!supportsMimeType(mimeType)) {
    throw new Error(`Document Intelligence does not read ${mimeType || 'this file type'}`);
  }

  const fetchImpl = options.fetchImpl || global.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new Error('No fetch implementation available to call Document Intelligence');
  }
  const pollIntervalMs = options.pollIntervalMs || POLL_INTERVAL_MS;
  const maxPollAttempts = options.maxPollAttempts || MAX_POLL_ATTEMPTS;
  const startedAt = Date.now();

  const analyzeOnce = async (path, version) => {
    const url = `${endpoint}/${path}?api-version=${encodeURIComponent(version)}`;
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': key,
        'Content-Type': mimeType,
        Accept: 'application/json',
      },
      body: buffer,
    });
    return { response, url };
  };

  // The 2024-11-30 route is the current one; the formrecognizer route is kept
  // for a resource whose API version is pinned to the older surface.
  let attempt = await analyzeOnce(MODERN_ANALYZE_PATH, apiVersion);
  if (attempt.response.status === 404 && apiVersion === DEFAULT_API_VERSION) {
    attempt = await analyzeOnce(LEGACY_ANALYZE_PATH, LEGACY_API_VERSION);
  }

  const { response } = attempt;
  if (response.status !== 202 && response.status !== 200) {
    let body = null;
    try {
      body = await response.json();
    } catch (_err) {
      try {
        body = await response.text();
      } catch (_err2) {
        body = null;
      }
    }
    throw new Error(`Document Intelligence rejected the request (${response.status}): ${extractErrorText(body)}`);
  }

  // A 200 can already carry the finished result for a very small document.
  let result = null;
  if (response.status === 200) {
    result = await response.json().catch(() => null);
  }

  if (!result) {
    const operationLocation =
      (response.headers && (response.headers.get('operation-location') || response.headers.get('Operation-Location'))) ||
      '';
    if (!operationLocation) {
      throw new Error('Document Intelligence accepted the document but returned no Operation-Location to poll');
    }

    for (let i = 0; i < maxPollAttempts; i += 1) {
      if (Date.now() - startedAt > timeoutMs) {
        throw new Error(`Document Intelligence did not finish within ${Math.round(timeoutMs / 1000)}s`);
      }
      await sleep(pollIntervalMs);
      const pollResponse = await fetchImpl(operationLocation, {
        method: 'GET',
        headers: { 'Ocp-Apim-Subscription-Key': key, Accept: 'application/json' },
      });
      if (!pollResponse.ok) {
        let body = null;
        try {
          body = await pollResponse.json();
        } catch (_err) {
          body = null;
        }
        throw new Error(`Document Intelligence poll failed (${pollResponse.status}): ${extractErrorText(body)}`);
      }
      const payload = await pollResponse.json();
      if (payload.status === 'succeeded') {
        result = payload;
        break;
      }
      if (payload.status === 'failed') {
        throw new Error(`Document Intelligence could not read the document: ${extractErrorText(payload)}`);
      }
    }
    if (!result) {
      throw new Error('Document Intelligence timed out waiting for the analysis to finish');
    }
  }

  const analyzeResult = result.analyzeResult || {};
  const text = typeof analyzeResult.content === 'string' ? analyzeResult.content : '';
  const pageCount = Array.isArray(analyzeResult.pages) ? analyzeResult.pages.length : 0;

  return {
    text,
    pageCount,
    model: analyzeResult.modelId || MODEL_ID,
    apiVersion: result.apiVersion || apiVersion,
    requestId: result.requestId || null,
  };
}

module.exports = {
  MODEL_ID,
  SUPPORTED_MIME_TYPES,
  analyzeBuffer,
  config,
  describe,
  isConfigured,
  supportsMimeType,
  // exposed for tests
  normaliseEndpoint,
};
