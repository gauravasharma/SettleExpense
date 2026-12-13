import React, { useState, useEffect } from 'react';
import './ConfirmDialog.css';
import './SettleDialog.css';

const money = (n) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

const SettleDialog = ({ from, to, maxAmount, busy, onConfirm, onCancel }) => {
  const [value, setValue] = useState(maxAmount.toFixed(2));
  const amount = Number(value);
  const valid = amount > 0 && amount <= maxAmount + 0.001;

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onCancel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel, busy]);

  const submit = (e) => {
    e.preventDefault();
    if (valid && !busy) onConfirm(Math.round(amount * 100) / 100);
  };

  return (
    <div className="cd-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel(); }}>
      <form className="cd-dialog" role="dialog" aria-modal="true" aria-labelledby="sd-title" onSubmit={submit}>
        <div className="cd-icon sd-icon" aria-hidden>
          <svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 7h11l-3-3M17 17H6l3 3" /></g></svg>
        </div>
        <h3 id="sd-title" className="cd-title">Settle up</h3>
        <p className="cd-msg">
          Record a payment from <strong>{from.displayName}</strong> to <strong>{to.displayName}</strong>.
          Outstanding: <strong>{money(maxAmount)}</strong>.
        </p>
        <label className="sd-label" htmlFor="sd-amount">Amount paid (USD)</label>
        <div className="sd-input-wrap">
          <span className="sd-prefix">$</span>
          <input
            id="sd-amount"
            className="sd-input"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0.01"
            max={maxAmount}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoFocus
          />
        </div>
        {!valid && value !== '' && (
          <div className="sd-error">Enter an amount between $0.01 and {money(maxAmount)}.</div>
        )}
        <div className="cd-actions" style={{ marginTop: '1.25rem' }}>
          <button type="button" className="cd-btn cd-cancel" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="submit" className="cd-btn sd-confirm" disabled={!valid || busy}>
            {busy ? 'Saving...' : 'Record payment'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default SettleDialog;
