// Forgot Password System
class ForgotPasswordManager {
    constructor() {
        this.initializeForgotPassword();
    }

    initializeForgotPassword() {
        // Add forgot password link to login forms
        // this.addForgotPasswordLinks();

        // Handle forgot password form submission
        // NOTE: the #forgotPasswordForm submit is handled in app.js (real /auth/forgot-password API).
        // The old localStorage demo handler is intentionally not bound: two handlers raced and hid feedback.

        // Handle reset password form submission
        const resetForm = document.getElementById('resetPasswordForm');
        if (resetForm) {
            resetForm.addEventListener('submit', this.handleResetPassword.bind(this));
        }
    }

    addForgotPasswordLinks() {
        // Add to email login modal
        const emailLoginForm = document.getElementById('emailLoginForm');
        if (emailLoginForm && !emailLoginForm.querySelector('.forgot-password-link')) {
            const forgotLink = document.createElement('div');
            forgotLink.className = 'forgot-password-link';
            forgotLink.innerHTML = `
                <a href="#" onclick="showForgotPasswordModal()" class="text-blue-600 hover:text-blue-800 text-sm">
                    Forgot your password?
                </a>
            `;
            emailLoginForm.appendChild(forgotLink);
        }
    }

    async handleForgotPassword(event) {
        event.preventDefault();

        const email = document.getElementById('forgotEmail').value;
        const submitBtn = event.target.querySelector('button[type="submit"]');

        if (!email) {
            this.showError('Please enter your email address');
            return;
        }

        try {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Sending...';

            const response = await this.sendResetEmail(email);

            if (response.success) {
                if (response.resetLink) {
                    // Demo build: no email provider configured, so the server returns the link.
                    this.showSuccess('Reset link created (demo mode, no email is sent): ' + window.location.origin + response.resetLink);
                } else {
                    this.showSuccess('If that email is registered, a reset link has been sent.');
                }
                if (typeof closeForgotPasswordModal === 'function') closeForgotPasswordModal();
                else { var ov = document.getElementById('forgotPasswordOverlay'); if (ov) ov.classList.remove('active'); }
            } else {
                this.showError(response.error || 'Failed to send reset email');
            }
        } catch (error) {
            this.showError('Network error. Please try again.');
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Send Reset Email';
        }
    }

    async handleResetPassword(event) {
        event.preventDefault();

        const newPassword = document.getElementById('newPassword').value;
        const confirmPassword = document.getElementById('confirmNewPassword').value;
        const token = this.getResetTokenFromURL();

        if (!newPassword || !confirmPassword) {
            this.showError('Please fill in all fields');
            return;
        }

        if (newPassword !== confirmPassword) {
            this.showError('Passwords do not match');
            return;
        }

        if (newPassword.length < 8) {
            this.showError('Password must be at least 8 characters');
            return;
        }

        try {
            const response = await this.resetPassword(token, newPassword);

            if (response.success) {
                this.showSuccess('Password reset successful! You can now login.');
                setTimeout(() => {
                    window.location.href = '/';
                }, 2000);
            } else {
                this.showError(response.error || 'Failed to reset password');
            }
        } catch (error) {
            this.showError('Network error. Please try again.');
        }
    }

    async sendResetEmail(email) {
        // Real request: the server issues a token (and, in this demo build, returns
        // the link directly since no email provider is configured).
        try {
            const res = await fetch('/api/auth/forgot-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                return { success: false, error: data.error || 'Failed to process reset request' };
            }
            return { success: true, resetLink: data.resetLink || null };
        } catch (e) {
            return { success: false, error: 'Network error. Please try again.' };
        }
    }

    async resetPassword(token, newPassword) {
        // Real reset: the token was issued by /api/auth/forgot-password and is checked on the server.
        try {
            const params = new URLSearchParams(window.location.search);
            const res = await fetch('/api/auth/reset-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token, email: params.get('email') || undefined, newPassword })
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.success) return { success: true };
            return { success: false, error: data.error || 'Failed to reset password' };
        } catch (e) {
            return { success: false, error: 'Network error. Please try again.' };
        }
    }

    getResetTokenFromURL() {
        const urlParams = new URLSearchParams(window.location.search);
        return urlParams.get('token');
    }

    showError(message) {
        if (typeof showAlert === 'function') {
            showAlert(message, 'error');
        } else {
            alert(message);
        }
    }

    showSuccess(message) {
        if (typeof showAlert === 'function') {
            showAlert(message, 'success');
        } else {
            alert(message);
        }
    }
}

// Global functions for modal management
function showForgotPasswordModal() {
    var ov = document.getElementById('forgotPasswordOverlay');
    if (ov) { ov.classList.add('active'); if (typeof lucide !== 'undefined') lucide.createIcons(); }
    var emailInput = document.getElementById('forgotEmail');
    if (emailInput) emailInput.focus();
}

function closeForgotPasswordModal() {
    var ov = document.getElementById('forgotPasswordOverlay');
    if (ov) ov.classList.remove('active');
}

// Initialize when DOM is loaded
document.addEventListener('DOMContentLoaded', function () {
    new ForgotPasswordManager();
});

// Export for use in other files
window.ForgotPasswordManager = ForgotPasswordManager;