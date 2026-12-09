// Firebase web config (Firebase console → Project settings → General → Your apps → Web app).
// These keys are not secret: access to data is guarded by firestore.rules.
export const firebaseConfig = {
  apiKey: 'AIzaSyDfq1xUd0Hh0HHQWUqYQwABlLlsai6FtbU',
  authDomain: 'mysweethome-878e7.firebaseapp.com',
  projectId: 'mysweethome-878e7',
  storageBucket: 'mysweethome-878e7.firebasestorage.app',
  messagingSenderId: '1064088122808',
  appId: '1:1064088122808:web:a88255c054a37f885c0b4d',
};

// The administrator who approves who may use the cloud.
// Must be the same address as in firestore.rules (adminEmail()).
export const adminEmail = 'dariusz.jendryczka@gmail.com';
