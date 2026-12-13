import React, { useState, useEffect } from 'react';
import { notify } from './Notice';
import { useAuth } from './AuthContext';
import { groupsService } from './groupsService';
import { emailService } from './emailService';
import { getExpenseShares } from './splitUtils';
import { notificationsService } from './notificationsService';
import { friendsService } from './friendsService';
import { FaPencilAlt, FaTrash } from "react-icons/fa";
import './Groups.css';
import ConfirmDialog from './ConfirmDialog';
import SettleDialog from './SettleDialog';

const Groups = () => {
  const { user } = useAuth();
  const [groups, setGroups] = useState([]);
  const [friends, setFriends] = useState([]);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [settleTarget, setSettleTarget] = useState(null);
  const [showAddMemberForm, setShowAddMemberForm] = useState(false);
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [showAddExpenseForm, setShowAddExpenseForm] = useState(false);
  const [expenseGroupId, setExpenseGroupId] = useState(null);
  const [expenseTitle, setExpenseTitle] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expensePayerUid, setExpensePayerUid] = useState('');
  const [expenseExcluded, setExpenseExcluded] = useState([]); // member uids NOT sharing this expense
  const [editingExpenseId, setEditingExpenseId] = useState(null);
  const [expenseCreatedDate, setExpenseCreatedDate] = useState(null);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);

  // Form state
  const [groupName, setGroupName] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [expandedGroupId, setExpandedGroupId] = useState(null);
  const [showArchived, setShowArchived] = useState(false);

  useEffect(() => {
    if (!user) return;

    // Subscribe to user's groups
const unsubscribeGroups = groupsService.getUserGroups(user.uid, (groupsData) => {
  const sortedGroups = [...groupsData].sort((a, b) => {
    const aTime = a.createdDate?.seconds
      ? a.createdDate.seconds * 1000
      : new Date(a.createdDate).getTime();
    const bTime = b.createdDate?.seconds
      ? b.createdDate.seconds * 1000
      : new Date(b.createdDate).getTime();
    return bTime - aTime; // newest first
  });
  setGroups(sortedGroups);
});

    // Get friends list
    const unsubscribeFriends = friendsService.getFriends(user.uid, (friendsData) => {
      setFriends(friendsData);
    });

    return () => {
      unsubscribeGroups();
      unsubscribeFriends();
    };
  }, [user]);

  useEffect(() => {
    if (user) {
      setExpensePayerUid(user.uid);
    }
  }, [user]);

  const resetExpenseForm = () => {
    setExpenseTitle('');
    setExpenseAmount('');
    setExpensePayerUid(user?.uid || '');
    setExpenseExcluded([]);
    setExpenseCreatedDate(null);
    setEditingExpenseId(null);
  };

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    if (!groupName.trim()) {
      notify('Please enter a group name');
      return;
    }

    setLoading(true);
    try {
      await groupsService.createGroup(
        { name: groupName, description: groupDescription },
        user.uid,
        {
          displayName: user.displayName,
          email: user.email,
          photoURL: user.photoURL
        }
      );
      notify('Group created successfully!');
      setGroupName('');
      setGroupDescription('');
      setShowCreateForm(false);
    } catch (error) {
      console.error('Failed to create group:', error);
      notify('Failed to create group. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSearchFriends = (e) => {
    const query = e.target.value.toLowerCase();
    setSearchQuery(query);

    if (!query.trim()) {
      setSearchResults([]);
      return;
    }

    const results = friends.filter(friend => {
      const friendData = friend.senderId === user.uid ? friend.receiverData : friend.senderData;
      const isAlreadyMember = groups
        .find(g => g.id === selectedGroupId)
        ?.members.some(m => m.uid === friendData.uid);

      return (
        !isAlreadyMember &&
        (friendData.displayName.toLowerCase().includes(query) ||
          friendData.email.toLowerCase().includes(query))
      );
    });
    setSearchResults(results);
  };

  const handleAddMemberToGroup = async (friendData) => {
    const friend = friendData.senderId === user.uid ? friendData.receiverData : friendData.senderData;
    
    setLoading(true);
    try {
      await groupsService.addMemberToGroup(selectedGroupId, {
        uid: friend.uid,
        displayName: friend.displayName,
        email: friend.email,
        photoURL: friend.photoURL
      });
      const group = groups.find((g) => g.id === selectedGroupId);
      if (group) {
        notificationsService.create(friend.uid, {
          type: 'member-added',
          groupId: group.id,
          groupName: group.name,
          message: `${user.displayName || user.email} added you to the group "${group.name}".`
        });
        emailService.sendMemberAdded({
          group,
          member: friend,
          addedBy: { displayName: user.displayName || user.email }
        });
      }
      notify('Member added successfully!');
      setSearchQuery('');
      setSearchResults([]);
      setShowAddMemberForm(false);
    } catch (error) {
      console.error('Failed to add member:', error);
      notify('Failed to add member. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleAddExpenseButtonClick = (groupId) => {
    if (expenseGroupId === groupId && !editingExpenseId) {
      setShowAddExpenseForm((prev) => !prev);
    } else {
      setExpenseGroupId(groupId);
      setShowAddExpenseForm(true);
      resetExpenseForm();
    }
    setExpandedGroupId(groupId);
  };

  const handleEditExpense = (groupId, expense) => {
    setExpenseGroupId(groupId);
    setShowAddExpenseForm(true);
    setEditingExpenseId(expense.id);
    setExpenseTitle(expense.title);
    setExpenseAmount(String(expense.amount));
    setExpensePayerUid(expense.addedBy?.uid || user.uid);
    const grp = groups.find((g) => g.id === groupId);
    setExpenseExcluded(expense.splitAmong && grp
      ? grp.members.filter((m) => !expense.splitAmong.includes(m.uid)).map((m) => m.uid)
      : []);
    setExpenseCreatedDate(expense.createdDate || new Date());
    setExpandedGroupId(groupId);
  };

  const handleDeleteGroup = (group) => {
    const count = (group.expenses || []).length;
    setPendingDelete({
      type: 'group',
      group,
      title: `Delete "${group.name}"?`,
      message: 'This permanently removes the group' +
        (count ? ` and its ${count} expense${count === 1 ? '' : 's'}` : '') +
        ' for all members. This cannot be undone.'
    });
  };

  const handleRecordSettlement = async (amount, method) => {
    if (!settleTarget) return;
    setLoading(true);
    try {
      const { group, from, to } = settleTarget;
      const settlement = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        from: { uid: from.uid, displayName: from.displayName },
        to: { uid: to.uid, displayName: to.displayName },
        amount,
        method,
        recordedBy: user.uid
      };
      await groupsService.addSettlementToGroup(group.id, settlement);
      const balances = computeGroupTotalBalances({
        ...group,
        settlements: [...(group.settlements || []), settlement]
      });
      const who = user.displayName || user.email;
      [from, to].filter((p) => p.uid !== user.uid).forEach((p) =>
        notificationsService.create(p.uid, {
          type: 'payment',
          groupId: group.id,
          groupName: group.name,
          message: `${who} recorded a payment: ${from.displayName} paid ${to.displayName} $${Number(amount).toFixed(2)}${method ? ` via ${method}` : ''}.`
        })
      );
      emailService.sendSettlementSummary({
        group,
        from,
        to,
        amount,
        method,
        recordedBy: { displayName: user.displayName || user.email },
        balances
      });
      // Everyone settled up: move the group to the archive
      if (balances.length === 0 && (group.expenses || []).length > 0) {
        await groupsService.setGroupArchived(group.id, true);
        if (expandedGroupId === group.id) setExpandedGroupId(null);
        notify(`Everyone is settled up in "${group.name}". The group was moved to Archived.`, 'success');
      }
      setSettleTarget(null);
    } catch (error) {
      console.error('Failed to record settlement:', error);
      notify('Failed to record payment. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteSettlement = (groupId, settlementId) => {
    setPendingDelete({
      type: 'settlement',
      groupId,
      settlementId,
      title: 'Remove this payment?',
      message: 'The payment will be removed from the history and the balance will go back up.',
      confirmLabel: 'Remove'
    });
  };

  const confirmPendingDelete = async () => {
    if (!pendingDelete) return;
    setLoading(true);
    try {
      if (pendingDelete.type === 'group') {
        await groupsService.deleteGroup(pendingDelete.group.id);
        if (expandedGroupId === pendingDelete.group.id) setExpandedGroupId(null);
      } else if (pendingDelete.type === 'member') {
        await groupsService.removeMemberFromGroup(pendingDelete.groupId, pendingDelete.memberId);
      } else if (pendingDelete.type === 'settlement') {
        await groupsService.deleteSettlementFromGroup(pendingDelete.groupId, pendingDelete.settlementId);
      } else {
        await groupsService.deleteExpenseFromGroup(pendingDelete.groupId, pendingDelete.expenseId);
      }
      setPendingDelete(null);
    } catch (error) {
      console.error('Delete failed:', error);
      notify('Delete failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteExpense = (groupId, expenseId) => {
    setPendingDelete({
      type: 'expense',
      groupId,
      expenseId,
      title: 'Delete this expense?',
      message: 'The expense will be removed and balances will be recalculated. This cannot be undone.'
    });
  };

  const handleSaveExpense = async (e) => {
    e.preventDefault();

    if (!expenseTitle.trim()) {
      notify('Please enter an expense title');
      return;
    }

    const amount = Number(expenseAmount);
    if (Number.isNaN(amount) || amount <= 0) {
      notify('Please enter a valid expense amount greater than 0');
      return;
    }

    const group = groups.find((g) => g.id === expenseGroupId);
    if (!group) {
      notify('Group not found.');
      return;
    }

    const payer = group.members.find((member) => member.uid === expensePayerUid) || {
      uid: user.uid,
      displayName: user.displayName,
      email: user.email,
      photoURL: user.photoURL
    };

    const sharing = group.members.filter((m) => !expenseExcluded.includes(m.uid));
    if (sharing.length === 0) {
      notify('Please select at least one person to split this expense with.');
      return;
    }
    const splitAmong = sharing.length === group.members.length ? null : sharing.map((m) => m.uid);

    setLoading(true);
    try {
      if (editingExpenseId) {
        await groupsService.updateExpenseInGroup(expenseGroupId, editingExpenseId, {
          title: expenseTitle.trim(),
          amount: Number(amount.toFixed(2)),
          addedBy: payer,
          splitAmong,
          createdDate: expenseCreatedDate || new Date()
        });
        notify('Expense updated successfully!');
      } else {
        const newExpense = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          title: expenseTitle.trim(),
          amount: Number(amount.toFixed(2)),
          addedBy: payer,
          splitAmong,
          createdDate: new Date()
        };
        await groupsService.addExpenseToGroup(expenseGroupId, newExpense);

        // Tell everyone involved (except the person who added it)
        const who = user.displayName || user.email;
        const total = `$${newExpense.amount.toFixed(2)}`;
        const shares = getExpenseShares(newExpense, group.members);
        const recipients = new Set([payer.uid, ...shares.map((x) => x.member.uid)]);
        recipients.delete(user.uid);
        recipients.forEach((uid) => {
          const mine = shares.find((x) => x.member.uid === uid);
          let message = `${who} added "${newExpense.title}" (${total}) in "${group.name}".`;
          if (uid === payer.uid) message += ' Paid by you.';
          if (mine && uid !== payer.uid) message += ` Your share: $${mine.share.toFixed(2)}.`;
          notificationsService.create(uid, {
            type: 'expense',
            groupId: group.id,
            groupName: group.name,
            message
          });
        });
        notify('Expense added successfully!');
      }
      resetExpenseForm();
      setShowAddExpenseForm(false);
    } catch (error) {
      console.error('Failed to save expense:', error);
      notify('Failed to save expense. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleRemoveMember = (groupId, memberId) => {
    const group = groups.find((g) => g.id === groupId);
    const member = group?.members.find((m) => m.uid === memberId);
    setPendingDelete({
      type: 'member',
      groupId,
      memberId,
      title: memberId === user.uid ? 'Leave this group?' : `Remove ${member?.displayName || 'this member'}?`,
      message: memberId === user.uid ? 'You will no longer see this group.' : 'They will be removed from this group.',
      confirmLabel: memberId === user.uid ? 'Leave' : 'Remove'
    });
  };

  const toggleGroup = (groupId) => {
    setExpandedGroupId((prevId) => (prevId === groupId ? null : groupId));
  };

  const handleAddMemberButtonClick = (groupId) => {
    if (selectedGroupId === groupId) {
      setShowAddMemberForm((prev) => !prev);
    } else {
      setSelectedGroupId(groupId);
      setShowAddMemberForm(true);
    }
    setExpandedGroupId(groupId);
  };

  const computeGroupTotalBalances = (group) => {
    const members = group.members || [];
    const expenses = group.expenses || [];
    const balances = {};

    // Initialize balances for all member pairs
    members.forEach(member1 => {
      members.forEach(member2 => {
        if (member1.uid !== member2.uid) {
          const key = `${member1.uid}-${member2.uid}`;
          balances[key] = { from: member1, to: member2, amount: 0 };
        }
      });
    });

    if (members.length <= 1) return [];

    expenses.forEach((expense) => {
      const amount = Number(expense.amount);
      if (!amount) return;

      const payer = expense.addedBy || {};
      const shares = getExpenseShares(expense, members);
      shares.forEach(({ member, share }) => {
        if (member.uid === payer.uid) return;
        const key = `${member.uid}-${payer.uid}`;
        if (balances[key]) balances[key].amount += share;
      });
    });

    // Settlements: a payment from X to Y offsets what X owes Y
    (group.settlements || []).forEach((st) => {
      const key = `${st.to?.uid}-${st.from?.uid}`;
      if (balances[key]) balances[key].amount += Number(st.amount) || 0;
    });

    // Calculate net balances
    const netBalances = {};
    Object.values(balances).forEach(balance => {
      if (balance.amount > 0.005) {
        const reverseKey = `${balance.to.uid}-${balance.from.uid}`;

        const reverseBalance = balances[reverseKey];
        const reverseAmount = reverseBalance ? reverseBalance.amount : 0;

        const netAmount = balance.amount - reverseAmount;

        if (netAmount > 0.005) {
          // from owes to
          const key = `${balance.from.uid}-${balance.to.uid}`;
          netBalances[key] = {
            from: balance.from,
            to: balance.to,
            amount: netAmount
          };
        } else if (netAmount < -0.005) {
          // to owes from
          const key = `${balance.to.uid}-${balance.from.uid}`;
          netBalances[key] = {
            from: balance.to,
            to: balance.from,
            amount: Math.abs(netAmount)
          };
        }
        // If netAmount === 0, they're settled
      }
    });

    // Return as array of net balances
    return Object.values(netBalances);
  };

  const computeMemberTotals = (group) => {
    const members = group.members || [];
    const expenses = group.expenses || [];
    const totals = members.reduce((acc, member) => {
      acc[member.uid] = { paid: 0, owed: 0 };
      return acc;
    }, {});

    if (members.length === 0) return totals;

    expenses.forEach((expense) => {
      const amount = Number(expense.amount);
      if (!amount) return;

      getExpenseShares(expense, members).forEach(({ member, share }) => {
        totals[member.uid].owed += share;
      });

      const payerUid = expense.addedBy?.uid;
      if (payerUid && totals[payerUid]) {
        totals[payerUid].paid += amount;
      }
    });

    return totals;
  };

  const visibleGroups = groups.filter((g) => Boolean(g.archived) === showArchived);

  return (
    <div>
      {pendingDelete && (
        <ConfirmDialog
          title={pendingDelete.title}
          confirmLabel={pendingDelete.confirmLabel}
          message={pendingDelete.message}
          busy={loading}
          onConfirm={confirmPendingDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}
      {settleTarget && (
        <SettleDialog
          from={settleTarget.from}
          to={settleTarget.to}
          maxAmount={settleTarget.amount}
          busy={loading}
          onConfirm={handleRecordSettlement}
          onCancel={() => setSettleTarget(null)}
        />
      )}
      <div className="groups-header">
        <h3 className="groups-title">Groups</h3>
        <button
          onClick={() => setShowCreateForm(!showCreateForm)}
          className="groups-create-btn"
        >
          {showCreateForm ? 'Cancel' : '+ Create Group'}
        </button>
      </div>

      {/* Create Group Form */}
      {showCreateForm && (
        <div className="groups-form-section">
          <h4 className="groups-form-title">Create New Group</h4>
          <form onSubmit={handleCreateGroup}>
            <div className="groups-form-group">
              <input
                type="text"
                placeholder="Group Name (required)"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                className="groups-form-input"
              />
            </div>
            <div className="groups-form-group">
              <textarea
                placeholder="Description (optional)"
                value={groupDescription}
                onChange={(e) => setGroupDescription(e.target.value)}
                className="groups-form-textarea"
              />
            </div>
            <div className="groups-form-buttons">
              <button
                type="submit"
                disabled={loading}
                className="groups-submit-btn"
              >
                {loading ? 'Creating...' : 'Create Group'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Groups List */}
      <div className="groups-list-wrap">
        <div className="groups-tabs" role="tablist">
          <button role="tab" aria-selected={!showArchived} className={`groups-tab ${!showArchived ? 'active' : ''}`} onClick={() => setShowArchived(false)}>
            Active ({groups.filter((g) => !g.archived).length})
          </button>
          <button role="tab" aria-selected={showArchived} className={`groups-tab ${showArchived ? 'active' : ''}`} onClick={() => setShowArchived(true)}>
            Archived ({groups.filter((g) => g.archived).length})
          </button>
        </div>
        {visibleGroups.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--muted)', textAlign: 'center' }}>
            {showArchived
              ? 'No archived groups. Groups move here once everyone is settled up.'
              : 'No groups yet. Create your first group to get started!'}
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {visibleGroups.map((group) => {
              const isExpanded = expandedGroupId === group.id;
              const totals = computeMemberTotals(group);
              const myNet = computeGroupTotalBalances(group).reduce((sum, b) => {
                if (b.to.uid === user.uid) return sum + b.amount;
                if (b.from.uid === user.uid) return sum - b.amount;
                return sum;
              }, 0);
              const myNetRounded = Math.round(myNet * 100) / 100;
              const createdTooltip = `Created by ${group.creatorInfo?.displayName || 'unknown'} on ${new Date(group.createdDate?.seconds ? group.createdDate.seconds * 1000 : group.createdDate).toLocaleDateString()}`;
              return (
                <div key={group.id} className="groups-item">
                  <div style={{ marginBottom: '1rem' }}>
                    <div className="groups-card-top" title={createdTooltip}>
                      <div
                        className="groups-card-row-title"
                        onClick={() => toggleGroup(group.id)}
                        role="button"
                        tabIndex={0}
                        onKeyPress={(e) => { if (e.key === 'Enter') toggleGroup(group.id); }}
                      >
                        <h5 className="groups-card-title">{group.name}</h5>
                      </div>
                    </div>
                    <div className="groups-card-bottom">
                      <div className="groups-card-bottom-left" title={createdTooltip}>
                        <div className="groups-card-row-meta">
                          <span className={`groups-card-balance ${myNetRounded > 0 ? 'positive' : myNetRounded < 0 ? 'negative' : 'settled'}`}>
                            {myNetRounded > 0
                              ? `You're owed $${myNetRounded.toFixed(2)}`
                              : myNetRounded < 0
                                ? `You owe $${Math.abs(myNetRounded).toFixed(2)}`
                                : 'Settled up'}
                          </span>
                          <span className="groups-card-sub">
                            ${Number(group.totalAmount || 0).toFixed(2)} total · {group.members.length} member{group.members.length === 1 ? '' : 's'}
                          </span>
                        </div>
                      </div>
                      <div className="groups-card-row-actions">
                        <button
                          onClick={() => toggleGroup(group.id)}
                          className="groups-expand-btn"
                          aria-expanded={isExpanded}
                          title={isExpanded ? 'Collapse group' : 'Expand group'}
                        >
                          <svg className={`btn-icon ${isExpanded ? 'rotate' : ''}`} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                            <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
                          </svg>
                          <span className="btn-label">{isExpanded ? 'Collapse' : 'Expand'}</span>
                        </button>
                        <button
                          onClick={() => handleAddExpenseButtonClick(group.id)}
                          className="groups-add-expense-btn"
                          title={expenseGroupId === group.id && showAddExpenseForm ? 'Close add expense' : 'Add expense'}
                        >
                          <svg className="btn-icon" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                            <path d="M12 5v14m7-7H5" strokeWidth="2" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                          </svg>
                          <span className="btn-label">{expenseGroupId === group.id && showAddExpenseForm ? 'Close' : 'Add Expense'}</span>
                        </button>
                        <button
                          onClick={() => handleAddMemberButtonClick(group.id)}
                          className="groups-add-member-btn"
                          title={selectedGroupId === group.id && showAddMemberForm ? 'Close add member' : 'Add member'}
                        >
                          <svg className="btn-icon" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                            <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20v-.5A5.5 5.5 0 0 1 8 14h2a5.5 5.5 0 0 1 5.5 5.5v.5" /><path d="M19 8v6M16 11h6" /></g>
                          </svg>
                          <span className="btn-label">{selectedGroupId === group.id && showAddMemberForm ? 'Close' : 'Add Member'}</span>
                        </button>
                      </div>
                    </div>
                    {isExpanded && group.description && (
                      <p style={{ margin: '0.25rem 0', color: 'var(--muted)', fontSize: '14px' }}>
                        {group.description}
                      </p>
                    )}
                    {isExpanded && (
                      <div style={{
                        display: 'flex',
                        gap: '1rem',
                        fontSize: '12px',
                        color: 'var(--faint)'
                      }}>
                        <span>Created by: {group.creatorInfo.displayName}</span>
                        <span>Created on: {new Date(group.createdDate?.seconds ? group.createdDate.seconds * 1000 : group.createdDate).toLocaleDateString()}</span>
                      </div>
                    )}
                  </div>

                {isExpanded && (
                  <div>
                    {/* Add Expense Form */}
                    {expenseGroupId === group.id && showAddExpenseForm && (
                      <div className="gf-panel gf-expense">
                        <h6 className="gf-title">{editingExpenseId ? 'Edit Expense' : 'Add Expense'}</h6>
                        <form onSubmit={handleSaveExpense} className="gf-form">
                          <div className="gf-field">
                            <label className="gf-label">Paid by</label>
                            <select
                              className="gf-control"
                              value={expensePayerUid}
                              onChange={(e) => setExpensePayerUid(e.target.value)}
                            >
                              {(group.members || []).map((member) => (
                                <option key={member.uid} value={member.uid}>
                                  {member.displayName}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="gf-field">
                            <label className="gf-label">Split between</label>
                            <div className="gf-split">
                              {(group.members || []).map((member) => (
                                <label key={member.uid} className="gf-split-item">
                                  <input
                                    type="checkbox"
                                    checked={!expenseExcluded.includes(member.uid)}
                                    onChange={() => setExpenseExcluded((prev) =>
                                      prev.includes(member.uid) ? prev.filter((id) => id !== member.uid) : [...prev, member.uid]
                                    )}
                                  />
                                  {member.displayName}
                                </label>
                              ))}
                            </div>
                            <div className="gf-hint">
                              Untick the payer to make others owe the full amount.
                            </div>
                          </div>
                          <div className="gf-row">
                            <div className="gf-field gf-grow">
                              <label className="gf-label">Title</label>
                              <input
                                className="gf-control"
                                type="text"
                                placeholder="e.g. Dinner"
                                value={expenseTitle}
                                onChange={(e) => setExpenseTitle(e.target.value)}
                              />
                            </div>
                            <div className="gf-field gf-amount">
                              <label className="gf-label">Amount (USD)</label>
                              <input
                                className="gf-control"
                                type="number"
                                inputMode="decimal"
                                placeholder="0.00"
                                step="0.01"
                                min="0"
                                value={expenseAmount}
                                onChange={(e) => setExpenseAmount(e.target.value)}
                              />
                            </div>
                          </div>
                          <button type="submit" disabled={loading} className="gf-submit">
                            {loading ? (editingExpenseId ? 'Saving...' : 'Adding...') : (editingExpenseId ? 'Save Changes' : 'Add Expense')}
                          </button>
                        </form>
                      </div>
                    )}

                    {/* Add Member Form */}
                    {selectedGroupId === group.id && showAddMemberForm && (
                      <div className="gf-panel gf-member">
                        <h6 className="gf-title">Add a member</h6>
                        <input
                          className="gf-control"
                          type="text"
                          placeholder="Search friends by name or email..."
                          value={searchQuery}
                          onChange={handleSearchFriends}
                        />
                        {searchResults.length > 0 && (
                          <div className="gf-results">
                            {searchResults.map((friend) => {
                              const friendData = friend.senderId === user.uid ? friend.receiverData : friend.senderData;
                              return (
                                <div key={friend.id} className="gf-result">
                                  <img
                                    className="gf-avatar"
                                    src={friendData.photoURL || '/default-avatar.png'}
                                    alt=""
                                    referrerPolicy="no-referrer"
                                  />
                                  <div className="gf-result-text">
                                    <div className="gf-result-name">{friendData.displayName}</div>
                                    <div className="gf-result-email">{friendData.email}</div>
                                  </div>
                                  <button
                                    className="gf-add"
                                    onClick={() => handleAddMemberToGroup(friend)}
                                    disabled={loading}
                                  >
                                    Add
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Members List */}
                    <div>
                      <h6 style={{
                        margin: '1rem 0 0.5rem 0',
                        color: 'var(--muted)',
                        fontSize: '13px',
                        fontWeight: '600'
                      }}>
                        Members ({group.members.length})
                      </h6>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        {group.members.map((member) => (
                          <div key={member.uid} style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.5rem',
                            padding: '0.75rem',
                            backgroundColor: 'var(--surface-2)',
                            borderRadius: 'var(--radius-sm)',
                            border: '1px solid var(--border)'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: 1 }}>
                              <img
                                src={member.photoURL || '/default-avatar.png'}
                                alt={member.displayName}
                                style={{
                                  width: '32px',
                                  height: '32px',
                                  borderRadius: '50%',
                                  objectFit: 'cover',
                                  flexShrink: 0
                                }}
                              />
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: '500', color: 'var(--text)', fontSize: '13px' }}>
                                  {member.displayName}
                                  {member.uid === group.createdBy && (
                                    <span style={{ fontSize: '11px', color: 'var(--faint)', marginLeft: '0.5rem' }}>
                                      (Admin)
                                    </span>
                                  )}
                                </div>
                                <div style={{ fontSize: '11px', color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {member.email}
                                </div>
                                <div style={{ fontSize: '11px', marginTop: '0.25rem' }}>
                                  <span style={{ color: 'var(--positive)' }}>Paid: ${totals[member.uid]?.paid.toFixed(2) || '0.00'}</span> • 
                                  <span style={{ color: Math.max(0, (totals[member.uid]?.owed || 0) - (totals[member.uid]?.paid || 0)) > 0 ? 'var(--negative)' : 'var(--positive)' }}>
                                    Owes: ${Math.max(0, (totals[member.uid]?.owed || 0) - (totals[member.uid]?.paid || 0)).toFixed(2)}
                                  </span>
                                </div>
                              </div>
                            </div>
                            {member.uid !== group.createdBy && (user.uid === group.createdBy || member.uid === user.uid) && (
                              <button
                                onClick={() => handleRemoveMember(group.id, member.uid)}
                                style={{
                                  padding: '0.4rem 0.8rem',
                                  backgroundColor: 'var(--negative)',
                                  color: 'white',
                                  border: 'none',
                                  borderRadius: 'var(--radius-sm)',
                                  cursor: 'pointer',
                                  fontSize: '12px',
                                  fontWeight: '500',
                                  flexShrink: 0,
                                  whiteSpace: 'nowrap'
                                }}
                              >
                                {member.uid === user.uid ? 'Leave' : 'Remove'}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div style={{
                      marginTop: '1rem',
                      backgroundColor: 'var(--surface-2)',
                      padding: '1rem',
                      borderRadius: 'var(--radius)',
                      border: '1px solid var(--border)'
                    }}>
                      <h6 style={{ margin: '0 0 0.75rem 0', color: 'var(--text)' }}>Expenses</h6>
                      {group.expenses && group.expenses.length > 0 ? (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
  {group.expenses.map((expense) => (
    <div
      key={expense.id}
      style={{
        display: 'flex',
        flexDirection: 'column',
        padding: '0.75rem',
        backgroundColor: 'var(--surface)',
        borderRadius: '6px',
        border: '1px solid var(--border)',
        gap: '0.5rem'
      }}
    >
      {/* Top: Title + Paid By */}
      <div>
        <div style={{ fontWeight: '600', fontSize: '14px', color: 'var(--text)' }}>
          {expense.title}
        </div>
        <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
          Paid by {expense.addedBy?.displayName || 'Unknown'}
        </div>
      </div>

      {/* Bottom: Amount left + Icons right */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}
      >
        {/* Amount bottom-left */}
        <div style={{ fontWeight: '600', color: 'var(--text)' }}>
          ${Number(expense.amount).toFixed(2)}
        </div>

        {/* Icons bottom-right */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <button
            onClick={() => handleEditExpense(group.id, expense)}
            style={{
              backgroundColor: 'var(--primary)',
              color: 'white',
              border: 'none',
              borderRadius: 'var(--radius-sm)',
              cursor: 'pointer',
              padding: '0.4rem 0.6rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <FaPencilAlt size={14} />
          </button>

          <button
            onClick={() => handleDeleteExpense(group.id, expense.id)}
            style={{
              backgroundColor: 'var(--negative)',
              color: 'white',
              border: 'none',
              borderRadius: 'var(--radius-sm)',
              cursor: 'pointer',
              padding: '0.4rem 0.6rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <FaTrash size={14} />
          </button>
        </div>
      </div>
    </div>
  ))}
</div>

) : (
                        <p style={{ margin: 0, color: 'var(--muted)', fontSize: '13px' }}>No expenses yet.</p>
                      )}
                    </div>

                    <div style={{
                      marginTop: '1rem',
                      backgroundColor: 'var(--surface-2)',
                      padding: '1rem',
                      borderRadius: 'var(--radius)',
                      border: '1px solid var(--border)'
                    }}>
                      <h6 style={{ margin: '0 0 0.75rem 0', color: 'var(--text)' }}>Balances</h6>
                      {(() => {
                        const balances = computeGroupTotalBalances(group);

                        return balances.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                            {balances.map((balance, index) => {
                              const involved = balance.from.uid === user.uid || balance.to.uid === user.uid;
                              return (
                                <div key={`${balance.from.uid}-${balance.to.uid}-${index}`} className="groups-balance-row">
                                  <div className="groups-balance-line">
                                    <strong>{balance.from.displayName}</strong> owes <strong>{balance.to.displayName}</strong>
                                  </div>
                                  <div className="groups-balance-amt num">${balance.amount.toFixed(2)}</div>
                                  {involved && (
                                    <button
                                      className="groups-settle-btn"
                                      onClick={() => setSettleTarget({ group, from: balance.from, to: balance.to, amount: Math.round(balance.amount * 100) / 100 })}
                                    >
                                      Settle up
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <p style={{ margin: 0, color: 'var(--muted)', fontSize: '13px' }}>All settled up!</p>
                        );
                      })()}
                    </div>

                    {(group.settlements || []).length > 0 && (
                      <div className="groups-payments">
                        <h6 className="groups-payments-title">Payments</h6>
                        <ul className="groups-payments-list">
                          {[...group.settlements]
                            .sort((x, y) => (y.createdDate?.seconds || 0) - (x.createdDate?.seconds || 0))
                            .map((st) => (
                              <li key={st.id} className="groups-payment">
                                <div className="groups-payment-text">
                                  <strong>{st.from.displayName}</strong> paid <strong>{st.to.displayName}</strong>
                                  <div className="groups-payment-date">
                                    {new Date(st.createdDate?.seconds ? st.createdDate.seconds * 1000 : st.createdDate).toLocaleDateString()}
                                    {st.method ? ` · via ${st.method}` : ''}
                                  </div>
                                </div>
                                <div className="groups-payment-amt num">${Number(st.amount).toFixed(2)}</div>
                                {st.recordedBy === user.uid && (
                                  <button
                                    className="groups-payment-undo"
                                    onClick={() => handleDeleteSettlement(group.id, st.id)}
                                    title="Remove payment"
                                    aria-label="Remove payment"
                                  >
                                    &times;
                                  </button>
                                )}
                              </li>
                            ))}
                        </ul>
                      </div>
                    )}

                    {group.createdBy === user.uid && (
                      <div className="groups-danger-zone">
                        <div className="groups-danger-text">
                          <div className="groups-danger-title">Delete this group</div>
                          <div className="groups-danger-desc">Permanently removes the group and all its expenses for every member.</div>
                        </div>
                        <button
                          className="groups-danger-btn"
                          onClick={() => handleDeleteGroup(group)}
                          disabled={loading}
                        >
                          Delete group
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          </div>
        )}
      </div>
    </div>
  );
};

export default Groups;
