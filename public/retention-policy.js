// Retention Policy Management JavaScript
let currentUser = null;
let retentionPolicies = [];

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
    const rawUser = localStorage.getItem('currentUser');
    try { currentUser = rawUser ? JSON.parse(rawUser) : null; } catch (e) { currentUser = rawUser; }
    if (!currentUser) {
        window.location.href = 'index.html';
        return;
    }
    
    await loadRetentionPolicies();
    await loadEvidenceExpiry();
    setupCronJob();
});

// Load retention policies
async function loadRetentionPolicies() {
    try {
        const response = await fetch('/api/retention-policies');
        const data = await response.json();
        
        if (data.success) {
            retentionPolicies = data.policies;
            displayPolicies();
            populatePolicySelects();
        }
    } catch (error) {
        console.error('Error loading policies:', error);
    }
}

// Display policies
function displayPolicies() {
    const container = document.getElementById('policiesList');
    const pc = document.getElementById('retPolicyCount');
    if (pc) pc.textContent = retentionPolicies.length;
    container.innerHTML = retentionPolicies.map(policy => `
        <div class="policy-card">
            <h4>${policy.name}</h4>
            <p><strong>Case Type:</strong> ${policy.case_type}</p>
            <p><strong>Retention:</strong> ${policy.retention_days} days (${Math.round(policy.retention_days/365)} years)</p>
            <p><strong>Method:</strong> ${policy.archive_method}</p>
            <p><strong>Jurisdiction:</strong> ${policy.jurisdiction || 'N/A'}</p>
            <p><strong>Law Reference:</strong> ${policy.law_reference || 'N/A'}</p>
            <div class="policy-actions">
                <button data-act="editPolicy" data-act-args='${actArgs(policy.id)}' class="btn btn-secondary">Edit</button>
                <button data-act="deletePolicy" data-act-args='${actArgs(policy.id)}' class="btn btn-danger">Delete</button>
            </div>
        </div>
    `).join('');
}

// Load evidence expiry information
async function loadEvidenceExpiry() {
    try {
        const filter = document.getElementById('expiryFilter').value;
        const response = await fetch(`/api/evidence/expiry?filter=${filter}`);
        const data = await response.json();
        
        if (data.success) {
            displayEvidenceExpiry(data.evidence);
        }
    } catch (error) {
        console.error('Error loading evidence expiry:', error);
    }
}

// Display evidence expiry
function displayEvidenceExpiry(evidence) {
    const container = document.getElementById('evidenceExpiryList');
    
    if (!evidence.length) {
        container.innerHTML = '<div class="mgr-empty"><div class="me-ic"><i data-lucide="hourglass"></i></div><b>No evidence found</b><span>Nothing matches the selected filter</span></div>';
        if (window.ManagerTheme) window.ManagerTheme.refreshIcons();
        return;
    }
    
    container.innerHTML = evidence.map(item => {
        const daysUntilExpiry = item.expiry_date ? 
            Math.ceil((new Date(item.expiry_date) - new Date()) / (1000 * 60 * 60 * 24)) : null;
        
        let statusClass = 'status-active';
        let statusText = 'Active';
        
        if (item.legal_hold) {
            statusClass = 'legal-hold';
            statusText = 'Legal Hold';
        } else if (daysUntilExpiry !== null) {
            if (daysUntilExpiry < 0) {
                statusClass = 'status-expired';
                statusText = `Expired ${Math.abs(daysUntilExpiry)} days ago`;
            } else if (daysUntilExpiry <= 30) {
                statusClass = 'status-warning';
                statusText = `Expires in ${daysUntilExpiry} days`;
            }
        }
        
        return `
            <div class="evidence-item ${statusClass}">
                <h4>${item.title}</h4>
                <p><strong>Case:</strong> ${item.case_id}</p>
                <p><strong>Status:</strong> <span class="${statusClass}">${statusText}</span></p>
                <p><strong>Expiry Date:</strong> ${item.expiry_date ? new Date(item.expiry_date).toLocaleDateString() : 'Not set'}</p>
                <div class="evidence-actions">
                    ${!item.legal_hold ? `<button data-act="setLegalHold" data-act-args='${actArgs(item.id, true)}' class="btn btn-warning">Set Legal Hold</button>` : 
                      `<button data-act="setLegalHold" data-act-args='${actArgs(item.id, false)}' class="btn btn-secondary">Remove Legal Hold</button>`}
                    <button data-act="updateRetentionPolicy" data-act-args='${actArgs(item.id)}' class="btn btn-primary">Update Policy</button>

                </div>
            </div>
        `;
    }).join('');
}

