const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/**
 * Inline-script CSP without 'unsafe-inline'.
 *
 * Every page in public/ carries inline <script> blocks, and express.static
 * serves them as-is, so a strict policy needed a place to put a nonce. This
 * middleware serves the HTML itself, stamps one nonce per request on every
 * script tag and sends the matching policy. External scripts keep their host
 * allowlist; inline event handlers (onclick="...") still need
 * script-src-attr 'unsafe-inline', which is the remaining gap.
 */
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

function policy(nonce) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval' https://cdnjs.cloudflare.com https://unpkg.com https://cdn.socket.io https://cdn.jsdelivr.net`,
    "script-src-attr 'unsafe-inline'",
    "media-src 'self' blob:",
    "worker-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: https://vkqswulxmuuganmjqumb.supabase.co",
    "connect-src 'self' https://vkqswulxmuuganmjqumb.supabase.co https://polygon-amoy.g.alchemy.com https://polygon-rpc.com https://api.emailjs.com https://api.github.com wss://*.socket.io ws://localhost:10000",
    'upgrade-insecure-requests',
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
  ].join('; ');
}

function cspNonce(req, res, next) {
  let pathname;
  try {
    pathname = decodeURIComponent(String(req.path || '/'));
  } catch (_) {
    return next();
  }
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  if (!pathname.toLowerCase().endsWith('.html')) return next();

  const filePath = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!filePath.startsWith(PUBLIC_DIR)) return next();

  fs.readFile(filePath, 'utf8', (err, html) => {
    if (err) return next();
    const nonce = crypto.randomBytes(16).toString('base64');
    const body = html.replace(/<script(?![^>]*\bnonce=)/g, `<script nonce="${nonce}"`);
    res.setHeader('Content-Security-Policy', policy(nonce));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(body);
  });
}

module.exports = { cspNonce };
