import { groupsService } from './groupsService';
import { emailService } from './emailService';
import { notificationsService } from './notificationsService';
import { computeGroupTotalBalances } from './splitUtils';
import { formatMoney, groupCurrency } from './currency';

// Records a payment from `from` to `to` in `group`, notifies/emails the other
// people involved and reports whether everyone is now settled.
export const recordSettlement = async ({ group, from: fromParty, to: toParty, amount, method, user }) => {
  const currency = groupCurrency(group);
  // Callers may pass just { uid, displayName }; take the full member (with email) from the group.
  const full = (p) => ({ ...(group.members || []).find((m) => m.uid === p.uid), ...p });
  const from = full(fromParty);
  const to = full(toParty);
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
      message: `${who} recorded a payment: ${from.displayName} paid ${to.displayName} ${formatMoney(amount, currency)}${method ? ` via ${method}` : ''}.`
    })
  );
  emailService.sendSettlementSummary({
    group,
    from,
    to,
    amount,
    method,
    recordedBy: { displayName: who },
    balances
  });
  const allSettled = balances.length === 0 && (group.expenses || []).length > 0;
  return { allSettled };
};
