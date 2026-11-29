import { firebaseCdn, firebaseState } from "./firebase.js";

const GUEST_KEY = "mnm-watchlist-guest";
let items = [];
let userId = null;
let unsubscribeCloud = null;
let watchSeq = 0;
const listeners = new Set();

function readGuest() {
  try {
    const parsed = JSON.parse(localStorage.getItem(GUEST_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeGuest(list) {
  localStorage.setItem(GUEST_KEY, JSON.stringify(list));
}

function emit() {
  listeners.forEach((listener) => listener(items));
}

export function onWatchlist(listener) {
  listeners.add(listener);
  listener(items);
  return () => listeners.delete(listener);
}

export function getWatchlist() {
  return items;
}

export function isSaved(id) {
  return items.some((movie) => Number(movie.id) === Number(id));
}

function slim(movie) {
  return {
    id: Number(movie.id),
    title: movie.title,
    overview: movie.overview || "",
    posterPath: movie.posterPath || "",
    backdropPath: movie.backdropPath || "",
    rating: movie.rating || 0,
    voteCount: movie.voteCount || 0,
    popularity: movie.popularity || 0,
    releaseDate: movie.releaseDate || "",
    year: movie.year || "",
    genreIds: movie.genreIds || [],
    runtime: movie.runtime || null,
  };
}

async function cloudTools() {
  return import(firebaseCdn("firebase-firestore.js"));
}

export async function setWatchlistUser(user) {
  const seq = ++watchSeq;
  if (unsubscribeCloud) {
    unsubscribeCloud();
    unsubscribeCloud = null;
  }
  userId = user?.uid || null;
  const { enabled, db } = firebaseState();

  if (!userId || !enabled || !db) {
    items = readGuest();
    emit();
    return;
  }
  if (seq !== watchSeq) return;

  const { collection, doc, setDoc, onSnapshot, serverTimestamp } = await cloudTools();
  const ref = collection(db, "users", userId, "watchlist");
  const guest = readGuest();

  await new Promise((resolve) => {
    let merged = false;
    unsubscribeCloud = onSnapshot(ref, async (snapshot) => {
      items = snapshot.docs
        .map((entry) => entry.data())
        .sort((a, b) => (b.addedAt?.seconds || 0) - (a.addedAt?.seconds || 0));
      if (!merged) {
        merged = true;
        const missing = guest.filter((movie) => !items.some((item) => Number(item.id) === Number(movie.id)));
        for (const movie of missing) {
          await setDoc(doc(ref, String(movie.id)), {
            ...slim(movie),
            addedAt: serverTimestamp(),
          });
        }
        if (missing.length) writeGuest([]);
        resolve();
      }
      emit();
    }, () => {
      items = readGuest();
      emit();
      resolve();
    });
  });
}

export async function toggleWatch(movie) {
  const saved = isSaved(movie.id);
  const next = slim(movie);
  const { enabled, db } = firebaseState();

  if (userId && enabled && db) {
    const { doc, setDoc, deleteDoc, serverTimestamp } = await cloudTools();
    const ref = doc(db, "users", userId, "watchlist", String(next.id));
    if (saved) await deleteDoc(ref);
    else await setDoc(ref, { ...next, addedAt: serverTimestamp() });
    return !saved;
  }

  items = saved
    ? items.filter((item) => Number(item.id) !== Number(next.id))
    : [next, ...items.filter((item) => Number(item.id) !== Number(next.id))];
  writeGuest(items);
  emit();
  return !saved;
}

export function findSaved(id) {
  return items.find((movie) => Number(movie.id) === Number(id)) || null;
}
