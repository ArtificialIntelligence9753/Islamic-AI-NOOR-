/* admin-nx.js - Owner-only panel: scores and profiles of all users (read-only). */
import { db } from "./firebase-config.js";
import { isOwner } from "./auth.js";
import { collection, query, orderBy, limit, getDocs, getDoc, doc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function p2(n) { return (n < 10 ? "0" : "") + n; }
function ymd() { const d = new Date(); return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()); }
function csvCell(v) {
  let s = String(v == null ? "" : v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

export function mountNx(root, user) {
  if (!isOwner(user)) { root.innerHTML = ""; return; }
  root.innerHTML =
    '<div class="card"><div class="bar" style="justify-content:space-between"><b>🏆 Scores &amp; Profiles</b>' +
    '<span><button class="btn alt" id="nxr">↻</button> <button class="btn alt" id="nxc">⬇ CSV</button></span></div>' +
    '<div id="nxst" class="muted">Loading...</div>' +
    '<div class="scrollx"><table class="tbl"><thead><tr><th>#</th><th>User</th><th>Total</th><th>Streak</th><th>Today</th></tr></thead><tbody id="nxb"></tbody></table></div></div>';
  const $ = function (s) { return root.querySelector(s); };
  let rows = [];

  function draw() {
    $("#nxb").innerHTML = rows.map(function (r, i) {
      const av = r.photo ? '<img class="avatar" style="width:34px;height:34px;border-width:2px;vertical-align:middle;margin-right:6px" alt="" src="' + esc(r.photo) + '">' : "";
      return "<tr><td>" + (i + 1) + "</td><td>" + av + "<b>" + esc(r.nick || r.name || "—") + "</b>" + (r.real ? " (" + esc(r.real) + ")" : "") +
        '<br><span class="muted">' + esc(r.email) + "</span></td><td><b>" + r.total + "</b></td><td>🔥 " + r.streak + '<br><span class="muted">best ' + r.best +
        "</span></td><td>" + r.points + " pts<br><span class=\"muted\">prayers " + r.namaz + "/5 · tasbeeh " + r.tasbeeh + " · quran " + r.quran + " · dua " + r.dua + "</span></td></tr>";
    }).join("");
    $("#nxst").textContent = rows.length + " users with a score";
  }
  async function load() {
    $("#nxst").textContent = "Loading...";
    try {
      const res = await Promise.all([
        getDocs(query(collection(db, "scores"), orderBy("total", "desc"), limit(100))),
        getDocs(query(collection(db, "profiles"), limit(300))),
        getDocs(query(collection(db, "users"), limit(300)))
      ]);
      const prof = {}, usr = {};
      res[1].forEach(function (d) { prof[d.id] = d.data(); });
      res[2].forEach(function (d) { usr[d.id] = d.data(); });
      const t = ymd();
      rows = await Promise.all(res[0].docs.map(async function (d) {
        const s = d.data(), p = prof[d.id] || {}, u = usr[d.id] || {};
        let day = {};
        if (s.lastDay === t) {
          try { const ds = await getDoc(doc(db, "scores", d.id, "days", t)); if (ds.exists()) day = ds.data(); } catch (e) {}
        }
        return {
          uid: d.id, nick: p.nickname || "", real: p.realName || "", photo: typeof p.photoData === "string" && p.photoData.indexOf("data:image/") === 0 ? p.photoData : "",
          name: u.name || "", email: u.email || "", total: s.total || 0, streak: s.streak || 0, best: s.bestStreak || 0,
          points: day.points || 0, namaz: day.namaz || 0, tasbeeh: day.tasbeeh || 0, quran: day.quran || 0, dua: day.dua || 0
        };
      }));
      draw();
    } catch (e) {
      $("#nxst").textContent = "Could not load: " + ((e && e.code) || (e && e.message) || "error") + " (are the latest Firestore rules published?)";
    }
  }
  $("#nxr").onclick = load;
  $("#nxc").onclick = function () {
    if (!isOwner(user)) return;
    const cols = ["uid", "nick", "real", "name", "email", "total", "streak", "best", "points", "namaz", "tasbeeh", "quran", "dua"];
    const txt = "\uFEFF" + [cols.map(csvCell).join(",")].concat(rows.map(function (r) { return cols.map(function (c) { return csvCell(r[c]); }).join(","); })).join("\r\n");
    const url = URL.createObjectURL(new Blob([txt], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "scores-" + ymd() + ".csv";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
  };
  load();
}
