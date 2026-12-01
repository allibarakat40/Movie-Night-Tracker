const FIREBASE_VERSION = "11.6.1";
const CDN = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;

let auth = null;
let db = null;
let enabled = false;
let tested = false;
let status = "missing";

function firebaseConfig() {
  const config = window.APP_CONFIG?.firebase || {};
  const required = ["apiKey", "authDomain", "projectId", "appId"];
  const complete = required.every((key) => {
    const value = String(config[key] || "").trim();
    return value && !/your_|000000/i.test(value);
  });
  return complete ? config : null;
}

async function testApiKey(apiKey) {
  try {
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:createAuthUri?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        continueUri: window.location.origin || "http://localhost",
        identifier: "connection-check@example.com",
      }),
    });
    const body = await response.json().catch(() => ({}));
    const message = body?.error?.message || "";
    return response.ok && !message.includes("API_KEY_INVALID") && !message.includes("CONFIGURATION_NOT_FOUND");
  } catch {
    return false;
  }
}

export async function initFirebase() {
  const config = firebaseConfig();
  if (!config) {
    status = "missing";
    enabled = false;
    tested = true;
    return { enabled, status, tested };
  }

  try {
    const keyWorks = await testApiKey(config.apiKey);
    if (!keyWorks) {
      status = "invalid";
      enabled = false;
      tested = true;
      return { enabled, status, tested };
    }
    const { initializeApp } = await import(`${CDN}/firebase-app.js`);
    const { getAuth } = await import(`${CDN}/firebase-auth.js`);
    const { getFirestore } = await import(`${CDN}/firebase-firestore.js`);
    const app = initializeApp(config);
    auth = getAuth(app);
    db = getFirestore(app);
    enabled = true;
    tested = true;
    status = "ready";
  } catch (error) {
    console.warn("Firebase could not be initialised.", error);
    enabled = false;
    status = "error";
    tested = true;
  }

  return { enabled, status, tested };
}

export function firebaseState() {
  return { auth, db, enabled, status, tested };
}

export function firebaseCdn(moduleName) {
  return `${CDN}/${moduleName}`;
}
