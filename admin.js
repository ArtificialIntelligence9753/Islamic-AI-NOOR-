/* =====================================================================
   admin.js - Owner-only dashboard: Users (live + search), Activity (filters, stats, export), Access (allowlist tools)
   Three layers of protection:
     1) app.js mounts this module only for the owner
     2) mountAdmin() checks isOwner() itself, and assertOwner() runs before every action
     3) Firestore rules enforce the real restriction on the server (a client check can be bypassed, rules cannot)
   ===================================================================== */
import { db, ONLINE_WINDOW_MS } from "./firebase-config.js";
import { isOwner } from "./auth.js";
import { EVENT_TYPES } from "./logger.js";
import {
  collection, query, where, orderBy, limit, onSnapshot, getDocs, doc, setDoc, deleteDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function tsDate(t) { return t && typeof t.toDate === "function" ? t.toDate() : null; }
function fmtTs(t) {
  const d = tsDate(t);
  return d ? d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—";
}
function ago(t) {
  const d = tsDate(t);
  if (!d) return "—";
  const s = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
  if (s < 60) return s + " sec ago";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 86400) return Math.round(s / 3600) + " hours ago";
  return Math.round(s / 86400) + " days ago";
}

/* CSV injection protection: prefix cells starting with = + - @ with a quote */
function csvCell(v) {
  let s = String(v == null ? "" : v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function toCSV(rows, cols) {
  const head = cols.map(csvCell).join(",");
  const body = rows.map(function (r) { return cols.map(function (c) { return csvCell(r[c]); }).join(","); });
  return "\uFEFF" + [head].concat(body).join("\r\n"); // BOM so Excel shows Arabic/Urdu correctly
}
function download(name, text, mime) {
  const blob = new Blob([text], { type: mime + ";charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
}
function stamp() { return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19); }

const LOG_COLS = ["time", "uid", "email", "name", "eventType", "section", "topic", "queryText", "deviceInfo"];
function logRow(x) {
  const d = tsDate(x.ts);
  return {
    time: d ? d.toISOString() : "", uid: x.uid, email: x.email, name: x.name, eventType: x.eventType,
    section: x.section || "", topic: x.topic || "", queryText: x.queryText || "", deviceInfo: x.deviceInfo || ""
  };
}
const RANGES = [["24h", "Last 24h", 86400000], ["7d", "7 days", 7 * 86400000], ["30d", "30 days", 30 * 86400000], ["all", "All", 0]];

/* container: element to build the dashboard in. Returns a cleanup function. */
export function mountAdmin(container, user) {
  if (!isOwner(user)) {
    container.innerHTML = '<div class="card">⛔ Access blocked. This section is for the owner only.</div>';
    return function () {};
  }
  function assertOwner() {
    if (!isOwner(user)) throw new Error("ACCESS_BLOCKED: owner only");
  }

  const unsubs = [];
  let timer = null;
  let usersCache = [];
  let usersLoaded = false;
  let logsCache = [];
  let logsShown = [];
  let allowCache = [];
  let inviteOnly = false;
  const F = { uid: "", type: "", range: "7d", lim: 300 };

  function clearSubs() {
    unsubs.splice(0).forEach(function (u) { try { u(); } catch (e) {} });
    if (timer) { clearInterval(timer); timer = null; }
    adm.onclick = null;
  }
  function q(sel) { return container.querySelector(sel); }
  function loadUsersOnce() {
    if (usersLoaded) return Promise.resolve();
    return getDocs(query(collection(db, "users"), orderBy("lastActiveAt", "desc"), limit(300))).then(function (snap) {
      usersCache = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
      usersLoaded = true;
    });
  }

  container.innerHTML =
    '<div class="card center"><b>🛡 Admin Dashboard</b></div>' +
    '<div class="bar" style="justify-content:center">' +
    '<button class="chip on" data-at="users">Users</button>' +
    '<button class="chip" data-at="logs">Activity</button>' +
    '<button class="chip" data-at="access">Access</button></div>' +
    '<div id="adm"></div>';
  const adm = q("#adm");

  /* ---------- USERS ---------- */
  function drawUsers() {
    const tb = q("#ub");
    if (!tb) return;
    const now = Date.now();
    const t = (q("#us").value || "").trim().toLowerCase();
    let online = 0, shown = 0;
    tb.innerHTML = usersCache.map(function (u) {
      const d = tsDate(u.lastActiveAt);
      const on = !!d && now - d.getTime() < ONLINE_WINDOW_MS;
      if (on) online++;
      if (t && [u.name, u.email, u.id].join(" ").toLowerCase().indexOf(t) === -1) return "";
      shown++;
      return '<tr><td><span class="dot' + (on ? " on" : "") + '"></span><b>' + esc(u.name || "—") + '</b><br><span class="muted">' +
        esc(u.email) + '</span><br><span class="muted">' + esc(u.id) + "</span></td><td>" + esc(ago(u.lastActiveAt)) +
        '<br><span class="muted">' + esc(fmtTs(u.lastActiveAt)) + '</span></td><td class="muted">' + esc(fmtTs(u.firstLoginAt)) + "</td></tr>";
    }).join("");
    q("#uc").textContent = shown + " / " + usersCache.length + " users · " + online + " online";
  }
  function showUsers() {
    assertOwner();
    clearSubs();
    adm.innerHTML =
      '<div class="card"><div id="uc" class="muted">Loading...</div>' +
      '<input id="us" class="inp" placeholder="Search name, email or UID...">' +
      '<div class="bar"><button class="btn alt" id="uxc">⬇ CSV</button><button class="btn alt" id="uxj">⬇ JSON</button></div>' +
      '<div class="scrollx"><table class="tbl"><thead><tr><th>User</th><th>Last active</th><th>First login</th></tr></thead><tbody id="ub"></tbody></table></div></div>';
    const qy = query(collection(db, "users"), orderBy("lastActiveAt", "desc"), limit(200));
    unsubs.push(onSnapshot(qy, function (snap) {
      usersCache = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
      usersLoaded = true;
      drawUsers();
    }, function (err) { q("#uc").textContent = "Error: " + (err.code || err.message); }));
    timer = setInterval(drawUsers, 30000);
    q("#us").oninput = drawUsers;
    function rows() {
      return usersCache.map(function (u) {
        const f = tsDate(u.firstLoginAt), l = tsDate(u.lastLoginAt), a = tsDate(u.lastActiveAt);
        return { uid: u.id, name: u.name || "", email: u.email || "", firstLoginAt: f ? f.toISOString() : "", lastLoginAt: l ? l.toISOString() : "", lastActiveAt: a ? a.toISOString() : "" };
      });
    }
    q("#uxc").onclick = function () { assertOwner(); download("users-" + stamp() + ".csv", toCSV(rows(), ["uid", "name", "email", "firstLoginAt", "lastLoginAt", "lastActiveAt"]), "text/csv"); };
    q("#uxj").onclick = function () { assertOwner(); download("users-" + stamp() + ".json", JSON.stringify(rows(), null, 2), "application/json"); };
  }

  /* ---------- ACTIVITY ---------- */
  function drawChips() {
    q("#fr").innerHTML = RANGES.map(function (r) {
      return '<button class="chip' + (F.range === r[0] ? " on" : "") + '" data-rg="' + r[0] + '">' + r[1] + "</button>";
    }).join("");
    q("#ft").innerHTML = [""].concat(EVENT_TYPES).map(function (t) {
      return '<button class="chip' + (F.type === t ? " on" : "") + '" data-tp="' + esc(t) + '">' + (t || "All events") + "</button>";
    }).join("");
  }
  function drawLogs() {
    const tb = q("#lb");
    if (!tb) return;
    const t = (q("#fs").value || "").trim().toLowerCase();
    const r = RANGES.filter(function (x) { return x[0] === F.range; })[0];
    const cutoff = r && r[2] ? Date.now() - r[2] : 0;
    logsShown = logsCache.filter(function (x) {
      if (F.type && x.eventType !== F.type) return false;
      if (cutoff) { const d = tsDate(x.ts); if (!d || d.getTime() < cutoff) return false; }
      if (!t) return true;
      return [x.email, x.name, x.eventType, x.section, x.topic, x.queryText].join(" ").toLowerCase().indexOf(t) !== -1;
    });
    tb.innerHTML = logsShown.map(function (x) {
      return "<tr><td>" + esc(fmtTs(x.ts)) + '</td><td data-u="' + esc(x.uid) + '" style="cursor:pointer"><b>' + esc(x.name || "—") + '</b><br><span class="muted">' + esc(x.email) +
        '</span></td><td><span class="tag">' + esc(x.eventType) + "</span></td><td>" + esc(x.section || "") +
        (x.topic ? '<br><span class="muted">' + esc(x.topic) + "</span>" : "") +
        (x.queryText ? "<br>🔎 " + esc(x.queryText) : "") + "</td></tr>";
    }).join("");
    /* stats */
    const people = {}, secs = {};
    const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
    let today = 0;
    logsShown.forEach(function (x) {
      people[x.uid] = 1;
      const d = tsDate(x.ts);
      if (d && d.getTime() >= dayStart.getTime()) today++;
      const k = x.section || x.eventType;
      if (k) secs[k] = (secs[k] || 0) + 1;
    });
    q("#ls").innerHTML =
      '<span class="tag">' + logsShown.length + " events</span><span class=\"tag\">" + Object.keys(people).length + " users</span><span class=\"tag\">" + today + " today</span>";
    const top = Object.keys(secs).sort(function (a, b) { return secs[b] - secs[a]; }).slice(0, 6);
    const mx = top.length ? secs[top[0]] : 1;
    q("#ltop").innerHTML = top.length ? "<b>Top sections</b>" + top.map(function (k) {
      return '<div class="hrow" style="display:block"><div style="display:flex;justify-content:space-between"><span>' + esc(k) + "</span><b>" + secs[k] +
        '</b></div><div style="height:5px;border-radius:3px;background:var(--gold);width:' + Math.max(4, Math.round(secs[k] / mx * 100)) + '%"></div></div>';
    }).join("") : "";
    q("#lc").textContent = logsShown.length + " shown / " + logsCache.length + " loaded (live)";
  }
  function startLogs() {
    assertOwner();
    q("#lc").textContent = "Loading...";
    unsubs.splice(0).forEach(function (u) { try { u(); } catch (e) {} });
    F.lim = Number(q("#fl").value) || 300;
    const c = [];
    if (F.uid) c.push(where("uid", "==", F.uid));
    const qy = query.apply(null, [collection(db, "activityLogs")].concat(c, [orderBy("ts", "desc"), limit(F.lim)]));
    unsubs.push(onSnapshot(qy, function (snap) {
      logsCache = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
      drawLogs();
    }, function (err) {
      q("#lc").textContent = "Error: " + (err.code || err.message) +
        (String(err.code || "").indexOf("failed-precondition") !== -1 ? " - the Firestore index is missing (activityLogs: uid ascending, ts descending)" : "");
    }));
  }
  function fillUsers() {
    const sel = q("#fu");
    if (!sel) return;
    sel.innerHTML = '<option value="">All users</option>' + usersCache.slice().sort(function (a, b) {
      return String(a.name || a.email).localeCompare(String(b.name || b.email));
    }).map(function (u) {
      return '<option value="' + esc(u.id) + '"' + (u.id === F.uid ? " selected" : "") + ">" + esc((u.name || "—") + " · " + (u.email || u.id)) + "</option>";
    }).join("");
  }
  function showLogs() {
    assertOwner();
    clearSubs();
    adm.innerHTML =
      '<div class="card"><b>Activity</b><div id="ls" class="bar" style="flex-wrap:wrap"></div>' +
      '<select id="fu" class="inp"><option value="">All users</option></select>' +
      '<div id="fr" class="bar" style="flex-wrap:wrap"></div><div id="ft" class="bar" style="flex-wrap:wrap"></div>' +
      '<input id="fs" class="inp" placeholder="Search name, email, topic, query text...">' +
      '<div class="bar"><select id="fl" class="inp sm"><option value="100">100</option><option value="300" selected>300</option><option value="1000">1000</option></select>' +
      '<button class="btn" id="fgo">↻ Reload</button><button class="btn alt" id="lxc">⬇ CSV</button><button class="btn alt" id="lxj">⬇ JSON</button></div>' +
      '<div id="lc" class="muted"></div><div id="ltop" style="margin-top:8px"></div>' +
      '<div class="scrollx"><table class="tbl"><thead><tr><th>Time</th><th>User</th><th>Event</th><th>Detail</th></tr></thead><tbody id="lb"></tbody></table></div>' +
      '<div class="muted" style="margin-top:6px">Tap a user in the table to see only their activity.</div></div>';
    drawChips();
    fillUsers();
    loadUsersOnce().then(fillUsers).catch(function () {});
    adm.onclick = function (e) {
      const rg = e.target.closest("[data-rg]");
      if (rg) { F.range = rg.getAttribute("data-rg"); drawChips(); drawLogs(); return; }
      const tp = e.target.closest("[data-tp]");
      if (tp) { F.type = tp.getAttribute("data-tp"); drawChips(); drawLogs(); return; }
      const u = e.target.closest("[data-u]");
      if (u && u.getAttribute("data-u")) { F.uid = u.getAttribute("data-u"); fillUsers(); startLogs(); }
    };
    q("#fu").onchange = function () { F.uid = this.value; startLogs(); };
    q("#fl").onchange = startLogs;
    q("#fgo").onclick = startLogs;
    q("#fs").oninput = drawLogs;
    q("#lxc").onclick = function () { assertOwner(); download("activity-" + stamp() + ".csv", toCSV(logsShown.map(logRow), LOG_COLS), "text/csv"); };
    q("#lxj").onclick = function () { assertOwner(); download("activity-" + stamp() + ".json", JSON.stringify(logsShown.map(logRow), null, 2), "application/json"); };
    startLogs();
  }

  /* ---------- ACCESS ---------- */
  function validKey(k) { return /^[^\s\/]{3,200}$/.test(k) && !/^__/.test(k); }
  async function addKey(key, note) {
    assertOwner();
    await setDoc(doc(db, "allowlist", key), { key: key, note: String(note || "").trim().slice(0, 100), addedBy: user.uid, addedAt: serverTimestamp() });
  }
  function userFor(key) {
    return usersCache.filter(function (u) { return u.id === key || String(u.email || "").toLowerCase() === key; })[0] || null;
  }
  function drawAllow() {
    const box = q("#al");
    if (!box) return;
    const t = (q("#asr").value || "").trim().toLowerCase();
    const rows = allowCache.filter(function (x) { return !t || (x.id + " " + (x.note || "")).toLowerCase().indexOf(t) !== -1; });
    q("#ac").textContent = "Allowlist (" + allowCache.length + ")";
    box.innerHTML = rows.length ? rows.map(function (x) {
      const u = userFor(x.id);
      return '<div class="hrow"><span>' + esc(x.id) + (x.note ? ' <span class="muted">(' + esc(x.note) + ")</span>" : "") +
        '<br><span class="muted">' + (u ? "✓ " + esc(u.name || "user") + " · active " + esc(ago(u.lastActiveAt)) : "not signed up yet") +
        (x.addedAt ? " · added " + esc(fmtTs(x.addedAt)) : "") + '</span></span><button class="btn alt" data-rm="' + esc(x.id) + '">✕</button></div>';
    }).join("") : '<div class="muted">' + (allowCache.length ? "No match." : "The allowlist is empty.") + "</div>";
    drawNew();
  }
  function drawNew() {
    const box = q("#anew");
    if (!box) return;
    const keys = {};
    allowCache.forEach(function (x) { keys[x.id] = 1; });
    const list = usersCache.filter(function (u) {
      const em = String(u.email || "").toLowerCase();
      return !isOwner({ uid: u.id }) && !keys[u.id] && !(em && keys[em]);
    });
    box.innerHTML = list.length ? list.map(function (u) {
      const key = String(u.email || "").toLowerCase() || u.id;
      return '<div class="hrow"><span>' + esc(u.name || "—") + '<br><span class="muted">' + esc(u.email || u.id) +
        '</span></span><button class="btn" data-allow="' + esc(key) + '" data-nm="' + esc(u.name || "") + '">Allow</button></div>';
    }).join("") : "Everyone who has signed in is on the allowlist.";
  }
  function showAccess() {
    assertOwner();
    clearSubs();
    adm.innerHTML =
      '<div class="card"><b>Invite-only mode</b>' +
      '<div class="muted" style="margin:4px 0 8px;line-height:1.6">When ON, only people on the allowlist (and the owner) can use the app. Add people to the allowlist first, then turn it ON.</div>' +
      '<div id="inv" class="muted">Loading...</div><div class="bar"><button class="btn" id="invb">—</button></div></div>' +
      '<div class="card"><b>Add to allowlist</b>' +
      '<div class="bar"><input id="ak" class="inp sm" placeholder="email or UID"><button class="btn" id="aadd">Add</button></div>' +
      '<input id="an" class="inp" placeholder="note (optional)">' +
      '<details style="margin-top:8px"><summary class="muted">Add many at once</summary>' +
      '<textarea id="abulk" class="inp" rows="4" placeholder="One email or UID per line (or separated by commas)"></textarea>' +
      '<button class="btn alt" id="abulkb">Add all</button></details></div>' +
      '<div class="card"><b>Signed-in users not on the allowlist</b><div id="anew" class="muted" style="margin-top:6px">Loading...</div></div>' +
      '<div class="card"><div class="bar" style="justify-content:space-between"><b id="ac">Allowlist</b><button class="btn alt" id="axc">⬇ CSV</button></div>' +
      '<input id="asr" class="inp" placeholder="Search the allowlist..."><div id="al"></div></div>';
    loadUsersOnce().then(drawAllow).catch(function () {});
    unsubs.push(onSnapshot(doc(db, "config", "access"), function (s) {
      inviteOnly = s.exists() && s.data().inviteOnly === true;
      q("#inv").textContent = "Right now: " + (inviteOnly ? "ON (allowlist only)" : "OFF (any Google user)");
      q("#invb").textContent = inviteOnly ? "Turn OFF" : "Turn ON";
    }, function (err) { q("#inv").textContent = "Error: " + (err.code || err.message); }));
    q("#invb").onclick = async function () {
      assertOwner();
      if (!window.confirm(inviteOnly ? "Turn off invite-only mode?" : "Turn ON invite-only mode? Everyone outside the allowlist will be blocked.")) return;
      try { await setDoc(doc(db, "config", "access"), { inviteOnly: !inviteOnly, updatedAt: serverTimestamp() }); }
      catch (e) { alert("Could not save: " + (e.code || e.message)); }
    };
    unsubs.push(onSnapshot(collection(db, "allowlist"), function (snap) {
      allowCache = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); });
      drawAllow();
    }, function (err) { q("#al").textContent = "Error: " + (err.code || err.message); }));
    q("#asr").oninput = drawAllow;
    q("#aadd").onclick = async function () {
      const key = (q("#ak").value || "").trim().toLowerCase();
      if (!validKey(key)) { alert("Enter a valid email or UID (no spaces or /)."); return; }
      try { await addKey(key, q("#an").value); q("#ak").value = ""; q("#an").value = ""; }
      catch (e) { alert("Could not add: " + (e.code || e.message)); }
    };
    q("#abulkb").onclick = async function () {
      const keys = String(q("#abulk").value || "").split(/[\s,;]+/).map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean).slice(0, 100);
      if (!keys.length) { alert("Paste at least one email or UID."); return; }
      let ok = 0, bad = [];
      for (let i = 0; i < keys.length; i++) {
        if (!validKey(keys[i])) { bad.push(keys[i]); continue; }
        try { await addKey(keys[i], q("#an").value); ok++; } catch (e) { bad.push(keys[i]); }
      }
      q("#abulk").value = bad.join("\n");
      alert("Added " + ok + (bad.length ? ". Could not add " + bad.length + " (left in the box)." : "."));
    };
    q("#axc").onclick = function () {
      assertOwner();
      download("allowlist-" + stamp() + ".csv", toCSV(allowCache.map(function (x) {
        const d = tsDate(x.addedAt);
        return { key: x.id, note: x.note || "", addedAt: d ? d.toISOString() : "" };
      }), ["key", "note", "addedAt"]), "text/csv");
    };
    adm.onclick = async function (e) {
      const rm = e.target.closest("[data-rm]");
      if (rm) {
        assertOwner();
        if (!window.confirm("Remove from the allowlist?")) return;
        try { await deleteDoc(doc(db, "allowlist", rm.getAttribute("data-rm"))); }
        catch (err) { alert("Could not remove: " + (err.code || err.message)); }
        return;
      }
      const al = e.target.closest("[data-allow]");
      if (al) {
        try { await addKey(al.getAttribute("data-allow"), al.getAttribute("data-nm")); }
        catch (err) { alert("Could not add: " + (err.code || err.message)); }
      }
    };
  }

  container.addEventListener("click", function (e) {
    const t = e.target.closest("[data-at]");
    if (!t) return;
    container.querySelectorAll("[data-at]").forEach(function (b) { b.classList.toggle("on", b === t); });
    const w = t.getAttribute("data-at");
    if (w === "users") showUsers(); else if (w === "logs") showLogs(); else showAccess();
  });
  showUsers();
  return function () { clearSubs(); };
}
