import emailjs from '@emailjs/browser';
import { formatMoney, groupCurrency } from './currency';

const SERVICE_ID = process.env.REACT_APP_EMAILJS_SERVICE_ID;
const TEMPLATE_ID = process.env.REACT_APP_EMAILJS_TEMPLATE_ID;
const PUBLIC_KEY = process.env.REACT_APP_EMAILJS_PUBLIC_KEY;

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
  // One reminder per person who owes money in the group. `debts` = [{ to, amount }]
  sendReminder: ({ group, debtor, debts, sentBy }) => {
    const money = (n) => formatMoney(n, groupCurrency(group));
    const lines = debts.map((d) => `- ${d.to.displayName}: ${money(d.amount)}`).join('\n');
    return send({
      toEmail: debtor.email,
      toName: debtor.displayName,
      subject: `Reminder: you have a balance to settle in "${group.name}"`,
      message:
        `${sentBy.displayName} sent a reminder about "${group.name}".\n\n` +
        `You owe:\n${lines}\n\n` +
        `Open SettleExpense to settle up.`
    });
  },

  // `balances` = remaining net balances after the payment: [{ from, to, amount }]
  sendSettlementSummary: ({ group, from, to, amount, method, recordedBy, balances }) => {
    const money = (n) => formatMoney(n, groupCurrency(group));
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
