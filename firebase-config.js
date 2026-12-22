// firebase-config.js — SIRF yahi file hai jisme tumhe apni values bharni hain.
// Firebase web config SECRET nahi hota (public identifier hai). Asli security Firestore Rules + App Check se aati hai.
// KABHI yahan AI API key / service-account / secret mat daalna.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  browserPopupRedirectResolver
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  initializeAppCheck,
  ReCaptchaV3Provider,
  getToken
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js";

// 1) Firebase Console > Project settings > Your apps > Web app > Config
export const firebaseConfig = {
  apiKey: "PASTE_FIREBASE_WEB_API_KEY",
  authDomain: "PASTE_PROJECT_ID.firebaseapp.com",
  projectId: "PASTE_PROJECT_ID",
  storageBucket: "PASTE_PROJECT_ID.appspot.com",
  messagingSenderId: "PASTE_SENDER_ID",
  appId: "PASTE_APP_ID"
};

// 2) Owner ka UID (Firebase Console > Authentication > Users > User UID).
//    Pehle UID pata nahi ho to "PENDING" rehne do: login karoge to "Access Denied" screen par tumhara UID dikhega,
//    use yahan AUR firestore.rules mein (PASTE_OWNER_UID ki jagah) daal do.
export const OWNER_UID = "PENDING";

// 3) App Check (reCAPTCHA v3) site key — guidance README mein. Khaali rakho to App Check off rahega.
export const APP_CHECK_SITE_KEY = "";

// 4) AI backend (Cloud Function / proxy) ka URL. Khaali rakho to AI "not connected" dikhayega.
export const AI_PROXY_URL = "";

export const CONFIGURED = ![
  firebaseConfig.apiKey,
  firebaseConfig.projectId,
  firebaseConfig.appId
].some((v) => !v || String(v).startsWith("PASTE"));

export let app = null;
export let auth = null;
export let db = null;
export let appCheck = null;

if (CONFIGURED) {
  app = initializeApp(firebaseConfig);

  if (APP_CHECK_SITE_KEY) {
    // localhost par development ke liye debug token (console mein token print hota hai)
    if (["localhost", "127.0.0.1"].includes(location.hostname)) {
      self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }
    try {
      appCheck = initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(APP_CHECK_SITE_KEY),
        isTokenAutoRefreshEnabled: true
      });
    } catch (e) {
      console.warn("App Check init failed:", e);
    }
  }

  // Mobile in-app browsers mein IndexedDB block ho sakta hai, isliye fallback persistence list
  auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
    popupRedirectResolver: browserPopupRedirectResolver
  });
  db = getFirestore(app);
}

export async function getAppCheckToken() {
  if (!appCheck) return "";
  try {
    const t = await getToken(appCheck, false);
    return t && t.token ? t.token : "";
  } catch (e) {
    return "";
  }
}
