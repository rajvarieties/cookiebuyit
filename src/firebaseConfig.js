// Fill these in from Firebase console → Project settings → Your apps → Web app.
// Also create a Realtime Database (the databaseURL below) and set its rules (see README).
import { initializeApp } from 'firebase/app';
import { getDatabase } from 'firebase/database';

const firebaseConfig = {
  apiKey: 'AIzaSyBFp6SX-jFPNxi3AyCP5yE6cgpxnNMuwQ0',
  authDomain: 'cookiebuyit-fc558.firebaseapp.com',
  databaseURL: 'https://cookiebuyit-fc558-default-rtdb.firebaseio.com',
  projectId: 'cookiebuyit-fc558',
  storageBucket: 'cookiebuyit-fc558.firebasestorage.app',
  messagingSenderId: '458507151684',
  appId: '1:458507151684:web:3da1e9a24671d21a744f11',
  measurementId: 'G-L5CZFG22X9',
};

// Razorpay public key id (rzp_test_... while testing, rzp_live_... in production)
export const RAZORPAY_KEY_ID = 'rzp_test_U8lxycVj9aphFH';

export const isFirebaseConfigured = !firebaseConfig.apiKey.startsWith('YOUR_');
export const rtdb = getDatabase(initializeApp(firebaseConfig));
