/**
 * Audit attribution must come from the verified session, never from a header
 * the caller controls. Several legacy controllers still read
 * req.headers['x-user-wallet'] when they write an audit row, so a signed-in
 * user could file an action under someone else's address. Once verifySignature
 * has established a verified identity, replace that header with the verified
 * wallet (or drop it when the account has none).
 */
function sessionAttribution(req, res, next) {
  try {
    const verified =
      req.authenticatedWallet ||
      (req.jwtUser && (req.jwtUser.walletAddress || req.jwtUser.wallet_address)) ||
      null;
    if (verified) {
      req.headers['x-user-wallet'] = String(verified).toLowerCase();
    } else if (req.jwtUser || req.user) {
      delete req.headers['x-user-wallet'];
    }
  } catch (_) {
    // Attribution cleanup must never break a request.
  }
  next();
}

module.exports = { sessionAttribution };
