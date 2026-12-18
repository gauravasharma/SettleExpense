import React, { createContext, useContext, useEffect, useState } from 'react';
import { auth, googleProvider, db } from './firebase';
import { signInWithPopup, signOut, onAuthStateChanged } from 'firebase/auth';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { CURRENCIES, detectCurrency } from './currency';

const AuthContext = createContext();

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [currency, setCurrencyState] = useState(detectCurrency);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        // Save user info to Firestore
        const saved = await saveUserToFirestore(user);
        if (saved) setCurrencyState(saved);
        setUser(user);
      } else {
        setUser(null);
      }
      setLoading(false);
    });

    return unsubscribe;
  }, []);

  const saveUserToFirestore = async (user) => {
    try {
      const userRef = doc(db, 'users', user.uid);
      const userSnap = await getDoc(userRef);

      // Currency is picked from the browser's time zone on first sign-in (India -> INR)
      // and remembered, so travelling doesn't flip it. It can be changed in the account menu.
      if (!userSnap.exists()) {
        const detected = detectCurrency();
        // Create new user document
        await setDoc(userRef, {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          photoURL: user.photoURL,
          currency: detected,
          createdAt: new Date(),
          lastLogin: new Date()
        });
        return detected;
      }
      const stored = userSnap.data().currency;
      const currency = CURRENCIES[stored] ? stored : detectCurrency();
      // Update last login (and back-fill currency for users created before it existed)
      await setDoc(userRef, {
        lastLogin: new Date(),
        ...(stored === currency ? {} : { currency })
      }, { merge: true });
      return currency;
    } catch (error) {
      console.error('Error saving user to Firestore:', error);
      return null;
    }
  };

  const setCurrency = async (code) => {
    if (!CURRENCIES[code]) return;
    setCurrencyState(code);
    if (!user) return;
    try {
      await setDoc(doc(db, 'users', user.uid), { currency: code }, { merge: true });
    } catch (error) {
      console.error('Error saving currency:', error);
    }
  };

  const signInWithGoogle = async () => {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      return result.user;
    } catch (error) {
      console.error('Error signing in with Google:', error);
      throw error;
    }
  };

  const logout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error('Error signing out:', error);
      throw error;
    }
  };

  const value = {
    user,
    loading,
    currency,
    setCurrency,
    signInWithGoogle,
    logout
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};