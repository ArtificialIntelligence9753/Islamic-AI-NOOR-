/* =====================================================================
   auth.js — Google Sign-In (popup + redirect fallback), access gate, users/{uid} doc
   ===================================================================== */
import { auth, db, OWNER_UID } from "./firebase-config.js";
import { logEvent } from "./logger.js";
import {
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc, getDoc, setDoc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

export function ownerConfigured() {
  return typeof OWNER_UID === "string" && OWNER_UID.length > 0 && !/^PASTE/.test(OWNER_UID);
}
/* NOTE: yeh client-side check sirf UI ke liye hai. Asli enforcement firestore.rules karte hain. */
export function isOwner(user) {
  return !!user && ownerConfigured() && user.uid === OWNER_UID;
}

export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    const code = e && e.code;
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return;
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment" || code === "auth/web-storage-unsupported") {
      await signInWithRedirect(auth, provider); // mobile browsers jahan popup block ho
      return;
    }
    throw e;
  }
}

export function authErrorText(e) {
  const c = (e && e.code) || "";
  if (c === "auth/unauthorized-domain") return "Yeh domain Firebase mein authorized nahi hai. Firebase Console > Authentication > Settings > Authorized domains mein add karo (local test ke liye 127.0.0.1 ki jagah localhost kholo).";
  if (c === "auth/network-request-failed") return "Internet ki dikkat hai. Connection check karke dobara try karo.";
  if (c === "auth/operation-not-allowed") return "Firebase Console mein Google sign-in enable nahi hai.";
  if (c === "auth/popup-blocked") return "Popup block ho gaya. Browser mein popup allow karo.";
  if (c === "permission-denied" || c === "firestore/permission-denied") return "Server ne access nahi diya. Firestore rules deploy hui hain? Owner UID rules mein sahi hai?";
  if (c === "unavailable") return "Server abhi available nahi. Thodi der baad try karo.";
  return (e && (e.code || e.message)) || "Kuch gadbad ho gayi";
}

/* Invite-only mode: config/access.inviteOnly == true ho to sirf allowlist (email ya UID) wale andar aa sakte hain.
   Owner hamesha allowed. Koi bhi read fail ho to FAIL CLOSED (access nahi). */
export async function checkAccess(user) {
  if (isOwner(user)) return { allowed: true };
  const cfg = await getDoc(doc(db, "config", "access"));
  const inviteOnly = cfg.exists() && cfg.data().inviteOnly === true;
  if (!inviteOnly) return { allowed: true };
  const keys = [user.uid];
  if (user.email) keys.push(user.email.toLowerCase());
  for (const k of keys) {
    const s = await getDoc(doc(db, "allowlist", k));
    if (s.exists()) return { allowed: true };
  }
  return { allowed: false, reason: "not_allowlisted" };
}

/* users/{uid}: pehli baar banao (firstLoginAt), baad mein sirf allowed fields update.
   role / isAdmin jaisi koi field hai hi nahi — owner sirf OWNER_UID se pehchana jata hai. */
export async function upsertUser(user, touchLogin) {
  const ref = doc(db, "users", user.uid);
  const snap = await getDoc(ref);
  const name = String(user.displayName || "").slice(0, 100);
  const photo = String(user.photoURL || "").slice(0, 500);
  if (!snap.exists()) {
    await setDoc(ref, {
      uid: user.uid,
      name: name,
      email: String(user.email || "").toLowerCase(),
      photoURL: photo,
      firstLoginAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
      lastActiveAt: serverTimestamp()
    });
    return true;
  }
  const upd = { name: name, photoURL: photo, lastActiveAt: serverTimestamp() };
  if (touchLogin) upd.lastLoginAt = serverTimestamp();
  await updateDoc(ref, upd);
  return false;
}

export function watchAuth(h) {
  getRedirectResult(auth).catch(function (e) { if (h.onError) h.onError(e); });
  return onAuthStateChanged(auth, async function (user) {
    if (!user) { h.onSignedOut(); return; }
    try { await h.onSignedIn(user); } catch (e) { if (h.onError) h.onError(e); }
  });
}

export async function signOutUser(opts) {
  if (!opts || opts.log !== false) {
    try { await logEvent("logout"); } catch (e) {} // signOut se PEHLE, warna rules write rok denge
  }
  await signOut(auth);
}
