// Who shares an expense and how much each owes. `splitAmong` (uids) limits the split;
// when absent it is split equally among all members. The payer need not be included.
export const getExpenseShares = (expense, members) => {
  const amount = Number(expense.amount);
  let sharing = expense.splitAmong ? members.filter((m) => expense.splitAmong.includes(m.uid)) : members;
  if (sharing.length === 0) sharing = members;
  const perPerson = Number((amount / sharing.length).toFixed(2));
  const remainder = Number((amount - perPerson * sharing.length).toFixed(2));
  return sharing.map((member, index) => ({
    member,
    share: index === sharing.length - 1 ? Number((perPerson + remainder).toFixed(2)) : perPerson
  }));
};

// Net amounts owed between each pair of members of a group (expenses minus settlements).
export const computeGroupTotalBalances = (group) => {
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
