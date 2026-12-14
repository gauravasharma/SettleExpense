import React, { useState, useEffect, useRef, useMemo } from 'react';
import { notify } from './Notice';
import { useAuth } from './AuthContext';
import { friendsService } from './friendsService';
import { groupsService } from './groupsService';
import { getExpenseShares, computeGroupTotalBalances } from './splitUtils';
import { recordSettlement } from './settleUp';
import SettleDialog from './SettleDialog';
import './Friends.css';

const Friends = () => {
  const { user } = useAuth();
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

  const allUsersRef = useRef(null);

  // Live search: match name or email as the user types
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
  }, [searchQuery, friends, user]);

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

  const fmt = (n) => Math.abs(n).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  const timeOf = (d) => (d?.seconds ? d.seconds * 1000 : new Date(d).getTime() || 0);
  const ago = (t) => {
    const days = Math.floor((Date.now() - t) / 86400000);
    if (days < 1) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 30) return `${days}d ago`;
    if (days < 365) return `${Math.floor(days / 30)}mo ago`;
    return `${Math.floor(days / 365)}y ago`;
  };

  // Per-friend picture built from the shared groups: net balance, per-group
  // breakdown, last activity, number of shared expenses and oldest unsettled item.
  const people = useMemo(() => {
    if (!user) return [];
    const info = {};
    friends.forEach((f) => {
      const data = f.senderId === user.uid ? f.receiverData : f.senderData;
      info[data.uid] = { id: f.id, data, amount: 0, groups: [], groupCount: 0, shared: 0, last: 0, oldest: Infinity };
    });
    groups.forEach((group) => {
      const members = group.members || [];
      if (!members.some((m) => m.uid === user.uid)) return;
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
          p.groups.push({ group, amount: amt });
          p.amount += amt;
          shared.forEach((e) => { p.oldest = Math.min(p.oldest, timeOf(e.createdDate)); });
        }
      });
    });
    return Object.values(info).map((p) => ({ ...p, amount: Math.round(p.amount * 100) / 100 }));
  }, [friends, groups, user]);

  const owesYou = people.filter((p) => p.amount > 0).sort((a, b) => b.amount - a.amount);
  const youOwe = people.filter((p) => p.amount < 0).sort((a, b) => a.amount - b.amount);
  const settled = people.filter((p) => p.amount === 0);
  const totalOwedToYou = owesYou.reduce((a, p) => a + p.amount, 0);
  const totalYouOwe = youOwe.reduce((a, p) => a + Math.abs(p.amount), 0);
  const net = totalOwedToYou - totalYouOwe;
  const hasBalance = owesYou.length + youOwe.length > 0;

  const defaultTab = hasBalance ? (totalOwedToYou >= totalYouOwe ? 'owes' : 'owe') : 'all';
  const tab = tabSel || defaultTab;
  const byName = (a, b) => (a.data.displayName || '').localeCompare(b.data.displayName || '');
  const lists = { owes: owesYou, owe: youOwe, all: [...owesYou, ...youOwe, ...[...settled].sort(byName)] };
  const rows = lists[tab] || [];

  const unsettled = [...owesYou, ...youOwe].filter((p) => p.oldest !== Infinity);
  const oldest = unsettled.sort((a, b) => a.oldest - b.oldest)[0];
  const mostActive = [...people].sort((a, b) => b.shared - a.shared)[0];
  const stats = [
    { label: 'Owes you most', ...(owesYou[0] ? { name: owesYou[0].data.displayName, value: fmt(owesYou[0].amount) } : { empty: 'Nobody' }) },
    { label: 'You owe most', ...(youOwe[0] ? { name: youOwe[0].data.displayName, value: fmt(youOwe[0].amount) } : { empty: 'Nobody' }) },
    { label: 'Oldest unsettled', ...(oldest ? { name: oldest.data.displayName, value: ago(oldest.oldest) } : { empty: 'None' }) },
    { label: 'Most shared', ...(mostActive && mostActive.shared > 0 ? { name: mostActive.data.displayName, value: `${mostActive.shared} expense${mostActive.shared === 1 ? '' : 's'}` } : { empty: 'None yet' }) },
  ];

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
      if (allSettled) notify(`Everyone is settled up in "${group.name}". The group was moved to Archived.`, 'success');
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
      p.last ? ago(p.last) : null
    ].filter(Boolean).join(' \u00b7 ');
    return (
      <li key={p.id} className="fr-row-wrap">
        <div className="fr-row" onClick={() => p.groups.length > 0 && setExpandedUid(open ? null : p.data.uid)}>
          <Person person={p.data} sub={sub} />
          {p.amount === 0 ? (
            <span className="fr-badge settled">Settled up</span>
          ) : (
            <div className="fr-right">
              <div className={`fr-balance ${p.amount > 0 ? 'positive' : 'negative'}`}>
                <div className="fr-balance-label">{p.amount > 0 ? 'Owes you' : 'You owe'}</div>
                <div className="fr-balance-amount num">{fmt(p.amount)}</div>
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
                <span className={`fr-breakdown-amt num ${g.amount > 0 ? 'positive' : 'negative'}`}>{g.amount > 0 ? '+' : '\u2212'}{fmt(g.amount)}</span>
                <button className="fr-settle-btn fr-settle-sm" onClick={() => openSettle(p, g)}>Settle</button>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  const Person = ({ person, sub }) => (
    <div className="fr-person">
      <img
        className="fr-avatar"
        src={person.photoURL || '/default-avatar.png'}
        alt=""
        referrerPolicy="no-referrer"
      />
      <div className="fr-person-text">
        <div className="fr-name">{person.displayName}</div>
        <div className="fr-email">{sub !== undefined ? sub : person.email}</div>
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
              <div className="fr-stat-value positive num">{fmt(totalOwedToYou)}</div>
              <div className="fr-stat-sub">{owesYou.length ? `from ${owesYou.length} ${owesYou.length === 1 ? 'friend' : 'friends'}` : 'nobody owes you'}</div>
            </div>
            <div className="fr-stat">
              <div className="fr-stat-label">You owe</div>
              <div className="fr-stat-value negative num">{fmt(totalYouOwe)}</div>
              <div className="fr-stat-sub">{youOwe.length ? `to ${youOwe.length} ${youOwe.length === 1 ? 'friend' : 'friends'}` : 'you owe nobody'}</div>
            </div>
            <div className="fr-stat">
              <div className="fr-stat-label">Net balance</div>
              <div className={`fr-stat-value num ${net > 0 ? 'positive' : net < 0 ? 'negative' : ''}`}>
                {net < 0 ? '-' : net > 0 ? '+' : ''}{fmt(net)}
              </div>
              <div className="fr-stat-sub">{hasBalance ? `${owesYou.length + youOwe.length} unsettled` : 'all settled'}</div>
            </div>
          </div>

          <div className="fr-insights">
            {stats.map((st) => (
              <div key={st.label} className="fr-insight">
                <div className="fr-insight-label">{st.label}</div>
                <div className="fr-insight-text">
                  {st.empty ? <span>{st.empty}</span> : <><strong>{st.name}</strong> <span>{st.value}</span></>}
                </div>
              </div>
            ))}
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
          <div className="fr-hint">No matching people. They need to sign in to SettleExpense once before they can be found.</div>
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
