import emailjs from '@emailjs/browser';

const SERVICE_ID = process.env.REACT_APP_EMAILJS_SERVICE_ID;
const TEMPLATE_ID = process.env.REACT_APP_EMAILJS_TEMPLATE_ID;
const PUBLIC_KEY = process.env.REACT_APP_EMAILJS_PUBLIC_KEY;

const money = (n) => `$${Number(n).toFixed(2)}`;

// Generic send. The EmailJS template should use: {{to_email}}, {{to_name}}, {{subject}}, {{message}}.
// Never throws: email is best-effort and must not break the app action that triggered it.
const send = async ({ toEmail, toName, subject, message }) => {
  // Only send from the deployed (production) build, never from `npm start`.
  if (process.env.NODE_ENV !== 'production') {
    console.info(`[email skipped in development] to=${toEmail} subject="${subject}"`);
    return false;
  }
  if (!SERVICE_ID || !TEMPLATE_ID || !PUBLIC_KEY || !toEmail) return false;
  try {
    await emailjs.send(
      SERVICE_ID,
      TEMPLATE_ID,
      { to_email: toEmail, to_name: toName || '', subject, message },
      { publicKey: PUBLIC_KEY }
    );
    return true;
  } catch (error) {
    console.error('Email send failed:', error);
    return false;
  }
};

export const emailService = {
  sendMemberAdded: ({ group, member, addedBy }) =>
    send({
      toEmail: member.email,
      toName: member.displayName,
      subject: `You were added to "${group.name}" on SettleExpense`,
      message:
        `${addedBy.displayName} added you to the group "${group.name}".\n\n` +
        `Group members: ${[...group.members.map((m) => m.displayName), member.displayName].join(', ')}\n` +
        `Total expenses so far: ${money(group.totalAmount || 0)}\n\n` +
        `Open SettleExpense to see the expenses and your balance.`
    }),

  // `balances` = remaining net balances after the payment: [{ from, to, amount }]
  sendSettlementSummary: ({ group, from, to, amount, method, recordedBy, balances }) => {
    const remaining = balances.length
      ? balances.map((b) => `- ${b.from.displayName} owes ${b.to.displayName} ${money(b.amount)}`).join('\n')
      : 'Everyone is settled up. Nothing is owed.';
    const message =
      `${recordedBy.displayName} recorded a payment in "${group.name}":\n\n` +
      `${from.displayName} paid ${to.displayName} ${money(amount)}${method ? ` via ${method}` : ''}\n\n` +
      `Remaining balances:\n${remaining}`;
    const subject = `Payment recorded in "${group.name}": ${from.displayName} paid ${to.displayName} ${money(amount)}`;
    return Promise.all(
      [from, to].map((p) => send({ toEmail: p.email, toName: p.displayName, subject, message }))
    );
  }
};
