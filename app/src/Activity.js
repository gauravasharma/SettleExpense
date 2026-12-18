import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { groupsService } from './groupsService';
import { formatMoney, groupCurrency, getCurrency } from './currency';
import { getExpenseShares } from './splitUtils';
import './Activity.css';

const ms = (d) => (d?.seconds ? d.seconds * 1000 : new Date(d).getTime() || 0);
const when = (d) => new Date(ms(d)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

// Activity = a ledger of every expense and payment in all of your groups,
// newest first, showing what each entry means for you.
const buildEntries = (groups, uid) => {
  const out = [];
  groups.forEach((group) => {
    const members = group.members || [];
    const cur = groupCurrency(group);
    (group.expenses || []).forEach((e) => {
      const total = Number(e.amount) || 0;
      const payer = e.addedBy || {};
      const mine = getExpenseShares(e, members).find((s) => s.member.uid === uid);
      const myShare = mine ? mine.share : 0;
      let effect = 0; // + you lent, - you owe
      if (payer.uid === uid) effect = total - myShare;
      else effect = -myShare;
      out.push({
        id: `e-${group.id}-${e.id}`, kind: 'expense', time: ms(e.createdDate), group: group.name,
        title: e.title, who: payer.uid === uid ? 'You' : (payer.displayName || 'Someone'), total, effect, cur,
      });
    });
    (group.settlements || []).forEach((s) => {
      const total = Number(s.amount) || 0;
      let effect = 0;
      if (s.from?.uid === uid) effect = total;
      else if (s.to?.uid === uid) effect = -total;
      out.push({
        id: `s-${group.id}-${s.id}`, kind: 'payment', time: ms(s.createdDate), group: group.name,
        from: s.from?.uid === uid ? 'You' : s.from?.displayName, to: s.to?.uid === uid ? 'you' : s.to?.displayName,
        method: s.method, total, effect, cur, involved: s.from?.uid === uid || s.to?.uid === uid,
      });
    });
  });
  return out.sort((a, b) => b.time - a.time).slice(0, 100);
};

const Activity = () => {
  const { user } = useAuth();
  const [groups, setGroups] = useState([]);

  useEffect(() => {
    if (!user) return undefined;
    return groupsService.getUserGroups(user.uid, setGroups);
  }, [user]);

  const entries = useMemo(() => (user ? buildEntries(groups, user.uid) : []), [groups, user]);

  if (entries.length === 0) {
    return <p className="act-empty">No activity yet. Expenses and payments from all your groups show up here.</p>;
  }

  return (
    <ul className="act-list">
      {entries.map((n) => (
        <li key={n.id} className="act-item">
          <div className={`act-icon ${n.kind}`} aria-hidden>{n.kind === 'expense' ? getCurrency(n.cur).symbol : '⇄'}</div>
          <div className="act-body">
            <div className="act-msg">
              {n.kind === 'expense'
                ? <><strong>{n.who}</strong> paid {formatMoney(n.total, n.cur)} for <strong>{n.title}</strong></>
                : <><strong>{n.from}</strong> paid <strong>{n.to}</strong> {formatMoney(n.total, n.cur)}</>}
            </div>
            <div className="act-meta">{n.group} · {when(n.time)}{n.method ? ` · via ${n.method}` : ''}</div>
          </div>
          <div className={`act-effect ${n.effect > 0 ? 'positive' : n.effect < 0 ? 'negative' : ''}`}>
            {n.effect === 0 ? <span className="act-none">{n.kind === 'payment' && !n.involved ? 'not you' : 'no impact'}</span> : (
              <>
                <div className="act-effect-label">
                  {n.kind === 'expense' ? (n.effect > 0 ? 'you lent' : 'you owe') : (n.effect > 0 ? 'you paid' : 'you received')}
                </div>
                <div className="act-effect-amt num">{formatMoney(Math.abs(n.effect), n.cur)}</div>
              </>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
};

export default Activity;
