import React, { useState, useEffect, useRef, useMemo } from 'react';
import { notify } from './Notice';
import { useAuth } from './AuthContext';
import { friendsService } from './friendsService';
import { groupsService } from './groupsService';
import { getExpenseShares, computeGroupTotalBalances } from './splitUtils';
import { recordSettlement } from './settleUp';
import { formatMoney, groupCurrency, getCurrency } from './currency';
import SettleDialog from './SettleDialog';
import Flag from './Flag';
import { db } from './firebase';
import { doc, getDoc } from 'firebase/firestore';
import './Friends.css';

const Friends = () => {
  const { user, currency } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [friends, setFriends] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [tabSel, setTabSel] = useState(null);
  const [expandedUid, setExpandedUid] = useState(null);
  const [settleTarget, setSettleTarget] = useState(null);
  const [friendCur, setFriendCur] = useState({}); // uid -> currency, for the country flag

  useEffect(() => {
    if (!user) return;

    // Subscribe to friends list
    const unsubscribeFriends = friendsService.getFriends(user.uid, (friendsData) => {
      setFriends(friendsData);
    });

    // Subscribe to user's groups
    const unsubscribeGroups = groupsService.getUserGroups(user.uid, (groupsData) => {
      setGroups(groupsData);
    });

    return () => {
      unsubscribeFriends();
      unsubscribeGroups();
    };
  }, [user]);

  // Friend records don't carry currency; read it from each friend's user doc once.
  useEffect(() => {
    if (!user) return undefined;
    const uids = friends
      .map((f) => (f.senderId === user.uid ? f.receiverData : f.senderData)?.uid)
      .filter((uid) => uid && !(uid in friendCur));
    if (uids.length === 0) return undefined;
    let cancelled = false;
    Promise.all(uids.map((uid) => getDoc(doc(db, 'users', uid))
      .then((snap) => [uid, snap.exists() ? snap.data().currency || null : null])
      .catch(() => [uid, null])))
      .then((pairs) => { if (!cancelled) setFriendCur((prev) => ({ ...prev, ...Object.fromEntries(pairs) })); });
    return () => { cancelled = true; };
  }, [friends, user, friendCur]);

  const allUsersRef = useRef(null);

  // Live search: match name or email as the user types. Only people in your country
  // (same currency) are suggested; anyone else needs their exact email address.
  useEffect(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        if (!allUsersRef.current) {
          allUsersRef.current = await friendsService.getAllUsers();
        }
        if (cancelled) return;
        const matches = allUsersRef.current
          .filter((u) => {
            if (u.uid === user.uid) return false;
            const isFriend = friends.some((fr) =>
              (fr.senderId === user.uid && fr.receiverId === u.uid) ||
              (fr.receiverId === user.uid && fr.senderId === u.uid)
            );
            if (isFriend) return false;
            const name = (u.displayName || '').toLowerCase();
            const email = (u.email || '').toLowerCase();
            if (getCurrency(u.currency).code !== currency) return email === term;
            return name.includes(term) || email.includes(term);
          })
          .sort((x, y) => {
            // names that start with the term come first
            const xs = (x.displayName || '').toLowerCase().startsWith(term) ? 0 : 1;
            const ys = (y.displayName || '').toLowerCase().startsWith(term) ? 0 : 1;
            return xs - ys || (x.displayName || '').localeCompare(y.displayName || '');
          })
          .slice(0, 8);
        setSearchResults(matches);
      } catch (error) {
        console.error('Search failed:', error);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 200);

    return () => { cancelled = true; clearTimeout(timer); };
  }, [searchQuery, friends, user, currency]);

  const handleAddFriend = async (friendData) => {
    setLoading(true);
    try {
      await friendsService.addFriend(user.uid, friendData.uid, {
        currentUserName: user.displayName,
        currentUserEmail: user.email,
        currentUserPhoto: user.photoURL,
        friendName: friendData.displayName,
        friendEmail: friendData.email,
        friendPhoto: friendData.photoURL
      });
      setSearchResults(searchResults.filter(result => result.uid !== friendData.uid));
      setSearchQuery('');
    } catch (error) {
      console.error('Failed to add friend:', error);
      notify(error.message || 'Failed to add friend. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const fmt = (n, code) => formatMoney(Math.abs(n), code);
  const timeOf = (d) => (d?.seconds ? d.seconds * 1000 : new Date(d).getTime() || 0);
  const ago = (t) => {
    const days = Math.floor((Date.now() - t) / 86400000);
    if (days < 1) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 30) return `${days}d ago`;
    if (days < 365) return `${Math.floor(days / 30)}mo ago`;
    return `${Math.floor(days / 365)}y ago`;
  };

  const span = (t) => {
    const days = Math.floor((Date.now() - t) / 86400000);
    if (days < 1) return 'today';
    if (days < 30) return `${days}d`;
    if (days < 365) return `${Math.floor(days / 30)}mo`;
    return `${Math.floor(days / 365)}y`;
  };

  // Per-friend picture built from the shared groups: net balance, per-group
  // breakdown, last activity, number of shared expenses and oldest unsettled item.
  const people = useMemo(() => {
    if (!user) return [];
    const info = {};
    friends.forEach((f) => {
      const data = f.senderId === user.uid ? f.receiverData : f.senderData;
      info[data.uid] = { id: f.id, data, byCur: {}, groups: [], groupCount: 0, shared: 0, last: 0, oldest: Infinity };
    });
    groups.forEach((group) => {
      const members = group.members || [];
      if (!members.some((m) => m.uid === user.uid)) return;
      const cur = groupCurrency(group);
      const pairs = computeGroupTotalBalances(group);
      const involves = (e, uid) => e.addedBy?.uid === uid || getExpenseShares(e, members).some((x) => x.member.uid === uid);
      Object.values(info).forEach((p) => {
        if (!members.some((m) => m.uid === p.data.uid)) return;
        p.groupCount += 1;
        let amt = 0;
        pairs.forEach((b) => {
          if (b.from.uid === user.uid && b.to.uid === p.data.uid) amt -= b.amount;
          else if (b.from.uid === p.data.uid && b.to.uid === user.uid) amt += b.amount;
        });
        amt = Math.round(amt * 100) / 100;
        const shared = (group.expenses || []).filter((e) => Number(e.amount) && involves(e, user.uid) && involves(e, p.data.uid));
        p.shared += shared.length;
        shared.forEach((e) => { p.last = Math.max(p.last, timeOf(e.createdDate)); });
        (group.settlements || []).forEach((st) => {
          const ids = [st.from?.uid, st.to?.uid];
          if (ids.includes(user.uid) && ids.includes(p.data.uid)) p.last = Math.max(p.last, timeOf(st.createdDate));
        });
        if (amt !== 0) {
          p.groups.push({ group, amount: amt, cur });
          p.byCur[cur] = (p.byCur[cur] || 0) + amt;
          shared.forEach((e) => { p.oldest = Math.min(p.oldest, timeOf(e.createdDate)); });
        }
      });
    });
    // Balances are kept per currency and never added across currencies.
    // `bal` = [[code, amount]] with + meaning they owe you.
    return Object.values(info).map((p) => ({
      ...p,
      bal: Object.entries(p.byCur)
        .map(([c, a]) => [c, Math.round(a * 100) / 100])
        .filter(([, a]) => a !== 0)
    }));
  }, [friends, groups, user]);

  // Size of a person's balance in one direction; your own currency ranks first.
  const part = (p, sgn, mine) => p.bal.reduce((s, [c, a]) => (Math.sign(a) === sgn && (c === currency) === mine ? s + Math.abs(a) : s), 0);
  const bySize = (sgn) => (a, b) => (part(b, sgn, true) - part(a, sgn, true)) || (part(b, sgn, false) - part(a, sgn, false));
  const owesYou = people.filter((p) => p.bal.some(([, a]) => a > 0)).sort(bySize(1));
  const youOwe = people.filter((p) => p.bal.some(([, a]) => a < 0)).sort(bySize(-1));
  const settled = people.filter((p) => p.bal.length === 0);
  const sumBy = (list, sgn) => {
    const out = {};
    list.forEach((p) => p.bal.forEach(([c, a]) => { if (Math.sign(a) === sgn) out[c] = (out[c] || 0) + Math.abs(a); }));
    return out;
  };
  const totalOwedToYou = sumBy(owesYou, 1);
  const totalYouOwe = sumBy(youOwe, -1);
  const net = {};
  [...Object.keys(totalOwedToYou), ...Object.keys(totalYouOwe)].forEach((c) => {
    net[c] = Math.round(((totalOwedToYou[c] || 0) - (totalYouOwe[c] || 0)) * 100) / 100;
  });
  const hasBalance = owesYou.length + youOwe.length > 0;
  // [[code, amount]] for a totals tile; shows a zero in your currency when empty
  const lines = (map) => {
    const list = Object.entries(map).filter(([, a]) => a !== 0)
      .sort(([a], [b]) => (a === currency ? -1 : b === currency ? 1 : a.localeCompare(b)));
    return list.length ? list : [[currency, 0]];
  };
  const tone = (list) => (list.every(([, a]) => a > 0) ? 'positive' : list.every(([, a]) => a < 0) ? 'negative' : '');

  const mine = (m) => m[currency] || 0;
  const defaultTab = hasBalance
    ? (owesYou.length && (!youOwe.length || mine(totalOwedToYou) >= mine(totalYouOwe)) ? 'owes' : 'owe')
    : 'all';
  const tab = tabSel || defaultTab;
  const byName = (a, b) => (a.data.displayName || '').localeCompare(b.data.displayName || '');
  const lists = { owes: owesYou, owe: youOwe, all: [...owesYou, ...youOwe, ...[...settled].sort(byName)] };
  const rows = lists[tab] || [];

  const me = { uid: user.uid, displayName: user.displayName || user.email };
  const openSettle = (person, entry) => {
    const friendParty = { uid: person.data.uid, displayName: person.data.displayName };
    const iPay = entry.amount < 0;
    setSettleTarget({
      group: entry.group,
      from: iPay ? me : friendParty,
      to: iPay ? friendParty : me,
      amount: Math.abs(entry.amount)
    });
  };
  const handleSettleClick = (person) => {
    if (person.groups.length === 1) openSettle(person, person.groups[0]);
    else setExpandedUid(expandedUid === person.data.uid ? null : person.data.uid);
  };
  const handleRecord = async (amount, method) => {
    if (!settleTarget) return;
    setLoading(true);
    try {
      const { group, from, to } = settleTarget;
      const { allSettled } = await recordSettlement({ group, from, to, amount, method, user });
      if (allSettled) notify(`Everyone is settled up in "${group.name}". The group moved to Settled.`, 'success');
      setSettleTarget(null);
    } catch (error) {
      console.error('Failed to record settlement:', error);
      notify('Failed to record payment. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const renderRow = (p) => {
    const open = expandedUid === p.data.uid;
    const sub = [
      p.groupCount === 0 ? 'No shared groups' : `${p.groupCount} ${p.groupCount === 1 ? 'group' : 'groups'}`,
      p.shared > 0 ? `${p.shared} ${p.shared === 1 ? 'expense' : 'expenses'}` : null,
      p.last ? ago(p.last) : null
    ].filter(Boolean).join(' \u00b7 ');
    const tag = p.bal.length > 0 && p.oldest !== Infinity ? `Unpaid for ${span(p.oldest)}` : null;
    return (
      <li key={p.id} className="fr-row-wrap">
        <div className="fr-row" onClick={() => p.groups.length > 0 && setExpandedUid(open ? null : p.data.uid)}>
          <Person person={p.data} sub={sub} tag={tag} />
          {p.bal.length === 0 ? (
            <span className="fr-badge settled">Settled up</span>
          ) : (
            <div className="fr-right">
              <div className="fr-balances">
                {p.bal.map(([c, a]) => (
                  <div key={c} className={`fr-balance ${a > 0 ? 'positive' : 'negative'}`}>
                    <div className="fr-balance-label">{a > 0 ? 'Owes you' : 'You owe'}</div>
                    <div className="fr-balance-amount num">{fmt(a, c)}</div>
                  </div>
                ))}
              </div>
              <button className="fr-settle-btn" onClick={(e) => { e.stopPropagation(); handleSettleClick(p); }}>Settle up</button>
            </div>
          )}
        </div>
        {open && p.groups.length > 0 && (
          <ul className="fr-breakdown">
            {p.groups.map((g) => (
              <li key={g.group.id} className="fr-breakdown-row">
                <span className="fr-breakdown-name">{g.group.name}</span>
                <span className={`fr-breakdown-amt num ${g.amount > 0 ? 'positive' : 'negative'}`}>{g.amount > 0 ? '+' : '\u2212'}{fmt(g.amount, g.cur)}</span>
                <button className="fr-settle-btn fr-settle-sm" onClick={() => openSettle(p, g)}>Settle</button>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  const Person = ({ person, sub, tag }) => (
    <div className="fr-person">
      <img
        className="fr-avatar"
        src={person.photoURL || '/default-avatar.png'}
        alt=""
        referrerPolicy="no-referrer"
      />
      <div className="fr-person-text">
        <div className="fr-name">
          <span className="fr-name-text">{person.displayName}</span>
          <Flag code={person.currency || friendCur[person.uid]} className="fr-flag" />
        </div>
        <div className="fr-email">{sub !== undefined ? sub : person.email}</div>
        {tag && <div className="fr-tag">{tag}</div>}
      </div>
    </div>
  );

  return (
    <div>
      {settleTarget && (
        <SettleDialog
          from={settleTarget.from}
          to={settleTarget.to}
          maxAmount={settleTarget.amount}
          currency={groupCurrency(settleTarget.group)}
          busy={loading}
          onConfirm={handleRecord}
          onCancel={() => setSettleTarget(null)}
        />
      )}

      {friends.length === 0 && (
        <p className="fr-note">No friends yet. Tap + to add one.</p>
      )}
      {friends.length > 0 && (
        <>
          <div className="fr-summary">
            <div className="fr-stat">
              <div className="fr-stat-label">You are owed</div>
              <div className={`fr-stat-value num ${owesYou.length ? 'positive' : ''}`}>
                {lines(totalOwedToYou).map(([c, a]) => <div key={c}>{fmt(a, c)}</div>)}
              </div>
              {owesYou.length > 0 && <div className="fr-stat-sub">from {owesYou.length} {owesYou.length === 1 ? 'friend' : 'friends'}</div>}
            </div>
            <div className="fr-stat">
              <div className="fr-stat-label">You owe</div>
              <div className={`fr-stat-value num ${youOwe.length ? 'negative' : ''}`}>
                {lines(totalYouOwe).map(([c, a]) => <div key={c}>{fmt(a, c)}</div>)}
              </div>
              {youOwe.length > 0 && <div className="fr-stat-sub">to {youOwe.length} {youOwe.length === 1 ? 'friend' : 'friends'}</div>}
            </div>
            <div className="fr-stat">
              <div className="fr-stat-label">Net balance</div>
              <div className={`fr-stat-value num ${tone(lines(net))}`}>
                {lines(net).map(([c, a]) => <div key={c}>{a < 0 ? '-' : a > 0 ? '+' : ''}{fmt(a, c)}</div>)}
              </div>
              {hasBalance && <div className="fr-stat-sub">{owesYou.length + youOwe.length} unsettled</div>}
            </div>
          </div>

        </>
      )}

      <div className="fr-header">
        <div className="fr-tabs" role="tablist">
          {friends.length > 0 && (
            <>
              <button role="tab" aria-selected={tab === 'owes'} className={`fr-tab ${tab === 'owes' ? 'active' : ''}`} onClick={() => setTabSel('owes')}>
                Owes you ({owesYou.length})
              </button>
              <button role="tab" aria-selected={tab === 'owe'} className={`fr-tab ${tab === 'owe' ? 'active' : ''}`} onClick={() => setTabSel('owe')}>
                You owe ({youOwe.length})
              </button>
              <button role="tab" aria-selected={tab === 'all'} className={`fr-tab ${tab === 'all' ? 'active' : ''}`} onClick={() => setTabSel('all')}>
                All ({friends.length})
              </button>
            </>
          )}
        </div>
        <button
          onClick={() => setShowAdd(!showAdd)}
          className={`fr-add-fab ${showAdd ? 'open' : ''}`}
          title={showAdd ? 'Close' : 'Add friend'}
          aria-label={showAdd ? 'Close' : 'Add friend'}
        >
          +
        </button>
      </div>

      {showAdd && (
      <section className="fr-section">
        <div className="fr-form">
          <input
            className="fr-input"
            type="text"
            placeholder="Search by name or email"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search people by name or email"
            autoComplete="off"
            autoFocus
          />
        </div>

        {searchQuery.trim() && searching && searchResults.length === 0 && (
          <div className="fr-hint">Searching...</div>
        )}
        {searchQuery.trim() && !searching && searchResults.length === 0 && (
          <div className="fr-hint">
            {searchQuery.includes('@')
              ? 'No one with that email yet. They need to sign in to SettleExpense once before they can be found.'
              : `No matching people in ${getCurrency(currency).country}. To add someone in another country, type their full email address.`}
          </div>
        )}
        {!searchQuery.trim() && (
          <div className="fr-hint">
            Search shows people in {getCurrency(currency).country}. To add someone in another country, type their full email address.
          </div>
        )}

        {searchResults.length > 0 && (
          <div className="fr-results">
            <div className="fr-subtitle">Suggestions</div>
            <ul className="fr-list">
              {searchResults.map((result) => (
                <li key={result.uid} className="fr-row">
                  <Person person={result} />
                  <button
                    onClick={() => handleAddFriend(result)}
                    disabled={loading}
                    className="fr-btn fr-btn-primary fr-btn-sm"
                  >
                    {loading ? 'Adding...' : 'Add friend'}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      )}

      {friends.length > 0 && (
        <>
          {rows.length > 0 ? (
            <section className="fr-section">
              <ul className="fr-list">{rows.map(renderRow)}</ul>
            </section>
          ) : (
            <p className="fr-note">{tab === 'owes' ? 'Nobody owes you right now.' : 'You do not owe anyone right now.'}</p>
          )}
        </>
      )}
    </div>
  );
};

export default Friends;
