// Firebase web config. Paste the values from Firebase console →
// Project settings → General → Your apps → Web app → "SDK setup and configuration" (Config).
// These keys are not secret: access to data is guarded by firestore.rules.
// While apiKey is empty the app works offline only (projects stay in this browser).
export const firebaseConfig = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
};

// Your Google e-mail: the administrator who approves who may use the cloud.
// Must be the same address as ADMIN_EMAIL in firestore.rules.
export const adminEmail = '';
