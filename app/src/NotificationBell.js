import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { notificationsService } from './notificationsService';
import { getCurrency } from './currency';
import './NotificationBell.css';

const timeAgo = (n) => {
  const ms = n.createdDate?.seconds ? n.createdDate.seconds * 1000 : new Date(n.createdDate).getTime();
  const mins = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
};

const TYPE_ICON = {
  payment: '⇄',
  'member-added': '+',
  reminder: '!',
};

const NotificationBell = () => {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!user) return undefined;
    return notificationsService.subscribe(user.uid, setItems);
  }, [user]);

  useEffect(() => {
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const unread = items.filter((n) => !n.read).length;

  return (
    <div className="nb" ref={ref}>
      <button className="nb-btn" onClick={() => setOpen((o) => !o)} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} aria-expanded={open}>
        <svg viewBox="0 0 24 24" aria-hidden><g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></g></svg>
        {unread > 0 && <span className="nb-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="nb-panel" role="menu">
          <div className="nb-head">
            <strong>Notifications</strong>
            {unread > 0 && (
              <button className="nb-link" onClick={() => notificationsService.markAllRead(items)}>Mark all read</button>
            )}
          </div>
          {items.length === 0 ? (
            <div className="nb-empty">No notifications yet.</div>
          ) : (
            <ul className="nb-list">
              {items.map((n) => (
                <li key={n.id} className={`nb-item ${n.read ? '' : 'unread'}`} onClick={() => !n.read && notificationsService.markRead(n.id)}>
                  <div className={`nb-icon ${n.type || ''}`} aria-hidden>{n.type === 'expense' ? getCurrency(n.currency).symbol : (TYPE_ICON[n.type] || '•')}</div>
                  <div className="nb-text">
                    <div className="nb-msg">{n.message}</div>
                    <div className="nb-meta">{n.groupName ? `${n.groupName} · ` : ''}{timeAgo(n)}</div>
                  </div>
                  {!n.read && <span className="nb-dot" aria-label="Unread" />}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
