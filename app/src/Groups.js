import React, { useState, useEffect } from 'react';
import { notify, toast } from './Notice';
import { useAuth } from './AuthContext';
import { groupsService } from './groupsService';
import { db } from './firebase';
import { doc, getDoc } from 'firebase/firestore';
import { emailService } from './emailService';
import { getExpenseShares, computeGroupTotalBalances } from './splitUtils';
import { recordSettlement } from './settleUp';
import { formatMoney, groupCurrency, getCurrency } from './currency';
import { notificationsService } from './notificationsService';
import { friendsService } from './friendsService';
import { FaPencilAlt, FaTrash } from "react-icons/fa";
import './Groups.css';
import ConfirmDialog from './ConfirmDialog';
import SettleDialog from './SettleDialog';

const Groups = () => {
  const { user, currency } = useAuth();
  // Amounts in a group are always shown in that group's currency
  const money = (n, group) => formatMoney(n, groupCurrency(group));
  const [pendingMember, setPendingMember] = useState(null); // { friend, theirs, ours } when currencies differ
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
  const [pendingReminder, setPendingReminder] = useState(null);
  const [view, setView] = useState('active'); // 'active' | 'settled' | 'archived'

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
        { name: groupName, description: groupDescription, currency },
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

  // Adding someone who uses a different currency: ask first, since this group's amounts
  // stay in the group's currency for everyone.
  const handleAddMemberToGroup = async (friendData) => {
    const friend = friendData.senderId === user.uid ? friendData.receiverData : friendData.senderData;
    const group = groups.find((g) => g.id === selectedGroupId);
    setLoading(true);
    let theirs = null;
    try {
      const snap = await getDoc(doc(db, 'users', friend.uid));
      theirs = snap.exists() ? snap.data().currency : null;
    } catch (error) {
      console.error('Could not read member currency:', error);
    }
    setLoading(false);
    const ours = groupCurrency(group);
    if (theirs && getCurrency(theirs).code === theirs && theirs !== ours) {
      setPendingMember({ friend, theirs, ours, group });
      return;
    }
    await addMember(friend);
  };

  const addMember = async (friend) => {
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
      const { allSettled } = await recordSettlement({ group, from, to, amount, method, user });
      // Everyone settled up: the group was moved to the archive
      if (allSettled) {
        if (expandedGroupId === group.id) setExpandedGroupId(null);
        notify(`Everyone is settled up in "${group.name}". The group moved to Settled.`, 'success');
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
        const total = money(newExpense.amount, group);
        const shares = getExpenseShares(newExpense, group.members);
        const recipients = new Set([payer.uid, ...shares.map((x) => x.member.uid)]);
        recipients.delete(user.uid);
        recipients.forEach((uid) => {
          const mine = shares.find((x) => x.member.uid === uid);
          let message = `${who} added "${newExpense.title}" (${total}) in "${group.name}".`;
          if (uid === payer.uid) message += ' Paid by you.';
          if (mine && uid !== payer.uid) message += ` Your share: ${money(mine.share, group)}.`;
          notificationsService.create(uid, {
            type: 'expense',
            groupId: group.id,
            groupName: group.name,
            currency: groupCurrency(group),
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

  // Settled = has expenses and nobody owes anything (derived). Archived = put away by hand.
  const categoryOf = (g) => {
    if (g.archivedManually) return 'archived';
    if ((g.expenses || []).length > 0 && computeGroupTotalBalances(g).length === 0) return 'settled';
    return 'active';
  };
  const countOf = (v) => groups.filter((g) => categoryOf(g) === v).length;
  const visibleGroups = groups.filter((g) => categoryOf(g) === view);

  // Email (and notify in-app) everyone who owes money in this group
  const handleSendReminders = async (group, balances) => {
    const last = group.lastReminderAt?.seconds ? group.lastReminderAt.seconds * 1000 : 0;
    if (Date.now() - last < 60 * 60 * 1000) {
      toast('A reminder for this group was already sent in the last hour.', 'warning');
      return;
    }
    const byDebtor = {};
    balances.forEach((b) => {
      (byDebtor[b.from.uid] = byDebtor[b.from.uid] || { debtor: b.from, debts: [] }).debts.push({ to: b.to, amount: b.amount });
    });
    const sentBy = { displayName: user.displayName || user.email };
    setLoading(true);
    try {
      const entries = Object.values(byDebtor);
      const results = await Promise.all(entries.map(async ({ debtor, debts }) => {
        const total = debts.reduce((sum, d) => sum + d.amount, 0);
        notificationsService.create(debtor.uid, {
          type: 'reminder',
          groupId: group.id,
          groupName: group.name,
          message: `${sentBy.displayName} sent a reminder: you owe ${money(total, group)} in "${group.name}".`
        });
        return emailService.sendReminder({ group, debtor, debts, sentBy });
      }));
      // The one-hour limit only starts once an email actually went out
      if (results.some(Boolean)) await groupsService.markReminderSent(group.id);
      const names = entries.map((e) => e.debtor.displayName.split(' ')[0]);
      const who = names.length <= 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
      if (results.every(Boolean)) {
        toast(`Reminder sent to ${who} for "${group.name}".`, 'success');
      } else if (process.env.NODE_ENV !== 'production') {
        toast(`Reminder sent in the app to ${who}. Emails are only sent from the live site.`, 'warning');
      } else {
        toast(`Reminder sent in the app to ${who}, but the email could not be delivered.`, 'error');
      }
    } catch (error) {
      console.error('Failed to send reminders:', error);
      notify('Failed to send reminders. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleArchive = async (group, archived) => {
    try {
      await groupsService.setGroupArchived(group.id, archived);
      if (archived && expandedGroupId === group.id) setExpandedGroupId(null);
    } catch (error) {
      console.error('Failed to update archive state:', error);
      notify('Could not update the group. Please try again.');
    }
  };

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
      {pendingMember && (
        <ConfirmDialog
          title="Different currency"
          confirmLabel="Add anyway"
          message={`${pendingMember.friend.displayName} uses ${getCurrency(pendingMember.theirs).symbol} ${pendingMember.theirs}, but "${pendingMember.group?.name}" is in ${getCurrency(pendingMember.ours).symbol} ${pendingMember.ours}. All expenses and payments in this group will stay in ${pendingMember.ours} for everyone, including ${pendingMember.friend.displayName}.`}
          busy={loading}
          onConfirm={async () => {
            await addMember(pendingMember.friend);
            setPendingMember(null);
          }}
          onCancel={() => setPendingMember(null)}
        />
      )}
      {pendingReminder && (
        <ConfirmDialog
          title="Send reminders?"
          confirmLabel="Send"
          message={`Everyone who owes money in "${pendingReminder.group.name}" will get an email and an in-app notification.`}
          busy={loading}
          onConfirm={async () => {
            const { group, balances } = pendingReminder;
            await handleSendReminders(group, balances);
            setPendingReminder(null);
          }}
          onCancel={() => setPendingReminder(null)}
        />
      )}
      {settleTarget && (
        <SettleDialog
          from={settleTarget.from}
          to={settleTarget.to}
          maxAmount={settleTarget.amount}
          currency={groupCurrency(settleTarget.group)}
          busy={loading}
          onConfirm={handleRecordSettlement}
          onCancel={() => setSettleTarget(null)}
        />
      )}
      <div className="groups-header">
        <div className="groups-tabs" role="tablist">
          {[['active', 'Active'], ['settled', 'Settled'], ['archived', 'Archived']].map(([id, label]) => (
            <button key={id} role="tab" aria-selected={view === id} className={`groups-tab ${view === id ? 'active' : ''}`} onClick={() => setView(id)}>
              {label} ({countOf(id)})
            </button>
          ))}
        </div>
        <button
          onClick={() => setShowCreateForm(!showCreateForm)}
          className={`groups-add-fab ${showCreateForm ? 'open' : ''}`}
          title={showCreateForm ? 'Cancel' : 'Create group'}
          aria-label={showCreateForm ? 'Cancel' : 'Create group'}
        >
          +
        </button>
      </div>

      {/* Create Group Form */}
      {showCreateForm && (
        <div className="groups-form-section">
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
        {visibleGroups.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--muted)', textAlign: 'center' }}>
            {view === 'archived'
              ? 'No archived groups. Archive a settled group to tuck it away here.'
              : view === 'settled'
                ? 'No settled groups yet. Groups appear here once everyone is settled up.'
                : 'No groups yet. Create your first group to get started!'}
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {visibleGroups.map((group) => {
              const isExpanded = expandedGroupId === group.id;
              const totals = computeMemberTotals(group);
              // Settled (or archived, which requires settled): read-only except archive and delete
              const groupBalances = computeGroupTotalBalances(group);
              const locked = (group.expenses || []).length > 0 && groupBalances.length === 0;
              const canDelete = group.createdBy === user.uid;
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
                    {groupBalances.length > 0 && (
                      <button
                        onClick={() => setPendingReminder({ group, balances: groupBalances })}
                        className="groups-add-member-btn groups-remind-icon"
                        title="Send reminder to everyone who owes"
                        aria-label="Send reminder"
                        disabled={loading}
                      >
                        <svg className="btn-icon" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                          <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></g>
                        </svg>
                      </button>
                    )}
                    </div>
                    <div className="groups-card-bottom">
                      <div className="groups-card-bottom-left" title={createdTooltip}>
                        <div className="groups-card-row-meta">
                          <span className={`groups-card-balance ${myNetRounded > 0 ? 'positive' : myNetRounded < 0 ? 'negative' : 'settled'}`}>
                            {myNetRounded > 0
                              ? `You're owed ${money(myNetRounded, group)}`
                              : myNetRounded < 0
                                ? `You owe ${money(Math.abs(myNetRounded), group)}`
                                : 'Settled up'}
                          </span>
                          <span className="groups-card-sub">
                            {money(group.totalAmount || 0, group)} total · {group.members.length} member{group.members.length === 1 ? '' : 's'}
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
                          disabled={locked}
                          title={locked ? 'This group is settled' : expenseGroupId === group.id && showAddExpenseForm ? 'Close add expense' : 'Add expense'}
                        >
                          <svg className="btn-icon" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden>
                            <path d="M12 5v14m7-7H5" strokeWidth="2" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                          </svg>
                          <span className="btn-label">{expenseGroupId === group.id && showAddExpenseForm ? 'Close' : 'Add Expense'}</span>
                        </button>
                        <button
                          onClick={() => handleAddMemberButtonClick(group.id)}
                          className="groups-add-member-btn"
                          disabled={locked}
                          title={locked ? 'This group is settled' : selectedGroupId === group.id && showAddMemberForm ? 'Close add member' : 'Add member'}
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
                    {!locked && expenseGroupId === group.id && showAddExpenseForm && (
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
                              <label className="gf-label">Amount ({groupCurrency(group)})</label>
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
                    {!locked && selectedGroupId === group.id && showAddMemberForm && (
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
                                  <span style={{ color: 'var(--positive)' }}>Paid: {money(totals[member.uid]?.paid || 0, group)}</span> • 
                                  <span style={{ color: Math.max(0, (totals[member.uid]?.owed || 0) - (totals[member.uid]?.paid || 0)) > 0 ? 'var(--negative)' : 'var(--positive)' }}>
                                    Owes: {money(Math.max(0, (totals[member.uid]?.owed || 0) - (totals[member.uid]?.paid || 0)), group)}
                                  </span>
                                </div>
                              </div>
                            </div>
                            {!locked && member.uid !== group.createdBy && (user.uid === group.createdBy || member.uid === user.uid) && (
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
          {money(expense.amount, group)}
        </div>

        {/* Icons bottom-right */}
        {!locked && <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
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
        </div>}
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
                      <div className="groups-balances-head">
                        <h6 style={{ margin: 0, color: 'var(--text)' }}>Balances</h6>
                        {groupBalances.length > 0 && (
                          <button className="groups-remind-btn" onClick={() => setPendingReminder({ group, balances: groupBalances })} disabled={loading}>
                            Send reminder
                          </button>
                        )}
                      </div>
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
                                  <div className="groups-balance-amt num">{money(balance.amount, group)}</div>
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
                          <div className="groups-settled-row">
                            <p style={{ margin: 0, color: 'var(--muted)', fontSize: '13px' }}>All settled up!</p>
                            {group.archivedManually ? (
                              <button className="groups-archive-btn" onClick={() => handleArchive(group, false)}>Unarchive</button>
                            ) : (
                              <button className="groups-archive-btn" onClick={() => handleArchive(group, true)}>Archive</button>
                            )}
                          </div>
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
                                <div className="groups-payment-amt num">{money(st.amount, group)}</div>
                                {!locked && st.recordedBy === user.uid && (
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

                    {canDelete && (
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
