import React, { useState, useEffect, useRef } from 'react';
import { notify } from './Notice';
import { useAuth } from './AuthContext';
import { friendsService } from './friendsService';
import { groupsService } from './groupsService';
import './Friends.css';

const Friends = () => {
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [friends, setFriends] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);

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

  const computeFriendBalances = () => {
    const balances = {};

    groups.forEach((group) => {
      const members = group.members || [];
      const expenses = group.expenses || [];

      expenses.forEach((expense) => {
        const amount = Number(expense.amount);
        if (!amount) return;

        const payer = expense.addedBy || {};
        const otherMembers = members.filter((member) => member.uid !== payer.uid);
        if (otherMembers.length === 0) return;

        const perPersonRaw = amount / members.length;
        const perPerson = Number(perPersonRaw.toFixed(2));
        let remainder = Number((amount - perPerson * members.length).toFixed(2));

        otherMembers.forEach((member, index) => {
          let owed = perPerson;
          if (index === otherMembers.length - 1 && remainder !== 0) {
            owed = Number((perPerson + remainder).toFixed(2));
          }

          // If payer is current user, others owe user
          if (payer.uid === user.uid) {
            balances[member.uid] = (balances[member.uid] || 0) + owed;
          }
          // If member is current user, user owes payer
          else if (member.uid === user.uid) {
            balances[payer.uid] = (balances[payer.uid] || 0) - owed;
          }
        });
      });

      // Settlements: payments already made between members
      (group.settlements || []).forEach((st) => {
        const amt = Number(st.amount);
        if (!amt) return;
        if (st.from?.uid === user.uid) {
          balances[st.to.uid] = (balances[st.to.uid] || 0) + amt;
        } else if (st.to?.uid === user.uid) {
          balances[st.from.uid] = (balances[st.from.uid] || 0) - amt;
        }
      });
    });

    Object.keys(balances).forEach((k) => { balances[k] = Math.round(balances[k] * 100) / 100; });
    return balances;
  };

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
  const balances = computeFriendBalances();
  const totalOwedToYou = Object.values(balances).filter((b) => b > 0).reduce((a, b) => a + b, 0);
  const totalYouOwe = Object.values(balances).filter((b) => b < 0).reduce((a, b) => a + Math.abs(b), 0);
  const net = totalOwedToYou - totalYouOwe;

  const Person = ({ person }) => (
    <div className="fr-person">
      <img
        className="fr-avatar"
        src={person.photoURL || '/default-avatar.png'}
        alt=""
        referrerPolicy="no-referrer"
      />
      <div className="fr-person-text">
        <div className="fr-name">{person.displayName}</div>
        <div className="fr-email">{person.email}</div>
      </div>
    </div>
  );

  return (
    <div>
      <div className="fr-header">
        <h2 className="fr-title">Friends</h2>
        <span className="fr-count">{friends.length} {friends.length === 1 ? 'friend' : 'friends'}</span>
      </div>

      <div className="fr-summary">
        <div className="fr-stat">
          <div className="fr-stat-label">You are owed</div>
          <div className="fr-stat-value positive num">{fmt(totalOwedToYou)}</div>
        </div>
        <div className="fr-stat">
          <div className="fr-stat-label">You owe</div>
          <div className="fr-stat-value negative num">{fmt(totalYouOwe)}</div>
        </div>
        <div className="fr-stat">
          <div className="fr-stat-label">Net balance</div>
          <div className={`fr-stat-value num ${net > 0 ? 'positive' : net < 0 ? 'negative' : ''}`}>
            {net < 0 ? '-' : net > 0 ? '+' : ''}{fmt(net)}
          </div>
        </div>
      </div>

      <section className="fr-section">
        <h3 className="fr-section-title">Add a friend</h3>
        <div className="fr-form">
          <input
            className="fr-input"
            type="text"
            placeholder="Search by name or email"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search people by name or email"
            autoComplete="off"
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

      <section className="fr-section">
        <h3 className="fr-section-title">Your friends</h3>
        {friends.length === 0 ? (
          <div className="fr-empty">
            <div className="fr-empty-title">No friends yet</div>
            <div>Search by email above to add your first friend.</div>
          </div>
        ) : (
          <ul className="fr-list">
            {friends.map((friend) => {
              const friendData = friend.senderId === user.uid ? friend.receiverData : friend.senderData;
              const balance = balances[friendData.uid] || 0;
              return (
                <li key={friend.id} className="fr-row">
                  <Person person={friendData} />
                  {balance === 0 ? (
                    <span className="fr-badge settled">Settled up</span>
                  ) : (
                    <div className={`fr-balance ${balance > 0 ? 'positive' : 'negative'}`}>
                      <div className="fr-balance-label">{balance > 0 ? 'Owes you' : 'You owe'}</div>
                      <div className="fr-balance-amount num">{fmt(balance)}</div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};

export default Friends;
