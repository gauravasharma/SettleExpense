import { db } from './firebase';
import { collection, addDoc, query, where, onSnapshot, doc, updateDoc, writeBatch } from 'firebase/firestore';

export const notificationsService = {
  // Create a notification for one user. Best-effort: never throws.
  create: async (userId, { type, message, groupId, groupName, currency }) => {
    if (!userId) return;
    try {
      await addDoc(collection(db, 'notifications'), {
        userId,
        type,
        message,
        groupId: groupId || null,
        groupName: groupName || '',
        ...(currency ? { currency } : {}),
        read: false,
        createdDate: new Date()
      });
    } catch (error) {
      console.error('Failed to create notification:', error);
    }
  },

  // Live list of a user's notifications, newest first.
  subscribe: (userId, callback) =>
    onSnapshot(
      query(collection(db, 'notifications'), where('userId', '==', userId)),
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        const time = (n) => (n.createdDate?.seconds ? n.createdDate.seconds * 1000 : new Date(n.createdDate).getTime());
        callback(items.sort((a, b) => time(b) - time(a)).slice(0, 30));
      },
      (error) => console.error('Notifications listener error:', error)
    ),

  markRead: (id) => updateDoc(doc(db, 'notifications', id), { read: true }),

  markAllRead: async (items) => {
    const batch = writeBatch(db);
    items.filter((n) => !n.read).forEach((n) => batch.update(doc(db, 'notifications', n.id), { read: true }));
    await batch.commit();
  }
};
