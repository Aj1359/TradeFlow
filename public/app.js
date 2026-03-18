// app.js

const API_BASE = window.location.origin;

/**
 * Toast Notification System
 */
function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    // Add icon based on type
    const icon = type === 'success' ? '✓' : type === 'error' ? '✕' : 'ℹ';

    toast.innerHTML = `<span style="font-weight:bold; font-size:1.1rem">${icon}</span> <span>${message}</span>`;

    container.appendChild(toast);

    // Auto remove
    setTimeout(() => {
        toast.classList.add('toast-fade-out');
        setTimeout(() => toast.remove(), 400); // Wait for animation
    }, 4500);
}

/**
 * Result Box Manager
 */
function showResult(elementId, data, type = 'success') {
    const el = document.getElementById(elementId);

    // Reset classes
    el.className = `result show ${type}`;

    if (typeof data === 'string') {
        el.innerHTML = `<div>${data}</div>`;
    } else {
        // Pretty print JSON
        el.innerHTML = `<pre>${JSON.stringify(data, null, 2)}</pre>`;
    }
}

/**
 * Create User Handler
 */
document.getElementById('createUserForm').addEventListener('submit', async (e) => {
    e.preventDefault();

    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalText = submitBtn.innerHTML;
    submitBtn.innerHTML = 'Creating...';
    submitBtn.disabled = true;

    const name = document.getElementById('newUserName').value.trim();
    const initial_balance = Number(document.getElementById('newUserBalance').value);

    try {
        const res = await fetch(`${API_BASE}/users`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, initial_balance })
        });

        const data = await res.json();

        if (!res.ok) {
            throw new Error(data.error?.message || 'Failed to create user');
        }

        showToast(`Account created: ${data.data.name}`, 'success');

        // Auto-fill forms as a UX convenience for E2E testing
        if (!document.getElementById('senderId').value) {
            document.getElementById('senderId').value = data.data.id;
        } else if (!document.getElementById('receiverId').value && document.getElementById('senderId').value !== data.data.id) {
            document.getElementById('receiverId').value = data.data.id;
        }
        document.getElementById('balanceUserId').value = data.data.id;

        // Reset form
        e.target.reset();
        document.getElementById('newUserBalance').value = "500.00";

    } catch (err) {
        showToast(err.message, 'error');
    } finally {
        submitBtn.innerHTML = originalText;
        submitBtn.disabled = false;
    }
});

/**
 * Check Balance Handler
 */
document.getElementById('checkBalanceForm').addEventListener('submit', async (e) => {
    e.preventDefault();

    const btn = e.target.querySelector('button');
    const ogText = btn.innerHTML;
    btn.innerHTML = 'Fetching...';

    const userId = document.getElementById('balanceUserId').value.trim();

    try {
        const res = await fetch(`${API_BASE}/users/${userId}/balance`);
        const data = await res.json();

        if (!res.ok) {
            throw new Error(data.error?.message || 'Failed to fetch balance');
        }

        showResult('balanceResult', `
            <strong style="color:var(--primary); font-size:1.5rem">$${parseFloat(data.data.balance).toFixed(2)}</strong>
            <div style="font-size:0.85rem; color:var(--text-muted); margin-top:0.5rem">User ID: ${userId}</div>
        `, 'success');

    } catch (err) {
        showResult('balanceResult', err.message, 'error');
    } finally {
        btn.innerHTML = ogText;
    }
});

/**
 * Execute Transfer Handler
 */
document.getElementById('transferForm').addEventListener('submit', async (e) => {
    e.preventDefault();

    const btn = document.getElementById('transferBtn');
    const ogText = btn.innerHTML;
    btn.innerHTML = 'Processing Transfer...';
    btn.disabled = true;

    const sender_id = document.getElementById('senderId').value.trim();
    const receiver_id = document.getElementById('receiverId').value.trim();
    const amount = Number(document.getElementById('transferAmount').value);

    try {
        // Generate Idempotency Key
        const idempotency_key = 'tx-' + Date.now() + '-' + Math.random().toString(36).substring(2, 9);

        const res = await fetch(`${API_BASE}/transfer`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sender_id, receiver_id, amount, idempotency_key })
        });

        const data = await res.json();

        if (!res.ok) {
            throw new Error(data.error?.message || 'Transfer validation failed');
        }

        showToast(`$${amount.toFixed(2)} transfer successful!`, 'success');

        const statusHTML = `
            <strong>Status:</strong> ${data.data.status.toUpperCase()} <br>
            <strong>Tx ID:</strong> ${data.data.id} <br>
            ${data.cached ? '<span class="badge" style="margin-top:0.5rem; display:inline-block">CACHED IDEMPOTENCY HIT</span>' : ''}
        `;
        showResult('transferResult', statusHTML, 'success');

        // Auto refresh balance if it's currently showing one of these users
        const showingBalanceFor = document.getElementById('balanceUserId').value;
        if (showingBalanceFor === sender_id || showingBalanceFor === receiver_id) {
            document.getElementById('checkBalanceForm').dispatchEvent(new Event('submit'));
        }

    } catch (err) {
        showToast(err.message, 'error');
        showResult('transferResult', err.message, 'error');
    } finally {
        btn.innerHTML = ogText;
        btn.disabled = false;
    }
});

// Easter egg: greet user
console.log("%c TradeFlow UI Initialized", "color:#4ade80; font-size: 20px; font-weight: bold;");
