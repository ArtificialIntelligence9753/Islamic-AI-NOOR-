/* =====================================================================
   logger.js — Activity / audit log (append-only) + "last active" heartbeat
   Rules ke mutabiq sirf CREATE hota hai; update/delete kisi ke liye allowed nahi.
   ===================================================================== */
import { db, auth, LOG_QUERY_TEXT, HEARTBEAT_MS } from "./firebase-config.js";
import {
  collection, addDoc, query, where, orderBy, limit, getDocs, doc, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

export const EVENT_TYPES = ["login", "logout", "section_view", "query", "bookmark"];

/* control characters hatao, spaces ek karo, length limit lagao */
function clean(s, max) {
  return String(s == null ? "" : s).replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
/* privacy: email / phone jaisi cheezein query text se hata do */
function redact(s) {
  return String(s == null ? "" : s)
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    .replace(/\+?\d[\d\s-]{8,}\d/g, "[num]");
}
export function deviceInfo() {
  const n = navigator, s = window.screen || {};
  const platform = (n.userAgentData && n.userAgentData.platform) || n.platform || "";
  return clean([platform, (s.width || 0) + "x" + (s.height || 0), n.language || "", (n.userAgent || "").slice(0, 80)].join(" | "), 200);
}

let lastKey = "", lastAt = 0, bucket = [];

/* meta: { section, topic, queryText } — sab optional */
export async function logEvent(type, meta) {
  meta = meta || {};
  const u = auth.currentUser;
  if (!u || EVENT_TYPES.indexOf(type) === -1) return false;
  const now = Date.now();
  const key = type + "|" + (meta.section || "") + "|" + (meta.topic || "");
  if (type === "section_view" && key === lastKey && now - lastAt < 3000) return false; // double-tap spam roko
  bucket = bucket.filter(function (t) { return now - t < 60000; });
  if (bucket.length >= 30) return false; // client-side limit: 30 events / minute
  bucket.push(now);
  lastKey = key; lastAt = now;

  const data = {
    uid: u.uid,
    email: (u.email || "").toLowerCase(),
    name: clean(u.displayName, 100),
    eventType: type,
    section: clean(meta.section, 60),
    topic: clean(meta.topic, 100),
    deviceInfo: deviceInfo(),
    ts: serverTimestamp()
  };
  if (type === "query" && LOG_QUERY_TEXT && meta.queryText) data.queryText = clean(redact(meta.queryText), 200);
  try {
    await addDoc(collection(db, "activityLogs"), data);
    return true;
  } catch (e) {
    console.warn("activity log nahi ho paya:", e && (e.code || e.message));
    return false;
  }
}

/* ---- heartbeat: users/{uid}.lastActiveAt ---- */
let hb = null;
function beat() {
  const u = auth.currentUser;
  if (!u || document.visibilityState !== "visible") return;
  updateDoc(doc(db, "users", u.uid), { lastActiveAt: serverTimestamp() }).catch(function () {});
}
function onVis() { if (document.visibilityState === "visible") beat(); }
export function startHeartbeat() {
  stopHeartbeat();
  hb = setInterval(beat, HEARTBEAT_MS);
  document.addEventListener("visibilitychange", onVis);
}
export function stopHeartbeat() {
  if (hb) { clearInterval(hb); hb = null; }
  document.removeEventListener("visibilitychange", onVis);
}

/* ---- user apni hi history dekhe (rules: uid == auth.uid) ---- */
export async function loadMyHistory(n) {
  const u = auth.currentUser;
  if (!u) return [];
  const q = query(
    collection(db, "activityLogs"),
    where("uid", "==", u.uid),
    orderBy("ts", "desc"),
    limit(Math.min(Number(n) || 50, 200))
  );
  const snap = await getDocs(q);
  return snap.docs.map(function (d) {
    const x = d.data();
    return {
      id: d.id,
      eventType: x.eventType,
      section: x.section || "",
      topic: x.topic || "",
      queryText: x.queryText || "",
      ts: x.ts && x.ts.toDate ? x.ts.toDate() : null
    };
  });
}
