// Cloud sync with Firebase: Google sign-in + projects in Firestore, shared by e-mail.
// Firestore can't store nested arrays (zone points), so the project is kept as a JSON string.
import { firebaseConfig, adminEmail } from './firebase-config.js';

let fb = null;
export const cloudConfigured = () => !!firebaseConfig.apiKey;

export async function initCloud(onUser) {
  if (!cloudConfigured()) return false;
  const [{ initializeApp }, A, F] = await Promise.all([
    import('firebase/app'), import('firebase/auth'), import('firebase/firestore'),
  ]);
  const app = initializeApp(firebaseConfig);
  fb = { A, F, auth: A.getAuth(app), db: F.getFirestore(app) };
  fb.auth.languageCode = 'pl';
  A.getRedirectResult(fb.auth).catch((e) => console.warn('redirect sign-in', e));
  A.onAuthStateChanged(fb.auth, onUser);
  return true;
}

export async function signIn() {
  const provider = new fb.A.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await fb.A.signInWithPopup(fb.auth, provider);
  } catch (e) {
    // popups are often blocked on phones: fall back to a full-page redirect
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) {
      await fb.A.signInWithRedirect(fb.auth, provider);
    } else if (e.code !== 'auth/popup-closed-by-user') throw e;
  }
}
export const signOut = () => fb.A.signOut(fb.auth);

const me = () => fb.auth.currentUser.email.toLowerCase();
const ref = (id) => fb.F.doc(fb.db, 'projects', id);

export async function listProjects() {
  const { collection, query, where, getDocs } = fb.F;
  const snap = await getDocs(query(collection(fb.db, 'projects'), where('access', 'array-contains', me())));
  return snap.docs
    .map((d) => {
      const x = d.data();
      return { id: d.id, name: x.name, ownerEmail: x.ownerEmail, access: x.access || [], updated: x.updatedAt?.toDate?.() || null, mine: x.owner === fb.auth.currentUser.uid };
    })
    .sort((a, b) => (b.updated?.getTime() || 0) - (a.updated?.getTime() || 0));
}

export async function createProject(project) {
  const { collection, addDoc, serverTimestamp } = fb.F;
  const u = fb.auth.currentUser;
  const r = await addDoc(collection(fb.db, 'projects'), {
    name: project.name || 'Projekt',
    owner: u.uid,
    ownerEmail: me(),
    access: [me()],
    data: JSON.stringify(project),
    updatedAt: serverTimestamp(),
    updatedBy: u.uid,
  });
  return r.id;
}

export async function saveProject(id, json, name) {
  const { updateDoc, serverTimestamp } = fb.F;
  await updateDoc(ref(id), { data: json, name: name || 'Projekt', updatedAt: serverTimestamp(), updatedBy: fb.auth.currentUser.uid });
}

export const deleteProject = (id) => fb.F.deleteDoc(ref(id));

export async function getAccess(id) {
  const s = await fb.F.getDoc(ref(id));
  const x = s.data();
  return { access: x.access || [], ownerEmail: x.ownerEmail, mine: x.owner === fb.auth.currentUser.uid };
}
export async function setAccess(id, emails) {
  await fb.F.updateDoc(ref(id), { access: [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))] });
}

// live updates of one project; cb({ json, mine }) or cb(null) when it is gone / no longer shared
export function watchProject(id, cb) {
  return fb.F.onSnapshot(ref(id), (s) => {
    if (!s.exists()) return cb(null);
    const x = s.data();
    cb({ json: x.data, name: x.name, byMe: x.updatedBy === fb.auth.currentUser?.uid, pending: s.metadata.hasPendingWrites });
  }, () => cb(null));
}

// ---------- access control (who may use the cloud) ----------
export const isAdmin = () => !!fb?.auth.currentUser && me() === (adminEmail || '').toLowerCase();

export async function isApproved() {
  if (isAdmin()) return true;
  try { return (await fb.F.getDoc(fb.F.doc(fb.db, 'allowed', me()))).exists(); } catch { return false; }
}
export async function requestAccess() {
  const u = fb.auth.currentUser;
  await fb.F.setDoc(fb.F.doc(fb.db, 'requests', me()), {
    email: me(), name: u.displayName || '', at: fb.F.serverTimestamp(),
  });
}
export async function listRequests() {
  const s = await fb.F.getDocs(fb.F.collection(fb.db, 'requests'));
  return s.docs.map((d) => ({ email: d.id, name: d.data().name || '' }));
}
// live list of people waiting for approval (admin only)
export function watchRequests(cb) {
  return fb.F.onSnapshot(fb.F.collection(fb.db, 'requests'), (s) => cb(s.docs.map((d) => ({ email: d.id, name: d.data().name || '' }))), (e) => console.warn(e));
}
export async function listAllowed() {
  const s = await fb.F.getDocs(fb.F.collection(fb.db, 'allowed'));
  return s.docs.map((d) => ({ email: d.id, name: d.data().name || '' }));
}
export async function approve(email, name = '') {
  email = email.trim().toLowerCase();
  await fb.F.setDoc(fb.F.doc(fb.db, 'allowed', email), { name, at: fb.F.serverTimestamp() });
  await fb.F.deleteDoc(fb.F.doc(fb.db, 'requests', email)).catch(() => {});
}
export const revoke = (email) => fb.F.deleteDoc(fb.F.doc(fb.db, 'allowed', email));
export const deny = (email) => fb.F.deleteDoc(fb.F.doc(fb.db, 'requests', email));
export const currentUser = () => fb?.auth.currentUser || null;
