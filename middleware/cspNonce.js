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
 * allowlist. Inline event handlers are lifted out of the markup and rebound as
 * listeners from that same nonced script, so script-src-attr no longer needs
 * 'unsafe-inline' either.
 */
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

function policy(nonce) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval' https://cdnjs.cloudflare.com https://unpkg.com https://cdn.socket.io https://cdn.jsdelivr.net`,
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


const HANDLER_ATTRS = [
  'click', 'change', 'input', 'keyup', 'keydown', 'keypress', 'mouseover', 'mouseout',
  'submit', 'load', 'error', 'focus', 'blur', 'dblclick', 'touchstart', 'touchend',
];

function decodeEntities(text) {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * Inline event handlers (onclick="...") cannot be covered by a nonce, so they
 * are lifted out of the markup and rebound as real listeners by a script that
 * does carry the nonce. The handler body is moved verbatim; `this` stays the
 * element and `event` stays the event, and a `return false` still cancels the
 * default action the way an inline handler did.
 */
function liftInlineHandlers(html) {
  const handlers = [];
  const pattern = new RegExp(
    `\\son(${HANDLER_ATTRS.join('|')})\\s*=\\s*("([^"]*)"|'([^']*)')`,
    'gi',
  );
  // Only real markup is rewritten. Handler text inside a page's own <script>
  // blocks is JavaScript that builds HTML strings - lifting those would break
  // the page's own templates.
  const parts = html.split(/(<script[\s\S]*?<\/script>)/i);
  const out = parts
    .map((part, index) => {
      if (index % 2 === 1) return part;
      return part.replace(pattern, (match, event, quoted, dq, sq) => {
        const code = decodeEntities(dq !== undefined ? dq : sq);
        if (!code.trim()) return '';
        const id = String(handlers.length + 1);
        handlers.push({ id, event: event.toLowerCase(), code });
        return ` data-evid-ev="${event.toLowerCase()}" data-evid-h="${id}"`;
      });
    })
    .join('');
  return { html: out, handlers };
}

function handlerBinder(handlers) {
  const lines = handlers.map((h) => {
    const safe = h.code.replace(/<\/script/gi, '<\\/script');
    return (
      `document.querySelectorAll('[data-evid-h="${h.id}"]').forEach(function (el) {` +
      `el.addEventListener(${JSON.stringify(h.event)}, function (event) {` +
      `var __r = (function (event) {${safe}}).call(this, event);` +
      `if (__r === false) { event.preventDefault(); event.stopPropagation(); }` +
      `});});`
    );
  });
  return lines.join('');
}


// Delegated handler for pages that rebuild their buttons. A converted control
// carries data-act="fnName" (or a dotted "obj.method") and optional
// data-act-args='[json]'. A plain name is looked up on window and called with
// the element as `this`, exactly like an inline handler was; a dotted name is
// looked up on its object and called with that object as `this`, so a
// re-render keeps working without rebinding. data-act-change binds the same way
// on change, data-act-event appends the event object, and an argument of
// "@self", "@checked" or "@value" resolves to the element or its state.
const DISPATCHER = `
// Argument list for data-act-args: JSON that survives a single-quoted
// attribute, so a value containing an apostrophe cannot break the markup.
window.actArgs = function () {
  return JSON.stringify([].slice.call(arguments)).replace(/'/g, '\\u0027');
};
window.printPage = function () { window.print(); };
window.removeClosest = function (selector) {
  var el = this && this.closest ? this.closest(selector) : null;
  if (el) el.remove();
};
window.removeAncestor = function (levels) {
  var el = this;
  for (var i = 0; el && i < (levels || 1); i += 1) el = el.parentElement;
  if (el) el.remove();
};
window.goTo = function (url) { window.location.href = url; };
window.reloadPage = function () { window.location.reload(); };
window.alertText = function (message) { window.alert(message); };
window.copyText = function (text) {
  if (navigator.clipboard && text !== undefined && text !== null) navigator.clipboard.writeText(String(text));
};
window.copyPageLink = function (hash) {
  if (navigator.clipboard) navigator.clipboard.writeText(window.location.href.split('#')[0] + (hash || ''));
};
window.copyChildText = function (selector) {
  var scope = this && this.parentElement ? this.parentElement : this;
  var el = scope && scope.querySelector ? scope.querySelector(selector) : null;
  if (el && navigator.clipboard) navigator.clipboard.writeText(el.textContent);
};
function __evidInvoke(el, path, event) {
  var parts = String(path || '').split('.');
  var owner = el;
  var fn = null;
  if (parts.length === 1) {
    fn = window[parts[0]];
  } else {
    owner = window;
    for (var i = 0; i < parts.length - 1; i += 1) owner = owner ? owner[parts[i]] : null;
    fn = owner ? owner[parts[parts.length - 1]] : null;
  }
  if (typeof fn !== 'function') return;
  var args = [];
  try { args = JSON.parse(el.getAttribute('data-act-args') || '[]'); } catch (_) { args = []; }
  if (!Array.isArray(args)) args = [args];
  args = args.map(function (a) {
    if (a === '@self') return el;
    if (a === '@checked') return !!el.checked;
    if (a === '@value') return el.value;
    return a;
  });
  if (el.hasAttribute('data-act-event')) args.push(event);
  var out = fn.apply(owner, args);
  if (out === false) { event.preventDefault(); event.stopPropagation(); }
}
document.addEventListener('click', function (event) {
  var el = event.target && event.target.closest ? event.target.closest('[data-act]') : null;
  if (!el) return;
  __evidInvoke(el, el.getAttribute('data-act'), event);
});
document.addEventListener('change', function (event) {
  var el = event.target && event.target.closest ? event.target.closest('[data-act-change]') : null;
  if (!el) return;
  __evidInvoke(el, el.getAttribute('data-act-change'), event);
});
`;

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
    const lifted = liftInlineHandlers(html);
    const stamped = lifted.html.replace(/<script(?![^>]*\bnonce=)/g, `<script nonce="${nonce}"`);
    const injected = `${handlerBinder(lifted.handlers)}${DISPATCHER}`;
    const body = stamped.replace(
      /<\/body>/i,
      `<script nonce="${nonce}">${injected}</script></body>`,
    );
    res.setHeader('Content-Security-Policy', policy(nonce));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(body);
  });
}

module.exports = { cspNonce };
