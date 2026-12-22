/* =====================================================================
   firebase-config.js
   Yahin apni Firebase details bharni hain. Baaki files isse import karti hain.
   NOTE: Firebase web "apiKey" secret nahi hota (yeh sirf project ki pehchaan hai).
   Asli suraksha Firestore Rules + App Check + Authorized domains se aati hai.
   ===================================================================== */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { initializeAppCheck, ReCaptchaV3Provider } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app-check.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getFunctions } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";

/* 1) Firebase Console > Project settings > Your apps > Web app (</>) se copy karo */
/* =====================================================================
   firebase-config.js
   Yahin apni Firebase details bharni hain. Baaki files isse import karti hain.
   NOTE: Firebase web "apiKey" secret nahi hota (yeh sirf project ki pehchaan hai).
   Asli suraksha Firestore Rules + App Check + Authorized domains se aati hai.
   ===================================================================== */

/* 1) Firebase Console > Project settings > Your apps > Web app (</>) se copy karo */
export const firebaseConfig = {
  apiKey: "AIzaSyAoxS7ar0yrrUtwT1lo-f0J8Sef2oJmkqY", 
  authDomain :"islamic-ai-29361.firebaseapp.com", 
  projectId :"islamic-ai-29361",  
  messagingSenderId :"191735441381",   
  appId :"1:191735441381:web:598e86e9a38fa8d72d710c" }

/* 2) Owner ki UID. Pehli baar login karke app ke Profile page se UID copy karo,
      phir yahan paste karo, AUR firestore.rules mein bhi wahi UID daalo. */
export const OWNER_UID = "QLQePBFgefeqZhJpiT2cK6q446k1";

/* 3) App Check (reCAPTCHA v3 site key). Khaali chhodo to App Check band rahega. */
export const APP_CHECK_SITE_KEY = "";

/* 4) Cloud Function ka region (functions/index.js mein bhi wahi hona chahiye) */
export const FUNCTIONS_REGION = "asia-south1";

/* 5) Privacy / kharcha controls */
export const LOG_QUERY_TEXT = true;       // false = user ka search/sawal text log nahi hoga
export const HEARTBEAT_MS = 120000;       // "last active" update har 2 minute (sirf jab app khula ho)
export const ONLINE_WINDOW_MS = 300000;   // 5 minute ke andar active = Online

export const configReady =
  !!firebaseConfig.apiKey &&
  !/PASTE_|YOUR_PROJECT_ID/.test(firebaseConfig.apiKey + " " + firebaseConfig.projectId + " " + firebaseConfig.appId);

export const app = initializeApp(firebaseConfig);

if (configReady && APP_CHECK_SITE_KEY) {
  // Local testing (localhost) par debug token chalta hai; console mein jo token print ho use
  // Firebase Console > App Check > Apps > Manage debug tokens mein register karo.
  if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
    self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  }
  initializeAppCheck(app, {
    provider: new ReCaptchaV3Provider(APP_CHECK_SITE_KEY),
    isTokenAutoRefreshEnabled: true
  });
}

export const auth = getAuth(app);
export const db = getFirestore(app);
export const functions = getFunctions(app, FUNCTIONS_REGION);
