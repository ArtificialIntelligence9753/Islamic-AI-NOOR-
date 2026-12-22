// logger.js — activityLogs/{logId} (append-only audit log) + user ki apni history
import { auth, db } from "./firebase-config.js";
import {
  collection,
  addDoc,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const EVENT_TYPES = ["login", "logout", "section_view", "query", "bookmark", "access_denied", "admin_export"];
const VALID = new Set(EVENT_TYPES);

// Client-side spam guard: max 30 events / minute (server-side guard ke liye App Check lagao)
const stamps = [];
function underRateLimit() {
  const now = Date.now();
  while (stamps.length && now - stamps[0] > 60000) stamps.shift();
  if (stamps.length >= 30) return false;
  stamps.push(now);
  return true;
}

// Control chars, < >, email aur lambe numbers (phone/card jaise) hata/mask karke length limit lagata hai
export function sanitize(value, max = 300) {
  if (typeof value !== "string") return "";
  let t = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[<>]/g, "");
  t = t
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\d{9,}/g, "[num]")
    .replace(/\s+/g, " ")
    .trim();
  return t.slice(0, max);
}

function deviceInfo() {
  const nav = navigator;
  const uad = nav.userAgentData;
  const ua = String(nav.userAgent || "");
  return {
    platform: String((uad && uad.platform) || nav.platform || "").slice(0, 40),
    mobile: uad && typeof uad.mobile === "boolean" ? uad.mobile : /Mobi|Android|iPhone|iPad/i.test(ua),
    lang: String(nav.language || "").slice(0, 20),
    screen: String(screen.width) + "x" + String(screen.height),
    ua: ua.slice(0, 200)
  };
}

// Kabhi throw nahi karta — logging fail ho to app nahi rukta
export async function logEvent(eventType, extra = {}) {
  try {
    const user = auth && auth.currentUser;
    if (!user || !VALID.has(eventType)) return false;
    if (!underRateLimit()) return false;
    const data = {
      uid: user.uid,
      email: String(user.email || "").toLowerCase(),
      name: sanitize(String(user.displayName || ""), 100),
      eventType,
      section: sanitize(String(extra.section || ""), 60),
      topic: sanitize(String(extra.topic || ""), 120),
      queryText: sanitize(String(extra.queryText || ""), 300),
      deviceInfo: deviceInfo(),
      createdAt: serverTimestamp()
    };
    await addDoc(collection(db, "activityLogs"), data);
    return true;
  } catch (e) {
    console.warn("log failed:", (e && e.code) || e);
    return false;
  }
}

// User apni khud ki recent history (rules: sirf resource.data.uid == auth.uid)
// Composite index chahiye: uid ASC + createdAt DESC (firestore.indexes.json)
export async function getMyHistory(n = 50) {
  const user = auth && auth.currentUser;
  if (!user) return [];
  const count = Math.min(Math.max(Number(n) || 50, 1), 200);
  const qy = query(
    collection(db, "activityLogs"),
    where("uid", "==", user.uid),
    orderBy("createdAt", "desc"),
    limit(count)
  );
  const snap = await getDocs(qy);
  return snap.docs.map((d) => {
    const x = d.data();
    return { id: d.id, ...x, createdAt: x.createdAt && x.createdAt.toDate ? x.createdAt.toDate() : null };
  });
}
