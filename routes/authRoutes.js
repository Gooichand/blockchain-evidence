const express = require('express');
const router = express.Router();
const { authLimiter, loginIpLimiter } = require('../middleware/rateLimiters');
const { requireAuth } = require('../middleware/requireAuth');
const { validate, schemas, enforcePasswordPolicy } = require('../middleware/validate');
const {
  emailLogin,
  emailRegister,
  walletLogin,
  walletRegister,
  walletNonce,
  verifyEmail,
  forgotPassword,
  resetPassword,
  updateProfile,
  changePassword,
  getSessions,
  revokeSession,
  revokeOtherSessions,
  getTwoFactorStatus,
  setupTwoFactor,
  enableTwoFactor,
  disableTwoFactor,
  logout,
  getCurrentUser,
} = require('../controllers/authController');

// SECURITY FIX: Nonce endpoint for wallet ECDSA challenge (must be before registration)
router.get('/auth/wallet/nonce', authLimiter, walletNonce);
router.post('/auth/email/login', loginIpLimiter, authLimiter, validate(schemas.emailLogin), emailLogin);
router.post('/auth/email/register', authLimiter, emailRegister);
router.post('/auth/wallet/login', loginIpLimiter, authLimiter, walletLogin);
router.post('/auth/wallet/register', authLimiter, walletRegister);
router.get('/auth/email/verify', authLimiter, verifyEmail);

// Account & recovery endpoints (JWT-protected where identity is required)
router.post('/auth/forgot-password', loginIpLimiter, authLimiter, forgotPassword);
router.post(
  '/auth/reset-password',
  loginIpLimiter,
  authLimiter,
  enforcePasswordPolicy('newPassword'),
  resetPassword,
);
router.post('/auth/update-profile', requireAuth, updateProfile);
router.post('/auth/change-password', requireAuth, changePassword);
router.get('/auth/sessions', requireAuth, getSessions);
router.post('/auth/sessions/revoke-others', requireAuth, revokeOtherSessions);
router.post('/auth/sessions/:id/revoke', requireAuth, revokeSession);
router.get('/auth/2fa/status', requireAuth, getTwoFactorStatus);
router.post('/auth/2fa/setup', requireAuth, authLimiter, setupTwoFactor);
router.post('/auth/2fa/enable', requireAuth, authLimiter, validate(schemas.totpCode), enableTwoFactor);
router.post('/auth/2fa/disable', requireAuth, authLimiter, validate(schemas.totpCode), disableTwoFactor);
router.get('/auth/me', requireAuth, getCurrentUser);
router.post('/auth/logout', logout);

module.exports = router;
