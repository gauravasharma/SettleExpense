import React, { useState, useEffect } from 'react';
import './ConfirmDialog.css';
import './SettleDialog.css';
import { useAuth } from './AuthContext';
import { getCurrency, formatMoney } from './currency';

// `currency` is the group's currency; falls back to the viewer's.
const SettleDialog = ({ from, to, maxAmount, currency: groupCur, busy, onConfirm, onCancel }) => {
  const { currency } = useAuth();
  const cur = getCurrency(groupCur || currency);
  const money = (n) => formatMoney(n, cur.code);
  const [value, setValue] = useState(maxAmount.toFixed(2));
  const [method, setMethod] = useState(cur.methods[0]);
  const [otherText, setOtherText] = useState('');
  const amount = Number(value);
  const valid = amount > 0 && amount <= maxAmount + 0.001 && (method !== 'Other' || otherText.trim() !== '');

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onCancel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel, busy]);

  const submit = (e) => {
    e.preventDefault();
    if (valid && !busy) onConfirm(Math.round(amount * 100) / 100, method === 'Other' ? otherText.trim() : method);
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
        <label className="sd-label" htmlFor="sd-amount">Amount paid ({cur.code})</label>
        <div className="sd-input-wrap">
          <span className="sd-prefix">{cur.symbol}</span>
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
        {(amount <= 0 || amount > maxAmount + 0.001) && value !== '' && (
          <div className="sd-error">Enter an amount between {money(0.01)} and {money(maxAmount)}.</div>
        )}
        <label className="sd-label sd-label-gap">Paid via</label>
        <div className="sd-methods" role="radiogroup" aria-label="Payment method">
          {cur.methods.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={method === m}
              className={`sd-method ${method === m ? 'active' : ''}`}
              onClick={() => setMethod(m)}
            >
              {m}
            </button>
          ))}
        </div>
        {method === 'Other' && (
          <input
            className="sd-input sd-other"
            type="text"
            maxLength={40}
            placeholder={cur.otherHint}
            value={otherText}
            onChange={(e) => setOtherText(e.target.value)}
            autoFocus
          />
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