// Create retention policy
async function createRetentionPolicy() {
    const formData = {
        name: document.getElementById('policyName').value,
        caseType: document.getElementById('caseType').value,
        retentionDays: parseInt(document.getElementById('retentionDays').value),
        archiveMethod: document.getElementById('archiveMethod').value,
        jurisdiction: document.getElementById('jurisdiction').value,
        lawReference: document.getElementById('lawReference').value,
        userWallet: currentUser.wallet_address
    };
    
    try {
        const response = await fetch('/api/retention-policies', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(formData)
        });
        
        const data = await response.json();
        if (data.success) {
            closeModal('createPolicyModal');
            await loadRetentionPolicies();
            showNotification('Retention policy created successfully', 'success');
        } else {
            showNotification(data.error, 'error');
        }
    } catch (error) {
        showNotification('Error creating policy', 'error');
    }
}

// Set legal hold
async function setLegalHold(evidenceId, hold) {
    try {
        const response = await fetch(`/api/evidence/${evidenceId}/legal-hold`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ legalHold: hold })
        });
        
        const data = await response.json();
        if (data.success) {
            await loadEvidenceExpiry();
            showNotification(`Legal hold ${hold ? 'set' : 'removed'} successfully`, 'success');
        }
    } catch (error) {
        showNotification('Error updating legal hold', 'error');
    }
}

// Apply bulk retention policy
async function applyBulkPolicy() {
    const policyId = document.getElementById('bulkPolicySelect').value;
    const evidenceIds = document.getElementById('evidenceIds').value
        .split(',').map(id => parseInt(id.trim())).filter(id => !isNaN(id));
    
    try {
        const response = await fetch('/api/evidence/bulk-retention', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                policyId: parseInt(policyId),
                evidenceIds
            })
        });
        
        const data = await response.json();
        if (data.success) {
            closeModal('bulkPolicyModal');
            await loadEvidenceExpiry();
            showNotification(`Policy applied to ${data.updated} evidence items`, 'success');
        }
    } catch (error) {
        showNotification('Error applying bulk policy', 'error');
    }
}

// Generate retention report (client-side CSV export)
async function generateRetentionReport() {
    try {
        const filter = document.getElementById('expiryFilter') ? document.getElementById('expiryFilter').value : 'all';
        const response = await fetch(`/api/evidence/expiry?filter=${filter}`);
        const data = await response.json();
        if (!data.success) throw new Error(data.error || 'Failed to load report data');

        const rows = [['Evidence ID', 'Title', 'Case ID', 'Status', 'Legal Hold', 'Expiry Date']];
        (data.evidence || []).forEach(item => {
            rows.push([
                item.id,
                (item.title || '').replace(/"/g, '""'),
                item.case_id || '',
                item.status || '',
                item.legal_hold ? 'yes' : 'no',
                item.expiry_date || ''
            ]);
        });
        const csv = rows.map(r => r.map(c => `"${String(c)}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `retention_report_${new Date().toISOString().split('T')[0]}.csv`;
        a.click();
        window.URL.revokeObjectURL(url);
        showNotification('Report generated successfully', 'success');
    } catch (error) {
        showNotification('Error generating report: ' + error.message, 'error');
    }
}

// Edit a retention policy
async function editPolicy(policyId) {
    const policy = retentionPolicies.find(p => p.id === policyId);
    if (!policy) { showNotification('Policy not found', 'error'); return; }

    const name = prompt('Policy name:', policy.name);
    if (name === null) return;
    const retentionDays = prompt('Retention period (days):', policy.retention_days);
    if (retentionDays === null) return;
    const jurisdiction = prompt('Jurisdiction:', policy.jurisdiction || '');
    if (jurisdiction === null) return;

    try {
        const response = await fetch(`/api/retention-policies/${policyId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: name.trim() || policy.name,
                retentionDays: parseInt(retentionDays, 10) || policy.retention_days,
                jurisdiction: jurisdiction.trim()
            })
        });
        const data = await response.json();
        if (data.success) {
            await loadRetentionPolicies();
            showNotification('Policy updated successfully', 'success');
        } else {
            showNotification(data.error || 'Failed to update policy', 'error');
        }
    } catch (error) {
        showNotification('Error updating policy', 'error');
    }
}

