// auth.js — Google Sign-In (popup + redirect fallback), allowlist access check, users/{uid} upsert, heartbeat
import { auth, db, OWNER_UID } from "./firebase-config.js";
import {
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });

// Google OAuth embedded in-app browsers (Instagram/Facebook/WebView) mein block karta hai
export function isInAppBrowser() {
  const ua = navigator.userAgent || "";
  return /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|; wv\)|WebView/i.test(ua);
}

export function friendlyError(e) {
  const c = (e && e.code) || "";
  const map = {
    "auth/network-request-failed": "Internet check karo aur dobara try karo.",
    "auth/unauthorized-domain": "Yeh domain Firebase Console > Authentication > Settings > Authorized domains mein add karo.",
    "auth/too-many-requests": "Bahut zyada koshish. Thodi der baad try karo.",
    "auth/user-disabled": "Yeh account disable hai.",
    "auth/operation-not-allowed": "Firebase Console mein Google sign-in provider enable karo.",
    "auth/internal-error": "Internal error. Page refresh karke dobara try karo."
  };
  return map[c] || ("Login error: " + (c || (e && e.message) || "unknown"));
}

const REDIRECT_CODES = new Set([
  "auth/popup-blocked",
  "auth/operation-not-supported-in-this-environment",
  "auth/web-storage-unsupported"
]);

// Button click ke andar se hi call karo (popup ko user-gesture chahiye)
export async function signInWithGoogle() {
  try {
    await signInWithPopup(auth, provider);
    return { ok: true };
  } catch (e) {
    if (e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request") {
      return { ok: false, cancelled: true };
    }
    if (REDIRECT_CODES.has(e.code)) {
      try {
        await signInWithRedirect(auth, provider);
        return { ok: true, redirecting: true };
      } catch (e2) {
        return { ok: false, error: friendlyError(e2) };
      }
    }
    return { ok: false, error: friendlyError(e) };
  }
}

// Page load par ek baar call karo (redirect flow ke baad wapas aane par)
export async function consumeRedirectResult() {
  try {
    await getRedirectResult(auth);
    return null;
  } catch (e) {
    return friendlyError(e);
  }
}

export function watchAuth(cb) {
  return onAuthStateChanged(auth, cb);
}

export async function signOutUser() {
  await signOut(auth);
}

// Access decision: owner -> hamesha allowed. Baaki: config/access mode "open" ya allowlist mein email/UID.
// NOTE: yeh sirf UX hai. Asli enforcement firestore.rules mein hai (hasAccess()).
export async function checkAccess(user) {
  if (user.uid === OWNER_UID) return { allowed: true, role: "owner", mode: "owner" };
  if (!user.emailVerified) return { allowed: false, reason: "email_not_verified" };

  let mode = "allowlist"; // rules ke default se match karta hai (secure by default)
  try {
    const c = await getDoc(doc(db, "config", "access"));
    if (c.exists() && c.data() && typeof c.data().mode === "string") mode = c.data().mode;
  } catch (e) {
    return { allowed: false, reason: "error", detail: e.code || String(e) };
  }
  if (mode === "open") return { allowed: true, role: "user", mode };

  try {
    const email = (user.email || "").toLowerCase();
    const reads = [getDoc(doc(db, "allowlist", user.uid))];
    if (email && email.indexOf("/") < 0) reads.push(getDoc(doc(db, "allowlist", email)));
    const snaps = await Promise.all(reads);
    const ok = snaps.some((s) => s.exists());
    return ok ? { allowed: true, role: "user", mode } : { allowed: false, reason: "not_approved", mode };
  } catch (e) {
    return { allowed: false, reason: "error", detail: e.code || String(e) };
  }
}

// users/{uid}: pehli baar create (firstLoginAt), baad mein sirf name/photoURL/lastLoginAt/lastActiveAt update
export async function upsertUser(user) {
  const ref = doc(db, "users", user.uid);
  const name = String(user.displayName || "").slice(0, 100);
  const photoURL = String(user.photoURL || "").slice(0, 500);
  const email = String(user.email || "").toLowerCase();
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      uid: user.uid,
      name,
      email,
      photoURL,
      firstLoginAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
      lastActiveAt: serverTimestamp()
    });
  } else {
    await updateDoc(ref, {
      name,
      photoURL,
      lastLoginAt: serverTimestamp(),
      lastActiveAt: serverTimestamp()
    });
  }
}

// "Live users" ke liye: har ~60s par lastActiveAt update (sirf jab tab visible ho)
let hbTimer = null;
let lastBeat = 0;
let visHandler = null;

export function startHeartbeat(uid) {
  stopHeartbeat();
  lastBeat = Date.now();
  const beat = async () => {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - lastBeat < 30000) return;
    lastBeat = Date.now();
    try {
      await updateDoc(doc(db, "users", uid), { lastActiveAt: serverTimestamp() });
    } catch (e) {
      console.warn("heartbeat failed:", e.code || e);
    }
  };
  hbTimer = setInterval(beat, 60000);
  visHandler = () => { beat(); };
  document.addEventListener("visibilitychange", visHandler);
}

export function stopHeartbeat() {
  if (hbTimer) clearInterval(hbTimer);
  hbTimer = null;
  if (visHandler) document.removeEventListener("visibilitychange", visHandler);
  visHandler = null;
}
