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
