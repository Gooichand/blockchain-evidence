const { verifyRequestIdentity } = require('./authorization');

/**
 * verify-integrity is open to anonymous callers so anyone holding a hash can
 * check it. It must not hand back the evidence record itself: evidence ids are
 * sequential, so returning title, case id, stored hash and timestamp to an
 * unauthenticated caller turned the endpoint into an anonymous inventory of
 * every case and file on the system.
 *
 * Signed-in callers keep the full answer; anonymous callers get the verdict.
 */
function publicEvidenceView(req, res, next) {
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    try {
      const { user } = verifyRequestIdentity(req);
      const signedIn = Boolean(user && user.id);
      if (!signedIn && body && body.data) {
        body.data.evidence = null;
        body.data.blockchainHash = null;
      }
    } catch (_) {
      // Never let the guard break the response.
    }
    return originalJson(body);
  };
  next();
}

module.exports = { publicEvidenceView };
