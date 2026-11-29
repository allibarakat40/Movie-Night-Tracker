import { firebaseCdn, firebaseState } from "./firebase.js";

const STORAGE_KEY = "mnm-sessions";
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function readAll() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeAll(sessions) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
}

function makeCode() {
  const bytes = new Uint32Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => ALPHABET[value % ALPHABET.length]).join("");
}

function normalise(session) {
  if (!session) return null;
  const participants = Array.isArray(session.participants)
    ? session.participants
    : Object.values(session.participants || {});
  return { ...session, participants };
}

export function createLocalId() {
  return `local-${crypto.randomUUID()}`;
}

export async function createSession({ hostId, hostName }) {
  const code = makeCode();
  const session = {
    code,
    hostId,
    hostName,
    createdAt: new Date().toISOString(),
    participants: [],
  };
  const { enabled, db } = firebaseState();
  if (enabled && db && hostId && !String(hostId).startsWith("local-")) {
    const { doc, setDoc, serverTimestamp } = await import(firebaseCdn("firebase-firestore.js"));
    await setDoc(doc(db, "sessions", code), {
      code,
      hostId,
      hostName,
      createdAt: serverTimestamp(),
    });
    return { ...session, remote: true };
  }

  const all = readAll();
  all[code] = session;
  writeAll(all);
  return { ...session, remote: false };
}

export async function getSession(code) {
  const clean = String(code || "").trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(clean)) return null;
  const { enabled, db } = firebaseState();
  if (enabled && db) {
    const { doc, getDoc, getDocs, collection } = await import(firebaseCdn("firebase-firestore.js"));
    const snap = await getDoc(doc(db, "sessions", clean));
    if (!snap.exists()) return null;
    const people = await getDocs(collection(db, "sessions", clean, "participants"));
    return {
      ...snap.data(),
      code: clean,
      remote: true,
      participants: people.docs.map((entry) => entry.data()),
    };
  }
  return normalise(readAll()[clean]) ;
}

export async function saveParticipant(code, participant) {
  const clean = String(code || "").trim().toUpperCase();
  const { enabled, db } = firebaseState();
  if (enabled && db && participant.id && !String(participant.id).startsWith("local-")) {
    const { doc, setDoc, serverTimestamp } = await import(firebaseCdn("firebase-firestore.js"));
    await setDoc(doc(db, "sessions", clean, "participants", participant.id), {
      ...participant,
      updatedAt: serverTimestamp(),
    });
    return getSession(clean);
  }

  const all = readAll();
  const session = normalise(all[clean]);
  if (!session) throw new Error("That session code does not exist on this browser.");
  const people = session.participants.filter((person) => person.id !== participant.id);
  people.push({ ...participant, updatedAt: new Date().toISOString() });
  all[clean] = { ...session, participants: people };
  writeAll(all);
  return normalise(all[clean]);
}

export function subscribeSession(code, onChange) {
  const clean = String(code || "").trim().toUpperCase();
  const { enabled, db } = firebaseState();
  let closed = false;

  if (enabled && db) {
    let unsubscribe = () => {};
    import(firebaseCdn("firebase-firestore.js")).then(({ collection, onSnapshot }) => {
      if (closed) return;
      unsubscribe = onSnapshot(collection(db, "sessions", clean, "participants"), () => {
        getSession(clean).then((session) => {
          if (!closed && session) onChange(session);
        }).catch(() => {});
      });
    });
    return () => {
      closed = true;
      unsubscribe();
    };
  }

  const notify = () => {
    const session = normalise(readAll()[clean]);
    if (session) onChange(session);
  };
  const onStorage = (event) => {
    if (event.key === STORAGE_KEY) notify();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
