class RoleChangeApproval {
    constructor() {
        this.initStyles();
    }

    initStyles() {
        if (document.getElementById('role-approval-styles')) return;
        const style = document.createElement('style');
        style.id = 'role-approval-styles';
        style.textContent = `
            .approval-modal { position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.6); display: flex; justify-content: center; align-items: center; z-index: 10000; }
            .approval-content { background: white; border-radius: 8px; padding: 20px; max-width: 450px; width: 90%; }
            .approval-btn { background: #d32f2f; color: white; border: none; padding: 8px 16px; border-radius: 4px; cursor: pointer; margin: 4px; }
            .reject-btn { background: #666; }
        `;
        document.head.appendChild(style);
    }

    async requestRoleChange(targetWallet, newRole, reason) {
        const adminWallet = localStorage.getItem('currentWallet');
        if (!adminWallet) throw new Error('Admin not authenticated');
        if (adminWallet === targetWallet) throw new Error('Cannot change own role');

        const response = await fetch('/api/admin/role-change-request', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ adminWallet, targetWallet, newRole, reason })
        });
        return await response.json();
    }

    async getPendingRequests() {
        const adminWallet = localStorage.getItem('currentWallet');
        const response = await fetch(`/api/admin/role-change-requests?adminWallet=${adminWallet}`);
        return await response.json();
    }

    async approveRequest(requestId) {
        const adminWallet = localStorage.getItem('currentWallet');
        const response = await fetch('/api/admin/role-change-approve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ adminWallet, requestId })
        });
        return await response.json();
    }

    async rejectRequest(requestId, reason) {
        const adminWallet = localStorage.getItem('currentWallet');
        const response = await fetch('/api/admin/role-change-reject', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ adminWallet, requestId, reason })
        });
        return await response.json();
    }

    showApprovalDialog(request) {
        const modal = document.createElement('div');
        modal.className = 'approval-modal';
        modal.innerHTML = `
            <div class="approval-content">
                <h3>Role Change Approval</h3>
                <p><strong>Target:</strong> ${request.target_wallet.substring(0, 8)}...</p>
                <p><strong>Current:</strong> ${request.old_role} → <strong>New:</strong> ${request.new_role}</p>
                <p><strong>Requested by:</strong> ${request.requesting_admin.substring(0, 8)}...</p>
                ${request.reason ? `<p><strong>Reason:</strong> ${request.reason}</p>` : ''}
                <textarea id="rejectionReason" placeholder="Rejection reason (optional)" style="width: 100%; margin: 10px 0; padding: 8px;"></textarea>
                <div>
                    <button class="approval-btn" data-approve="1">
                        Approve
                    </button>
                    <button class="approval-btn reject-btn" data-reject="1">
                        Reject
                    </button>
                    <button class="approval-btn reject-btn" data-cancel="1">
                        Cancel
                    </button>
                </div>
            </div>
        `;
        
        modal.querySelector('[data-approve]').addEventListener('click', () => modal.handleApprove(request.id));
        modal.querySelector('[data-reject]').addEventListener('click', () => modal.handleReject(request.id));
        modal.querySelector('[data-cancel]').addEventListener('click', () => modal.remove());

        modal.handleApprove = async (id) => {
            try {
                await window.roleChangeApproval.approveRequest(id);
                modal.remove();
                location.reload();
            } catch (error) {
                alert('Error: ' + error.message);
            }
        };
        
        modal.handleReject = async (id) => {
            try {
                const reason = modal.querySelector('#rejectionReason').value;
                await window.roleChangeApproval.rejectRequest(id, reason);
                modal.remove();
                location.reload();
            } catch (error) {
                alert('Error: ' + error.message);
            }
        };
        
        document.body.appendChild(modal);
    }

    async renderPendingPanel(container) {
        try {
            const { requests } = await this.getPendingRequests();
            container.innerHTML = `
                <div style="background: white; border: 1px solid #ddd; border-radius: 8px; padding: 20px; margin: 20px 0;">
                    <h3>Pending Role Change Requests (${requests.length})</h3>
                    ${requests.length === 0 ? 
                        '<p style="color: #666; text-align: center; padding: 20px;">No pending requests</p>' :
                        requests.map(req => `
                            <div style="border: 1px solid #eee; border-radius: 6px; padding: 12px; margin: 10px 0; background: #f9f9f9;">
                                <div><strong>${req.target_wallet.substring(0, 8)}...</strong> : ${req.old_role} → ${req.new_role}</div>
                                <div style="font-size: 0.9em; color: #666; margin: 5px 0;">Requested by: ${req.requesting_admin.substring(0, 8)}...</div>
                                <button class="approval-btn" data-act="roleChangeApproval.showApprovalDialog" data-act-args='${actArgs(req)}'>
                                    Review
                                </button>
                            </div>
                        `).join('')
                    }
                </div>
            `;
        } catch (error) {
            container.innerHTML = '<div style="color: red;">Error loading requests</div>';
        }
    }
}

window.roleChangeApproval = new RoleChangeApproval();