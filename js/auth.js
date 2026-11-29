import { firebaseCdn, firebaseState } from "./firebase.js";

const ERRORS = {
  "auth/invalid-email": "Enter a valid email address.",
  "auth/missing-email": "Enter an email address.",
  "auth/user-not-found": "No account uses that email.",
  "auth/wrong-password": "That password does not match.",
  "auth/invalid-credential": "Email or password is incorrect.",
  "auth/email-already-in-use": "An account with this email already exists.",
  "auth/weak-password": "Use at least 6 characters in the password.",
  "auth/too-many-requests": "Too many attempts. Wait a moment and try again.",
  "auth/network-request-failed": "Network error. Check your connection and try again.",
  "auth/invalid-api-key": "The Firebase API key was rejected.",
};

let listeners = [];
let currentUser = null;

export function onUser(listener) {
  listeners.push(listener);
  listener(currentUser);
  return () => {
    listeners = listeners.filter((item) => item !== listener);
  };
}

function emit() {
  listeners.forEach((listener) => listener(currentUser));
}

export function getUser() {
  return currentUser;
}

export function authErrorMessage(error) {
  return ERRORS[error?.code] || "Something went wrong with that account request.";
}

export function validateAccount({ mode, name = "", email = "", password = "", confirm = "" }) {
  const errors = {};
  if (mode === "register" && name.trim().length < 2) {
    errors.name = "Enter the name you want friends to see.";
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    errors.email = "Enter a valid email address.";
  }
  if (password.length < 6) {
    errors.password = "Use at least 6 characters.";
  }
  if (mode === "register" && confirm !== password) {
    errors.confirm = "Those passwords do not match.";
  }
  return errors;
}

export async function startAuth() {
  const { enabled, auth } = firebaseState();
  if (!enabled || !auth) return;
  const { onAuthStateChanged } = await import(firebaseCdn("firebase-auth.js"));
  await new Promise((resolve) => {
    let first = true;
    onAuthStateChanged(auth, async (user) => {
      currentUser = user
        ? {
            uid: user.uid,
            email: user.email || "",
            name: user.displayName || "Movie fan",
          }
        : null;
      if (user) {
        try {
          await ensureProfile(user);
        } catch (error) {
          console.warn("Profile could not be saved.", error);
        }
      }
      emit();
      if (first) {
        first = false;
        resolve();
      }
    });
  });
}

async function ensureProfile(user) {
  const { db } = firebaseState();
  if (!db) return;
  const { doc, getDoc, setDoc, serverTimestamp } = await import(firebaseCdn("firebase-firestore.js"));
  const ref = doc(db, "users", user.uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      displayName: user.displayName || "Movie fan",
      email: user.email || "",
      createdAt: serverTimestamp(),
    });
  }
}

export async function registerAccount({ name, email, password }) {
  const { auth, db } = firebaseState();
  const {
    createUserWithEmailAndPassword,
    updateProfile,
  } = await import(firebaseCdn("firebase-auth.js"));
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateProfile(credential.user, { displayName: name.trim() });
  if (db) {
    const { doc, setDoc, serverTimestamp } = await import(firebaseCdn("firebase-firestore.js"));
    await setDoc(doc(db, "users", credential.user.uid), {
      displayName: name.trim(),
      email: email.trim(),
      createdAt: serverTimestamp(),
    });
  }
  currentUser = {
    uid: credential.user.uid,
    email: credential.user.email || "",
    name: name.trim(),
  };
  emit();
  return currentUser;
}

export async function loginAccount({ email, password }) {
  const { auth } = firebaseState();
  const { signInWithEmailAndPassword } = await import(firebaseCdn("firebase-auth.js"));
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  currentUser = {
    uid: credential.user.uid,
    email: credential.user.email || "",
    name: credential.user.displayName || "Movie fan",
  };
  emit();
  return currentUser;
}

export async function logoutAccount() {
  const { auth } = firebaseState();
  const { signOut } = await import(firebaseCdn("firebase-auth.js"));
  await signOut(auth);
}