// Delete (deactivate) a retention policy
async function deletePolicy(policyId) {
    const policy = retentionPolicies.find(p => p.id === policyId);
    if (!confirm(`Delete retention policy "${policy ? policy.name : policyId}"? This cannot be undone.`)) return;

    try {
        const response = await fetch(`/api/retention-policies/${policyId}`, { method: 'DELETE' });
        const data = await response.json();
        if (data.success) {
            await loadRetentionPolicies();
            showNotification('Policy deleted successfully', 'success');
        } else {
            showNotification(data.error || 'Failed to delete policy', 'error');
        }
    } catch (error) {
        showNotification('Error deleting policy', 'error');
    }
}

// Apply a retention policy to a single evidence item
async function updateRetentionPolicy(evidenceId) {
    if (!retentionPolicies.length) { showNotification('No retention policies available', 'error'); return; }
    const menu = retentionPolicies.map((p, i) => `${i + 1}. ${p.name} (${p.retention_days} days)`).join('\n');
    const choice = prompt(`Select a policy to apply to evidence #${evidenceId}:\n${menu}`);
    if (choice === null) return;
    const policy = retentionPolicies[parseInt(choice, 10) - 1];
    if (!policy) { showNotification('Invalid selection', 'error'); return; }

    try {
        const response = await fetch('/api/evidence/bulk-retention', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ policyId: policy.id, evidenceIds: [evidenceId] })
        });
        const data = await response.json();
        if (data.success) {
            await loadEvidenceExpiry();
            showNotification(`Policy "${policy.name}" applied to evidence #${evidenceId}`, 'success');
        } else {
            showNotification(data.error || 'Failed to apply policy', 'error');
        }
    } catch (error) {
        showNotification('Error applying policy', 'error');
    }
}

// Setup cron job simulation for expiry checks
function setupCronJob() {
    // Check for expiring evidence every hour
    setInterval(checkExpiringEvidence, 60 * 60 * 1000);
    checkExpiringEvidence(); // Initial check
}

// Check for expiring evidence
async function checkExpiringEvidence() {
    try {
        const response = await fetch('/api/evidence/check-expiry', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userWallet: currentUser.wallet_address })
        });
        
        const data = await response.json();
        if (data.notifications_sent > 0) {
        }
    } catch (error) {
        console.error('Error checking expiring evidence:', error);
    }
}

// Utility functions
function showCreatePolicyModal() {
    document.getElementById('createPolicyModal').style.display = 'block';
}

function showBulkPolicyModal() {
    document.getElementById('bulkPolicyModal').style.display = 'block';
}

// Create a legal hold covering multiple evidence items
async function showBulkLegalHoldModal() {
    const idsInput = prompt('Enter evidence IDs to place on legal hold (comma-separated):');
    if (idsInput === null) return;
    const evidenceIds = idsInput.split(',').map(id => parseInt(id.trim(), 10)).filter(id => !isNaN(id));
    if (!evidenceIds.length) { showNotification('No valid evidence IDs entered', 'error'); return; }

    const reason = prompt('Reason for the legal hold:');
    if (!reason || !reason.trim()) { showNotification('A reason is required', 'error'); return; }

    try {
        const response = await fetch('/api/legal-holds', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ evidenceIds, reason: reason.trim() })
        });
        const data = await response.json();
        if (response.ok && (data.success || data.hold)) {
            await loadEvidenceExpiry();
            showNotification(`Legal hold applied to ${evidenceIds.length} evidence item(s)`, 'success');
        } else {
            showNotification(data.error || 'Failed to create legal hold', 'error');
        }
    } catch (error) {
        showNotification('Error creating legal hold', 'error');
    }
}

function closeModal(modalId) {
    document.getElementById(modalId).style.display = 'none';
}

function populatePolicySelects() {
    const select = document.getElementById('bulkPolicySelect');
    select.innerHTML = retentionPolicies.map(policy => 
        `<option value="${policy.id}">${policy.name} (${policy.retention_days} days)</option>`
    ).join('');
}

function showNotification(message, type) {
    // Simple notification system
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.textContent = message;
    notification.style.cssText = `
        position: fixed; top: 20px; right: 20px; z-index: 1000;
        padding: 15px; border-radius: 5px; color: white;
        background: ${type === 'success' ? '#10b981' : '#ef4444'};
    `;
    document.body.appendChild(notification);
    setTimeout(() => notification.remove(), 3000);
}