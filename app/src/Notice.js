import React, { useEffect, useState } from 'react';
import './ConfirmDialog.css';

let listener = null;
let toastListener = null;

// Small message that fades away by itself (no click needed). type: 'success' | 'warning' | 'error'
export const toast = (message, type = 'success') => {
  if (toastListener) toastListener({ message, type, id: Date.now() });
  else console.info(message);
};

// Drop-in replacement for window.alert. Type is inferred when not given:
// "success" in the text => success, a message starting with "Please" => warning (validation), otherwise error.
export const notify = (message, type) => {
  const t = type || (/success/i.test(message) ? 'success' : /^please/i.test(message) ? 'warning' : 'error');
  if (listener) listener({ message, type: t });
  else console.warn(message);
};

export const NoticeHost = () => {
  const [notice, setNotice] = useState(null);
  const [toastMsg, setToastMsg] = useState(null);

  useEffect(() => {
    toastListener = setToastMsg;
    return () => { toastListener = null; };
  }, []);

  useEffect(() => {
    if (!toastMsg) return undefined;
    const t = setTimeout(() => setToastMsg(null), 4500);
    return () => clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    listener = setNotice;
    return () => { listener = null; };
  }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' || e.key === 'Enter') setNotice(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [notice]);

  const toastEl = toastMsg && (
    <div className={`nt-toast nt-toast-${toastMsg.type}`} role="status" aria-live="polite" onClick={() => setToastMsg(null)}>
      <span className="nt-toast-icon" aria-hidden>{toastMsg.type === 'success' ? '✓' : toastMsg.type === 'error' ? '✕' : '!'}</span>
      <span>{toastMsg.message}</span>
    </div>
  );
  if (!notice) return toastEl || null;
  const ok = notice.type === 'success';
  const warn = notice.type === 'warning';
  const close = () => setNotice(null);

  return (
    <>
    {toastEl}
    <div className="cd-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="cd-dialog" role="alertdialog" aria-modal="true" aria-describedby="nt-msg">
        <div className={`cd-icon ${ok ? 'cd-icon-ok' : warn ? 'cd-icon-warn' : ''}`} aria-hidden>
          <svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {ok ? <path d="M5 13l4 4L19 7" /> : <><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></>}
          </g></svg>
        </div>
        <h3 className="cd-title">{ok ? 'Success' : warn ? 'Please check your input' : 'Something went wrong'}</h3>
        <p id="nt-msg" className="cd-msg">{notice.message}</p>
        <div className="cd-actions">
          <button className={`cd-btn ${ok || warn ? 'sd-confirm' : 'cd-confirm'}`} onClick={close} autoFocus>OK</button>
        </div>
      </div>
    </div>
    </>
  );
};
