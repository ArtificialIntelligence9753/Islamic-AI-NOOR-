
"use strict";
/* app.js - Noor (Islam AI) secure build. Yeh ES module hai (index.html mein type="module"). */
import { auth, functions, configReady, OWNER_UID } from "./firebase-config.js";
import { watchAuth, signInWithGoogle, signOutUser, upsertUser, checkAccess, isOwner, ownerConfigured, authErrorText } from "./auth.js";
import { logEvent, startHeartbeat, stopHeartbeat, loadMyHistory } from "./logger.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";
import { LANGS, DICT, LOCALE, AI_LANG, RTL } from "./i18n.js";
var view = document.getElementById("view");
var token = 0;
var cleanup = null;

/* ---------------- LANGUAGE ---------------- */
var LANG = "en";
try { LANG = localStorage.getItem("noor_lang") || "en"; } catch (e) {}
if (LANG !== "en" && !DICT[LANG]) LANG = "en";
function _t(s, v) {
  var d = DICT[LANG], r = (d && d[s] != null) ? d[s] : s;
  if (v) r = r.replace(/\{(\w+)\}/g, function (m, k) { return v[k] != null ? v[k] : m; });
  return r;
}
function setLang(v, stay) {
  try { localStorage.setItem("noor_lang", v); } catch (e) {}
  if (!stay) { try { sessionStorage.setItem("noor_goto", "profile"); } catch (e2) {} }
  location.reload();
}
document.documentElement.lang = (LOCALE[LANG] || "en").slice(0, 2);
if (RTL[LANG]) document.body.classList.add("rtl");
Array.prototype.forEach.call(document.querySelectorAll("[data-i]"), function (el) { el.textContent = _t(el.getAttribute("data-i")); });

function $(s, r) { return (r || document).querySelector(s); }
function pad(n) { return String(n).padStart(2, "0"); }
function esc(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function fmt(x) { return Number(x).toLocaleString("en-IN", { maximumFractionDigits: 2 }); }
function shuffle(a) {
  var b = a.slice();
  for (var i = b.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = b[i]; b[i] = b[j]; b[j] = t;
  }
  return b;
}
var curUser = null;
function skey(k) { return "noor:" + (curUser ? curUser.uid : "anon") + ":" + k; }
var store = {
  get: function (k, d) {
    try { var v = localStorage.getItem(skey(k)); return v === null ? d : JSON.parse(v); } catch (e) { return d; }
  },
  set: function (k, v) {
    try { localStorage.setItem(skey(k), JSON.stringify(v)); } catch (e) {}
  }
};
/* Logout par is user ka private data (chat, bookmarks, history cache, tasbeeh) is phone se hata do */
function clearUserData(uid) {
  try {
    var del = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf("noor:" + uid + ":") === 0 && k.indexOf(":nx_") === -1) del.push(k);
    }
    del.forEach(function (k) { localStorage.removeItem(k); });
  } catch (e) {}
}
function track(type, meta) { try { logEvent(type, meta); } catch (e) {} }
function toast(m) {
  var t = document.createElement("div");
  t.className = "toast";
  t.textContent = m;
  document.body.appendChild(t);
  setTimeout(function () { t.style.opacity = "0"; }, 1600);
  setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 2200);
}

/* Internet se data lao; na mile to pehle ka saved (cache) data use karo */
async function getJSON(url, cacheKey) {
  try {
    var r = await fetch(url);
    if (!r.ok) throw new Error("HTTP " + r.status);
    var j = await r.json();
    if (cacheKey) store.set(cacheKey, j);
    return j;
  } catch (e) {
    if (cacheKey) {
      var c = store.get(cacheKey, null);
      if (c) return c;
    }
    throw e;
  }
}
function today() {
  var d = new Date();
  return pad(d.getDate()) + "-" + pad(d.getMonth() + 1) + "-" + d.getFullYear();
}
/* Har naya page shuru karne se pehle: purani cheezein (audio, compass) band karo */
function begin() {
  if (cleanup) { try { cleanup(); } catch (e) {} cleanup = null; }
  view.onclick = null;
  view.oninput = null;
  view.onchange = null;
  return ++token;
}
function tilesHtml(list) {
  return '<div class="tiles">' + list.map(function (t) {
    return '<button class="tile" data-go="' + t[0] + '"><span>' + t[1] + "</span>" + t[2] + "</button>";
  }).join("") + "</div>";
}
function bindGo() {
  view.onclick = function (e) {
    var b = e.target.closest("[data-go]");
    if (b) go(b.getAttribute("data-go"));
  };
}

/* ---------------- HOME ---------------- */
async function renderHome() {
  var my = begin();
  var d = new Date();
  view.innerHTML =
    '<div class="card center"><div class="muted">' + _t("Assalamu Alaikum") + '</div>' +
    '<h2 id="hj">&nbsp;</h2><div id="hg" class="muted"></div>' +
    '<button class="chip" data-go="score" id="hs" style="margin-top:8px"></button></div>' +
    '<div class="card" id="daCard"><b>' + _t("Ayah of the Day") + '</b><div id="da" class="muted" style="margin-top:6px">' + _t("Loading...") + '</div></div>' +
    tilesHtml([["quran", "📖", _t("Quran")], ["namaz", "🕌", _t("Prayer")], ["tasbeeh", "📿", _t("Tasbeeh")],
      ["qibla", "🧭", _t("Qibla")], ["duas", "🤲", _t("Duas")], ["zakat", "🧮", _t("Zakat")], ["quiz", "❓", _t("Quiz")],
      ["hadith", "📜", _t("Hadith")], ["search", "🔎", _t("Find Verses")], ["chat", "🤖", _t("AI Chat")],
      ["score", "🏆", _t("My Score")], ["bookmarks", "⭐", _t("Bookmarks")]]) +
    '<div class="card"><b>' + _t("Coming soon") + '</b><div class="muted" style="margin-top:6px;line-height:1.7">' +
    _t("Khatam planner, Inheritance calculator, Tajweed checker, Arabic grammar...") + "</div></div>";
  try {
    var d0 = nxLoad();
    $("#hs").textContent = _t("🏆 Today {p} pts · 🔥 {s} day streak", { p: nxPoints(nxDay(d0, nxYmd())), s: nxStreak(d0) });
  } catch (e0) {}
  $("#hg").textContent = d.toLocaleDateString(LOCALE[LANG], { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  var daData = null;
  view.onclick = function (e) {
    var b = e.target.closest("[data-go]");
    if (b) { go(b.getAttribute("data-go")); return; }
    if (e.target.closest("#da-bk") && daData) { bmToggle(daData); return; }
    if (e.target.closest("#da-im") && daData) { shareAyahImage(daData.sn + " " + daData.s + ":" + daData.a, daData.ar, daData.tr); return; }
    if (e.target.closest("#da-op") && daData) { go("quran"); setTimeout(function () { openSurah(daData.s, daData.a); }, 30); }
  };
  try {
    var ds = today();
    var j = await getJSON("https://api.aladhan.com/v1/gToH/" + ds, "hijri_" + ds);
    if (my !== token) return;
    var h = j.data.hijri;
    $("#hj").textContent = h.day + " " + h.month.en + " " + h.year + " AH";
  } catch (e) {}
  try {
    var dayNum = Math.floor(Date.now() / 86400000);
    var globalAyah = (dayNum % 6236) + 1;
    var tr0 = store.get("tr", "ur.jalandhry");
    var dj = await getJSON("https://api.alquran.cloud/v1/ayah/" + globalAyah + "/editions/quran-uthmani," + tr0, "daily_" + dayNum + "_" + tr0);
    if (my !== token) return;
    var aEd = dj.data.filter(function (x) { return x.edition.identifier === "quran-uthmani"; })[0];
    var tEd = dj.data.filter(function (x) { return x.edition.identifier === tr0; })[0];
    if (aEd && tEd) {
      var atext = (aEd.numberInSurah === 1 && aEd.surah.number !== 1) ? stripBism(aEd.text) : aEd.text;
      daData = { s: aEd.surah.number, sn: aEd.surah.englishName, a: aEd.numberInSurah, ar: atext, tr: tEd.text };
      $("#da").innerHTML = '<div class="ar sm">' + esc(atext) + '</div><div class="tr">' + esc(tEd.text) + '</div>' +
        '<div class="muted" style="margin-top:4px">' + esc(aEd.surah.englishName) + " " + daData.s + ":" + daData.a + '</div>' +
        '<div class="btns" style="margin-top:6px"><button class="pbtn" id="da-bk">⭐</button><button class="pbtn" id="da-im">📷</button><button class="pbtn" id="da-op">📖 ' + _t("Open") + '</button></div>';
    }
  } catch (e2) {}
}

function renderMore() {
  begin();
  view.innerHTML = '<div class="card center"><h2>' + _t("More") + '</h2></div>' +
    tilesHtml([["qibla", "🧭", _t("Qibla Compass")], ["duas", "🤲", _t("Masnoon Duas")], ["zakat", "🧮", _t("Zakat Calculator")], ["quiz", "❓", _t("Islamic Quiz")],
      ["hadith", "📜", _t("Hadith")], ["search", "🔎", _t("Find Verses")], ["names99", "✨", _t("99 Names of Allah")],
      ["bookmarks", "⭐", _t("Bookmarks")], ["history", "🕘", _t("My History")], ["score", "🏆", _t("My Score")], ["profile", "👤", _t("Profile")]]
      .concat(isOwner(curUser) ? [["admin", "🛡", _t("Admin")]] : []));
  bindGo();
}

/* ---------------- QURAN ---------------- */
var JUZ = [[1, 1, "Alif Lam Meem"], [2, 142, "Sayaqool"], [2, 253, "Tilkal Rusul"], [3, 93, "Lan Tanaloo"], [4, 24, "Wal Muhsanat"],
  [4, 148, "La Yuhibbullah"], [5, 82, "Wa Iza Samiu"], [6, 111, "Wa Lau Annana"], [7, 88, "Qalal Malau"], [8, 41, "Wa A'lamu"],
  [9, 93, "Yatazeroon"], [11, 6, "Wa Ma Min Dabbah"], [12, 53, "Wa Ma Ubarri'u"], [15, 1, "Rubama"], [17, 1, "Subhanalladhi"],
  [18, 75, "Qal Alam"], [21, 1, "Iqtaraba"], [23, 1, "Qad Aflaha"], [25, 21, "Wa Qalalladhina"], [27, 56, "Amman Khalaq"],
  [29, 46, "Utlu Ma Uhiya"], [33, 31, "Wa Man Yaqnut"], [36, 28, "Wa Mali"], [39, 32, "Fa Man Azlam"], [41, 47, "Ilayhi Yuraddu"],
  [46, 1, "Ha Meem"], [51, 31, "Qala Fama Khatbukum"], [58, 1, "Qad Sami Allah"], [67, 1, "Tabarakalladhi"], [78, 1, "Amma"]];
/* [surah, optional ayah, optional label] */
var DAILY = [
  ["After every Fard prayer", [[2, 255, "Ayat al-Kursi"], [112], [113], [114]]],
  ["Morning and evening (3 times each)", [[112], [113], [114]]],
  ["Before sleeping", [[67], [32], [2, 285, "Last two verses of Al-Baqarah"], [112], [113], [114]]],
  ["Friday (Jumu'ah)", [[18], [62], [63]]],
  ["Commonly recited", [[1], [36], [55], [56]]]
];

async function renderQuran() {
  var my = begin();
  var last = store.get("lastSurah", null);
  var sec = store.get("qsec", "surahs");
  if (["surahs", "juz", "daily"].indexOf(sec) === -1) sec = "surahs";
  getJSON("https://api.alquran.cloud/v1/edition?format=audio&language=ar&type=versebyverse", "audioEds").catch(function () {});
  view.innerHTML =
    '<div class="bar" style="justify-content:center">' +
    [["surahs", "Surahs"], ["juz", "Juz (Paras)"], ["daily", "Daily Surahs"]].map(function (k) {
      return '<button class="chip' + (k[0] === sec ? " on" : "") + '" data-sec="' + k[0] + '">' + esc(_t(k[1])) + "</button>";
    }).join("") + "</div>" +
    (sec === "surahs" ? '<input id="q" class="inp" placeholder="' + esc(_t("Search surah (name or number)")) + '">' : "") +
    (last ? '<button class="btn" id="cont" style="width:100%;margin:6px 0">▶ ' + esc(_t("Continue:")) + " " + esc(last.name) + "</button>" : "") +
    '<div id="sl" class="muted">' + _t("Loading...") + "</div>";
  view.onclick = function (e) {
    var b = e.target.closest("[data-sec]");
    if (b) { store.set("qsec", b.getAttribute("data-sec")); renderQuran(); }
  };
  if (last) $("#cont").onclick = function () { openSurah(last.n, last.a); };

  var list;
  try {
    var j = await getJSON("https://api.alquran.cloud/v1/surah", "surahs");
    list = j.data;
  } catch (e) {
    if (my !== token) return;
    $("#sl").innerHTML = esc(_t("No internet or could not load.")) + ' <button class="btn" id="rt">' + _t("Retry") + "</button>";
    $("#rt").onclick = renderQuran;
    return;
  }
  if (my !== token) return;

  function row(num, n, a, title, sub, ar) {
    return '<div class="row" data-n="' + n + '" data-a="' + (a || "") + '"><div class="num">' + num + "</div>" +
      '<div class="grow"><b>' + esc(title) + '</b><div class="muted">' + esc(sub) + "</div></div>" +
      (ar ? '<div class="ar2">' + esc(ar) + "</div>" : "") + "</div>";
  }
  function draw(f) {
    var out = "";
    if (sec === "surahs") {
      var raw = String(f || "").trim();
      var t = raw.toLowerCase();
      out = list.filter(function (s) {
        return !t || String(s.number) === t ||
          s.englishName.toLowerCase().indexOf(t) !== -1 ||
          s.englishNameTranslation.toLowerCase().indexOf(t) !== -1 ||
          s.name.indexOf(raw) !== -1;
      }).map(function (s) {
        return row(s.number, s.number, 0, s.englishName,
          s.englishNameTranslation + " · " + s.numberOfAyahs + " " + _t("verses") + " · " + s.revelationType, s.name);
      }).join("");
    } else if (sec === "juz") {
      out = JUZ.map(function (z, i) {
        var s = list[z[0] - 1];
        return row(i + 1, z[0], z[1], _t("Juz") + " " + (i + 1) + " · " + z[2],
          _t("Starts at") + " " + s.englishName + " " + z[0] + ":" + z[1], "");
      }).join("");
    } else {
      out = DAILY.map(function (g) {
        return '<div class="muted" style="margin:14px 4px 4px"><b>' + esc(_t(g[0])) + "</b></div>" + g[1].map(function (it) {
          var s = list[it[0] - 1];
          return row(it[0], it[0], it[1] || 0, it[2] ? _t(it[2]) : s.englishName,
            it[1] ? s.englishName + " " + it[0] + ":" + it[1] : s.englishNameTranslation + " · " + s.numberOfAyahs + " " + _t("verses"), s.name);
        }).join("");
      }).join("");
    }
    $("#sl").className = "";
    $("#sl").innerHTML = out || '<div class="muted">' + _t("Nothing found") + "</div>";
  }
  draw("");
  if ($("#q")) $("#q").oninput = function () { draw(this.value); };
  $("#sl").onclick = function (e) {
    var r = e.target.closest(".row");
    if (r) openSurah(Number(r.getAttribute("data-n")), Number(r.getAttribute("data-a")) || undefined);
  };
}

function optsHtml(arr, cur) {
  return arr.map(function (o) {
    return '<option value="' + o[0] + '"' + (String(o[0]) === String(cur) ? " selected" : "") + ">" + o[1] + "</option>";
  }).join("");
}

async function openSurah(n, focus) {
  var my = begin();
  track("section_view", { section: "quran", topic: "Surah " + n });
  var tr = store.get("tr", "ur.jalandhry");
  var rec = store.get("rec", "ar.alafasy");
  var ao = Object.assign({ ar: 1, sr: 1, mode: "cont", intro: "full" }, store.get("aopt", {}));
  var hasBism = (n !== 1 && n !== 9); // Surah 1 mein Bismillah khud ayat 1 hai, Surah 9 mein hai hi nahi
  var trOpts = [["ur.jalandhry", "Urdu"], ["hi.hindi", "Hindi"], ["en.sahih", "English"], ["ta.tamil", "Tamil"]];
  var recOpts = [["ar.alafasy", "Mishary Alafasy"], ["ar.saoodshuraym", "Saud Ash-Shuraim"],
    ["ar.abdurrahmaansudais", "Abdur-Rahman As-Sudais"], ["ar.abdulbasitmurattal", "Abdul Basit (Murattal)"],
    ["ar.husary", "Mahmoud Khalil Al-Husary"], ["ar.mahermuaiqly", "Maher Al-Muaiqly"], ["ar.minshawi", "Al-Minshawi"],
    ["ar.hudhaify", "Ali Al-Hudhaify"], ["ar.shaatree", "Abu Bakr Ash-Shaatree"], ["ar.ahmedajamy", "Ahmed Al-Ajamy"]];
  var okEds = store.get("audioEds", null);
  if (okEds && Array.isArray(okEds.data)) {
    var okIds = okEds.data.map(function (x) { return x.identifier; });
    var okRec = recOpts.filter(function (r) { return okIds.indexOf(r[0]) !== -1; });
    if (okRec.length) recOpts = okRec;
  }
  if (!recOpts.some(function (r) { return r[0] === rec; })) rec = recOpts[0][0];
  var arOpts = [1, 2, 3, 5, 7, 10, 20].map(function (x) { return [x, _t("Each verse ×") + x]; });
  var srOpts = [1, 2, 3, 5, 10, 0].map(function (x) { return [x, _t("Surah") + " ×" + (x === 0 ? "∞" : x)]; });
  var mdOpts = [["cont", _t("Play continuously")], ["one", _t("Single verse only")]];
  var inOpts = [["full", _t("Start with A'udhu + Bismillah")], ["bism", _t("Start with Bismillah only")], ["none", _t("Start directly with the verse")]];

  view.innerHTML =
    '<div class="bar"><button class="btn" id="bk">' + _t("← Back") + '</button>' +
    '<select id="trs" class="inp sm">' + optsHtml(trOpts, tr) + "</select>" +
    '<button class="btn" id="fm">A-</button><button class="btn" id="fp">A+</button></div>' +
    '<div class="player"><div class="bar"><button class="btn" id="pp">' + _t("▶ Play") + '</button>' +
    '<button class="btn alt" id="ps">' + _t("⏹ Stop") + '</button>' +
    '<select id="rc" class="inp sm">' + optsHtml(recOpts, rec) + "</select></div>" +
    '<div class="bar"><select id="oar" class="inp sm">' + optsHtml(arOpts, ao.ar) + "</select>" +
    '<select id="osr" class="inp sm">' + optsHtml(srOpts, ao.sr) + "</select>" +
    '<select id="omd" class="inp sm">' + optsHtml(mdOpts, ao.mode) + "</select></div>" +
    '<div class="bar"><select id="oin" class="inp sm">' + optsHtml(inOpts, ao.intro) + "</select></div>" +
    '<div id="pm" class="muted">' + _t("Top ▶ Play: from the start. ▶ on any verse: from that verse.") + '</div></div>' +
    '<div id="ay" class="muted">' + _t("Loading...") + '</div>';

  $("#bk").onclick = renderQuran;
  $("#trs").onchange = function () { store.set("tr", this.value); openSurah(n); };
  $("#rc").onchange = function () { store.set("rec", this.value); openSurah(n); };
  function saveOpt() {
    ao.ar = Number($("#oar").value);
    ao.sr = Number($("#osr").value);
    ao.mode = $("#omd").value;
    ao.intro = $("#oin").value;
    store.set("aopt", ao);
  }
  $("#oar").onchange = saveOpt;
  $("#osr").onchange = saveOpt;
  $("#omd").onchange = saveOpt;
  $("#oin").onchange = saveOpt;
  function setFs(delta) {
    var fs = Math.max(18, Math.min(48, store.get("fs", 28) + delta));
    store.set("fs", fs);
    document.documentElement.style.setProperty("--arfs", fs + "px");
  }
  setFs(0);
  $("#fm").onclick = function () { setFs(-2); };
  $("#fp").onclick = function () { setFs(2); };

  /* ----- audio player -----
     idx: -2 = A'udhu, -1 = Bismillah, 0.. = aayatein */
  var audio = new Audio();
  var urls = [];
  var bismUrl = "";
  var total = 0;
  var A = { active: false, idx: 0, start: 0, rep: 0, loops: 0, tts: false, sid: 0 };

  function stopTts() {
    A.tts = false;
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
  }
  cleanup = function () { audio.onended = null; audio.onerror = null; audio.pause(); stopTts(); };

  function setBtn(t) { var b = $("#pp"); if (b) b.textContent = t; }
  function setMsg(t) { var m = $("#pm"); if (m) m.textContent = t; }
  function highlight(i) {
    var old = document.querySelector(".playing");
    if (old) old.classList.remove("playing");
    var el = document.getElementById(i === -2 ? "in_audhu" : i === -1 ? "in_bism" : "ay_" + i);
    if (el) {
      el.classList.add("playing");
      if (el.scrollIntoView) el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }
  function info() {
    if (A.idx === -2) { setMsg(_t("Starting: A'udhu billahi minash shaytanir rajim")); return; }
    if (A.idx === -1) { setMsg(_t("Starting: Bismillahir rahmanir rahim")); return; }
    var s = _t("Verse {a}/{b} · repeat {c}/{d}", { a: A.idx + 1, b: total, c: A.rep + 1, d: ao.ar });
    if (ao.mode === "cont") s += " · " + _t("Surah round {a}{b}", { a: A.loops + 1, b: ao.sr === 0 ? "/∞" : "/" + ao.sr });
    setMsg(s);
  }
  function stopAll() {
    A.active = false;
    audio.pause();
    stopTts();
    try { audio.currentTime = 0; } catch (e) {}
    var old = document.querySelector(".playing");
    if (old) old.classList.remove("playing");
    setBtn(_t("▶ Play"));
  }
  function fail(e) {
    if (e && e.name === "AbortError") return;
    stopAll();
    setMsg(_t("Audio could not play. Check your internet and try again."));
  }
  function firstIdx() { return ao.intro === "full" ? -2 : (ao.intro === "bism" && hasBism ? -1 : 0); }
  function loopFirst() { return (ao.intro !== "none" && hasBism) ? -1 : 0; }
  function afterIntro(i) { return i === -2 ? (hasBism ? -1 : 0) : 0; }

  /* A'udhu: pehle audhu.mp3 file try hoti hai (agar aapne HTML ke saath rakhi ho),
     warna phone ki Arabic awaaz (TTS) */
  function audhuFallback() {
    if (!A.active || A.idx !== -2 || A.tts) return;
    var ss = window.speechSynthesis;
    if (!ss || typeof SpeechSynthesisUtterance === "undefined") { A.idx = afterIntro(-2); playCur(); return; }
    A.tts = true;
    var sid = A.sid, done = false;
    function fin() {
      if (done || sid !== A.sid) return;
      done = true;
      A.tts = false;
      if (A.active && A.idx === -2) { A.idx = afterIntro(-2); playCur(); }
    }
    try {
      var u = new SpeechSynthesisUtterance(AUDHU_PLAIN);
      u.lang = "ar-SA";
      u.rate = 0.8;
      u.onend = fin;
      u.onerror = fin;
      ss.cancel();
      ss.speak(u);
      setTimeout(fin, 9000);
    } catch (e) { fin(); }
  }
  function playAudhu() {
    highlight(-2);
    info();
    setBtn(_t("⏸ Pause"));
    audio.src = "audhu.mp3";
    var p = audio.play();
    if (p && p.catch) p.catch(function () { audhuFallback(); });
  }
  function playCur() {
    if (A.idx === -2) { playAudhu(); return; }
    var u = A.idx === -1 ? bismUrl : urls[A.idx];
    if (!u) {
      if (A.idx === -1) { A.idx = 0; playCur(); return; }
      stopAll();
      setMsg(_t("Audio for this verse was not found."));
      return;
    }
    audio.src = u;
    var p = audio.play();
    if (p && p.catch) p.catch(fail);
    setBtn(_t("⏸ Pause"));
    highlight(A.idx);
    info();
  }
  function startAt(i, intro) {
    if (!urls.length) { toast(_t("Still loading...")); return; }
    stopTts();
    A.sid++;
    A.active = true; A.start = i; A.rep = 0; A.loops = 0;
    A.idx = (intro && ao.mode === "cont") ? firstIdx() : i;
    playCur();
  }
  audio.onended = function () {
    if (!A.active) return;
    if (A.idx < 0) { A.idx = afterIntro(A.idx); playCur(); return; }
    A.rep++;
    if (A.rep < ao.ar) { playCur(); return; }
    A.rep = 0;
    if (ao.mode === "one") { stopAll(); setMsg(_t("Done ✓")); return; }
    if (A.idx + 1 < total) { A.idx++; playCur(); return; }
    A.loops++;
    if (ao.sr === 0 || A.loops < ao.sr) { A.idx = A.start === 0 ? loopFirst() : A.start; playCur(); return; }
    stopAll();
    setMsg(_t("Surah complete ✓"));
  };
  audio.onerror = function () {
    if (!A.active) return;
    if (A.idx === -2) { audhuFallback(); return; }
    fail(null);
  };
  $("#pp").onclick = function () {
    if (!urls.length) { toast(_t("Still loading...")); return; }
    if (A.active) {
      if (A.tts) { stopAll(); setMsg(_t("Stopped.")); return; }
      if (audio.paused) {
        var p = audio.play();
        if (p && p.catch) p.catch(fail);
        setBtn(_t("⏸ Pause"));
      } else {
        audio.pause();
        setBtn(_t("▶ Resume"));
      }
    } else {
      startAt(0, true);
    }
  };
  $("#ps").onclick = function () { stopAll(); setMsg(_t("Stopped.")); };

  /* ----- surah data ----- */
  try {
    var j = await getJSON(
      "https://api.alquran.cloud/v1/surah/" + n + "/editions/quran-uthmani," + tr + "," + rec,
      "s_" + n + "_" + tr + "_" + rec
    );
    if (my !== token) return;
    var data = j.data;
    function ed(id) { return data.filter(function (x) { return x.edition.identifier === id; })[0]; }
    var ar = ed("quran-uthmani"), tx = ed(tr), au = ed(rec);
    if (!ar || !tx) throw new Error("Data adhura mila");
    total = ar.ayahs.length;
    urls = au ? au.ayahs.map(function (a) { return a.audio || ""; }) : [];
    if (hasBism) {
      try {
        var bj = await getJSON("https://api.alquran.cloud/v1/ayah/1/" + rec, "bism_" + rec);
        if (bj && bj.data && bj.data.audio) bismUrl = bj.data.audio;
      } catch (e2) {}
      if (!bismUrl && urls[0] && /\/\d+\.mp3$/.test(urls[0])) bismUrl = urls[0].replace(/\/\d+\.mp3$/, "/1.mp3");
      if (my !== token) return;
    }
    store.set("lastSurah", { n: n, name: ar.englishName, a: focus || 1 });

    var html = '<div class="card center"><div class="ar2" style="font-size:26px">' + esc(ar.name) + "</div>" +
      "<b>" + esc(ar.englishName) + '</b><div class="muted">' + esc(ar.englishNameTranslation) + " · " + ar.numberOfAyahs + " " + _t("verses") + "</div></div>";
    html += '<div class="ayah center" id="in_audhu"><div class="ar sm" style="text-align:center">' + AUDHU + "</div>" +
      '<div class="muted">A\'udhu billahi minash shaytanir rajim</div></div>';
    if (hasBism) {
      html += '<div class="ayah center" id="in_bism"><div class="ar sm" style="text-align:center">' + BISM + "</div>" +
        '<div class="muted">Bismillahir rahmanir rahim</div></div>';
    }
    if (n === 9) html += '<div class="muted center" style="margin:4px">' + _t("Bismillah is not recited at the start of this surah.") + '</div>';

    var cardData = [];
    html += ar.ayahs.map(function (a, i) {
      var t = tx.ayahs[i] ? tx.ayahs[i].text : "";
      var at = (a.numberInSurah === 1 && n !== 1) ? stripBism(a.text) : a.text;
      cardData.push({ num: a.numberInSurah, ar: at, tr: t });
      return '<div class="ayah" id="ay_' + i + '"><div class="ayh"><span class="tag">' + n + ":" + a.numberInSurah +
        '</span><div class="btns"><button class="pbtn" data-bk="' + i + '">⭐</button><button class="pbtn" data-ai="' + i + '">🤖</button>' +
        '<button class="pbtn" data-im="' + i + '">📷</button><button class="pbtn" data-p="' + i + '">▶</button></div></div>' +
        '<div class="ar">' + esc(at) + '</div><div class="tr">' + esc(t) + "</div></div>";
    }).join("");
    $("#ay").className = "";
    $("#ay").innerHTML = html;
    $("#ay").onclick = function (e) {
      var b = e.target.closest("[data-p]");
      if (b) {
        var pi = Number(b.getAttribute("data-p"));
        var pd = cardData[pi];
        if (pd) store.set("lastSurah", { n: n, name: ar.englishName, a: pd.num });
        startAt(pi, false);
        return;
      }
      var bq = e.target.closest("[data-bk]");
      if (bq) {
        var cd = cardData[Number(bq.getAttribute("data-bk"))];
        if (cd) bmToggle({ s: n, sn: ar.englishName, a: cd.num, ar: cd.ar, tr: cd.tr });
        return;
      }
      var im = e.target.closest("[data-im]");
      if (im) {
        var di = cardData[Number(im.getAttribute("data-im"))];
        if (di) shareAyahImage(ar.englishName + " " + n + ":" + di.num, di.ar, di.tr);
        return;
      }
      var q = e.target.closest("[data-ai]");
      if (q) {
        var d = cardData[Number(q.getAttribute("data-ai"))];
        askAI(aiVerse(ar.englishName, n, d.num, d.ar, d.tr));
      }
    };
    if (!urls.length) setMsg(_t("Audio for this reciter was not found."));
    var fe = focus ? document.getElementById("ay_" + (focus - 1)) : null;
    if (fe) {
      fe.classList.add("playing");
      fe.scrollIntoView({ block: "center" });
    } else {
      window.scrollTo(0, 0);
    }
  } catch (e) {
    if (my !== token) return;
    $("#ay").innerHTML = _t("Could not load (check your internet). ") + '<button class="btn" id="rt">' + _t("Retry") + '</button>';
    $("#rt").onclick = function () { openSurah(n); };
  }
}

/* ---------------- NAMAZ ---------------- */
function to12(t) {
  var h = Number(t.slice(0, 2)), m = t.slice(3, 5);
  return (h % 12 || 12) + ":" + m + " " + (h >= 12 ? "PM" : "AM");
}
function toMin(t) { return Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)); }

async function renderNamaz() {
  var my = begin();
  var cfg = store.get("ncfg", { school: 1, method: 1 });
  view.innerHTML =
    '<div class="card"><div id="nh" class="muted">' + _t("Loading...") + '</div></div><div id="nt"></div>' +
    '<div class="card"><b>' + _t("Settings") + '</b><br>' +
    "<label>" + _t("Asr time") + "</label>" +
    '<select id="sc" class="inp"><option value="1">Hanafi</option><option value="0">Shafi\'i / Maliki / Hanbali</option></select>' +
    "<label>" + _t("Calculation method") + "</label>" +
    '<select id="me" class="inp"><option value="1">Karachi (Univ. of Islamic Sciences)</option>' +
    '<option value="2">ISNA</option><option value="3">Muslim World League</option>' +
    '<option value="4">Umm al-Qura (Makkah)</option><option value="5">Egypt</option></select>' +
    '<div class="bar"><button class="btn grow" id="bg">' + _t("📍 Use GPS location") + '</button></div>' +
    '<div class="muted" style="margin-top:8px">' + _t("Or enter a city:") + '</div>' +
    '<input id="city" class="inp" placeholder="' + _t("City (e.g. Lucknow)") + '">' +
    '<input id="country" class="inp" placeholder="' + _t("Country (e.g. India)") + '">' +
    '<button class="btn" id="bc" style="width:100%">' + _t("Show for this city") + '</button></div>';
  $("#sc").value = String(cfg.school);
  $("#me").value = String(cfg.method);
  var loc0 = store.get("nloc", null);
  if (loc0 && loc0.type === "city") { $("#city").value = loc0.city; $("#country").value = loc0.country; }

  function saveCfg() {
    store.set("ncfg", { school: Number($("#sc").value), method: Number($("#me").value) });
    load();
  }
  $("#sc").onchange = saveCfg;
  $("#me").onchange = saveCfg;

  $("#bg").onclick = function () {
    if (!navigator.geolocation) { $("#nh").textContent = _t("GPS is not available on this device. Try a city."); return; }
    $("#nh").textContent = _t("Finding your location...");
    navigator.geolocation.getCurrentPosition(function (pos) {
      store.set("nloc", { type: "gps", lat: Number(pos.coords.latitude.toFixed(4)), lng: Number(pos.coords.longitude.toFixed(4)) });
      load();
    }, function () {
      $("#nh").textContent = _t("GPS permission denied or GPS is off. Enter a city below.");
    }, { timeout: 15000 });
  };
  $("#bc").onclick = function () {
    var c = $("#city").value.trim(), k = $("#country").value.trim();
    if (!c || !k) { $("#nh").textContent = _t("Enter both city and country."); return; }
    store.set("nloc", { type: "city", city: c, country: k });
    store.set("ncoords", null);
    load();
  };

  async function load() {
    var c = store.get("ncfg", cfg);
    var loc = store.get("nloc", null);
    if (!loc) { $("#nh").textContent = _t("Set a location first: GPS or city (below)."); return; }
    $("#nh").textContent = _t("Loading...");
    var ds = today();
    var url;
    if (loc.type === "gps") {
      url = "https://api.aladhan.com/v1/timings/" + ds + "?latitude=" + loc.lat + "&longitude=" + loc.lng + "&method=" + c.method + "&school=" + c.school;
    } else {
      url = "https://api.aladhan.com/v1/timingsByCity/" + ds + "?city=" + encodeURIComponent(loc.city) + "&country=" + encodeURIComponent(loc.country) + "&method=" + c.method + "&school=" + c.school;
    }
    try {
      var j = await getJSON(url, "nt:" + url);
      if (my !== token) return;
      var t = j.data.timings;
      if (loc.type === "city" && j.data.meta && j.data.meta.latitude != null) {
        store.set("ncoords", { lat: Number(j.data.meta.latitude), lng: Number(j.data.meta.longitude) });
      }
      var names = ["Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha"];
      var nowStr;
      try {
        nowStr = new Date().toLocaleTimeString("en-GB", { timeZone: j.data.meta.timezone, hour: "2-digit", minute: "2-digit", hour12: false });
      } catch (e) {
        nowStr = pad(new Date().getHours()) + ":" + pad(new Date().getMinutes());
      }
      var now = toMin(nowStr);
      var nextName = names[0]; // agar sab nikal gaye to kal ki Fajr
      for (var i = 0; i < names.length; i++) {
        if (toMin(t[names[i]]) > now) { nextName = names[i]; break; }
      }
      $("#nt").innerHTML = names.map(function (n) {
        return '<div class="ptime' + (n === nextName ? " next" : "") + '"><span>' + _t(n) + "</span><span>" + to12(t[n]) + "</span></div>";
      }).join("");
      var h = j.data.date.hijri;
      $("#nh").innerHTML = "<b>" + esc(h.day + " " + h.month.en + " " + h.year + " AH") + "</b><br>" +
        (loc.type === "city" ? esc(loc.city + ", " + loc.country) : _t("GPS location")) +
        " · " + _t("Next prayer: ") + "<b>" + _t(nextName) + "</b>";
    } catch (e) {
      if (my !== token) return;
      $("#nt").innerHTML = "";
      $("#nh").textContent = _t("Could not load prayer times. Check your internet or the city spelling.");
    }
  }
  load();
}

/* ---------------- TASBEEH ---------------- */
function renderTasbeeh() {
  begin();
  var dhikr = [
    ["سُبْحَانَ ٱللَّهِ", "SubhanAllah"],
    ["ٱلْحَمْدُ لِلَّهِ", "Alhamdulillah"],
    ["ٱللَّهُ أَكْبَرُ", "Allahu Akbar"],
    ["لَا إِلَٰهَ إِلَّا ٱللَّهُ", "La ilaha illallah"],
    ["أَسْتَغْفِرُ ٱللَّهَ", "Astaghfirullah"]
  ];
  var st = Object.assign({ count: 0, target: 33, rounds: 0, session: 0, d: 0 }, store.get("tasbeeh", {}));
  if (!dhikr[st.d]) st.d = 0;
  view.innerHTML =
    '<div class="card center">' +
    '<select id="dk" class="inp">' +
    dhikr.map(function (x, i) { return '<option value="' + i + '">' + x[1] + "</option>"; }).join("") +
    '</select><div id="da" class="ar2" style="font-size:30px;text-align:center"></div>' +
    '<div id="tg"></div>' +
    '<div class="big" id="cnt">0</div>' +
    '<button class="tap" id="tap">' + _t("TAP") + '</button>' +
    '<div class="muted" id="inf"></div>' +
    '<div class="bar" style="justify-content:center"><button class="btn" id="sv">' + _t("💾 Save") + '</button>' +
    '<button class="btn alt" id="rs">' + _t("Reset") + '</button></div></div>' +
    '<div class="card"><div class="bar" style="justify-content:space-between"><b>' + _t("Saved Tasbeeh") + '</b>' +
    '<span class="muted" id="tt"></span></div><div id="hl"></div>' +
    '<button class="btn alt" id="hc" style="margin-top:10px">' + _t("Clear history") + '</button></div>';

  function save() { store.set("tasbeeh", st); }
  function paint() {
    $("#cnt").textContent = st.count;
    $("#dk").value = String(st.d);
    $("#da").textContent = dhikr[st.d][0];
    $("#inf").textContent = _t("Rounds: ") + st.rounds + "  ·  " + _t("Unsaved so far: ") + st.session;
    $("#tg").innerHTML = [33, 99, 100, 0].map(function (t) {
      return '<button class="chip' + (st.target === t ? " on" : "") + '" data-t="' + t + '">' + (t === 0 ? "∞" : t) + "</button>";
    }).join("");
  }
  function paintLog() {
    var log = store.get("tasbeehLog", []);
    var td = new Date().toLocaleDateString();
    var sum = 0;
    log.forEach(function (e) { if (new Date(e.t).toLocaleDateString() === td) sum += e.n; });
    $("#tt").textContent = _t("Today's total: ") + sum;
    $("#hl").innerHTML = log.length ? log.slice(-30).reverse().map(function (e) {
      var d = new Date(e.t);
      return '<div class="hrow"><span>' + esc(e.name) + "</span><b>" + e.n + '</b><span class="muted">' +
        esc(d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes())) + "</span></div>";
    }).join("") : '<div class="muted">' + _t("Nothing saved yet.") + '</div>';
  }
  $("#tg").onclick = function (e) {
    var b = e.target.closest("[data-t]");
    if (!b) return;
    st.target = Number(b.getAttribute("data-t"));
    st.count = 0;
    save(); paint();
  };
  $("#dk").onchange = function () { st.d = Number(this.value); st.count = 0; save(); paint(); };
  $("#tap").onclick = function () {
    st.count++; st.session++; nxAdd("tasbeeh", 1);
    if (st.target > 0 && st.count >= st.target) {
      st.count = 0; st.rounds++;
      if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
    } else if (navigator.vibrate) {
      navigator.vibrate(20);
    }
    save(); paint();
  };
  $("#sv").onclick = function () {
    if (st.session <= 0) { toast(_t("Do some tasbeeh first, then save")); return; }
    var log = store.get("tasbeehLog", []);
    log.push({ name: dhikr[st.d][1], n: st.session, t: new Date().toISOString() });
    store.set("tasbeehLog", log.slice(-200));
    st.count = 0; st.rounds = 0; st.session = 0;
    save(); paint(); paintLog();
    toast(_t("Saved ✓"));
  };
  $("#rs").onclick = function () {
    st.count = 0; st.rounds = 0; st.session = 0;
    save(); paint();
  };
  $("#hc").onclick = function () {
    if (!store.get("tasbeehLog", []).length) return;
    if (window.confirm(_t("Delete all saved history?"))) {
      store.set("tasbeehLog", []);
      paintLog();
    }
  };
  paint();
  paintLog();
}

/* ---------------- QIBLA ---------------- */
var KAABA = { lat: 21.4225, lng: 39.8262 };
function rad(d) { return d * Math.PI / 180; }
function deg(r) { return r * 180 / Math.PI; }
function qiblaBearing(lat, lng) {
  var p1 = rad(lat), p2 = rad(KAABA.lat), dl = rad(KAABA.lng - lng);
  var y = Math.sin(dl) * Math.cos(p2);
  var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}
function distKm(lat, lng) {
  var R = 6371;
  var dp = rad(KAABA.lat - lat), dl = rad(KAABA.lng - lng);
  var a = Math.sin(dp / 2) * Math.sin(dp / 2) +
    Math.cos(rad(lat)) * Math.cos(rad(KAABA.lat)) * Math.sin(dl / 2) * Math.sin(dl / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function getCoords() {
  var loc = store.get("nloc", null);
  if (loc && loc.type === "gps") return { lat: loc.lat, lng: loc.lng };
  var c = store.get("ncoords", null);
  return c && isFinite(c.lat) && isFinite(c.lng) ? c : null;
}

function renderQibla() {
  begin();
  var co = getCoords();
  view.innerHTML =
    '<div class="card center" id="qh"></div>' +
    '<div class="card center"><div class="compass"><div class="dial" id="dial">' +
    '<span class="cl n">N</span><span class="cl e">E</span><span class="cl s">S</span><span class="cl w">W</span>' +
    '<div class="kmark" id="km"><span>🕋</span></div></div><div class="ptr"></div></div>' +
    '<div id="qs" class="muted" style="min-height:40px"></div>' +
    '<button class="btn" id="qc">' + _t("🧭 Start compass") + '</button></div>' +
    '<div class="card"><div class="muted">' + _t("Location") + '</div>' +
    '<div class="bar"><button class="btn grow" id="qg">' + _t("📍 Get GPS location") + '</button></div>' +
    '<div class="muted">' + _t("Or set a city in the Prayer tab; the same location is used here.") + '</div>' +
    '<div class="muted" style="margin-top:8px">' + _t("Tip: hold the phone flat and keep it away from magnets and metal. ") +
    _t("If the compass seems wrong, wave the phone in a figure-8.") + "</div></div>";

  var bearing = null;
  if (co) {
    bearing = qiblaBearing(co.lat, co.lng);
    var winds = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    $("#qh").innerHTML = _t("Qibla:") + " <b>" + bearing.toFixed(1) + "°</b> (" + winds[Math.round(bearing / 45) % 8] + ") " +
      _t("clockwise from North") + '<br><span class="muted">' + _t("About {km} km to the Kaaba", { km: fmt(Math.round(distKm(co.lat, co.lng))) }) + "</span>";
    $("#km").style.transform = "rotate(" + bearing + "deg)";
  } else {
    $("#qh").innerHTML = '<span class="muted">' + _t("A location is needed to find the Qibla. Tap GPS below or set a city in the Prayer tab.") + '</span>';
    $("#qc").disabled = true;
  }

  $("#qg").onclick = function () {
    if (!navigator.geolocation) { toast(_t("GPS is not available on this device")); return; }
    toast(_t("Finding your location..."));
    navigator.geolocation.getCurrentPosition(function (pos) {
      store.set("nloc", { type: "gps", lat: Number(pos.coords.latitude.toFixed(4)), lng: Number(pos.coords.longitude.toFixed(4)) });
      renderQibla();
    }, function () { toast(_t("GPS permission denied")); }, { timeout: 15000 });
  };

  var cur = 0, got = false, timer = null, evName = null, wasOk = false;
  function onOri(e) {
    var h = null;
    if (typeof e.webkitCompassHeading === "number") h = e.webkitCompassHeading;
    else if (e.alpha != null && (e.absolute === true || e.type === "deviceorientationabsolute")) h = (360 - e.alpha) % 360;
    if (h === null) return;
    var dl = $("#dial");
    if (!dl) return;
    got = true;
    var d = ((h - cur + 540) % 360) - 180;
    cur = (cur + d * 0.3 + 360) % 360;
    dl.style.transform = "rotate(" + (-cur) + "deg)";
    var signed = ((bearing - cur + 540) % 360) - 180;
    var ok = Math.abs(signed) < 5;
    dl.classList.toggle("ok", ok);
    if (ok) {
      $("#qs").textContent = _t("✓ You are facing the Qibla");
      if (!wasOk && navigator.vibrate) navigator.vibrate(80);
    } else {
      $("#qs").textContent = (signed > 0 ? _t("Turn right ") : _t("Turn left ")) + Math.round(Math.abs(signed)) + "°";
    }
    wasOk = ok;
  }
  function begin2() {
    evName = ("ondeviceorientationabsolute" in window) ? "deviceorientationabsolute" : "deviceorientation";
    window.addEventListener(evName, onOri, true);
    $("#qs").textContent = _t("Compass is running... rotate your phone.");
    timer = setTimeout(function () {
      if (!got && $("#qs")) $("#qs").textContent = _t("No compass sensor found or permission is off. Static direction: Qibla ") + bearing.toFixed(0) + _t("° (clockwise from North).");
    }, 2500);
  }
  $("#qc").onclick = function () {
    if (bearing === null || evName) return;
    var DOE = window.DeviceOrientationEvent;
    if (DOE && typeof DOE.requestPermission === "function") {
      DOE.requestPermission().then(function (r) {
        if (r === "granted") begin2(); else toast(_t("Sensor permission denied"));
      }).catch(function () { toast(_t("Sensor permission error")); });
    } else {
      begin2();
    }
  };
  cleanup = function () {
    if (evName) window.removeEventListener(evName, onOri, true);
    if (timer) clearTimeout(timer);
  };
}

/* ---------------- DUAS ---------------- */
var DUAS_HING = [
  { c: "Subah-Shaam", t: "Uthne ki dua", ar: "ٱلْحَمْدُ لِلَّهِ ٱلَّذِي أَحْيَانَا بَعْدَ مَا أَمَاتَنَا وَإِلَيْهِ ٱلنُّشُورُ",
    tr: "Alhamdu lillahil-ladhi ahyana ba'da ma amatana wa ilayhin-nushur",
    m: "Tamam tareefein Allah ke liye jisne hamein maut (neend) ke baad zindagi di, aur usi ki taraf lautna hai.", s: "Sahih Bukhari" },
  { c: "Subah-Shaam", t: "Sone ki dua", ar: "بِٱسْمِكَ ٱللَّهُمَّ أَمُوتُ وَأَحْيَا",
    tr: "Bismika Allahumma amutu wa ahya",
    m: "Ae Allah! Tere hi naam se marta (sota) hoon aur jeeta (jagta) hoon.", s: "Sahih Bukhari" },
  { c: "Subah-Shaam", t: "Sayyidul Istighfar",
    ar: "ٱللَّهُمَّ أَنْتَ رَبِّي لَا إِلَٰهَ إِلَّا أَنْتَ، خَلَقْتَنِي وَأَنَا عَبْدُكَ، وَأَنَا عَلَىٰ عَهْدِكَ وَوَعْدِكَ مَا ٱسْتَطَعْتُ، أَعُوذُ بِكَ مِنْ شَرِّ مَا صَنَعْتُ، أَبُوءُ لَكَ بِنِعْمَتِكَ عَلَيَّ، وَأَبُوءُ بِذَنْبِي فَٱغْفِرْ لِي فَإِنَّهُ لَا يَغْفِرُ ٱلذُّنُوبَ إِلَّا أَنْتَ",
    tr: "Allahumma anta Rabbi la ilaha illa ant, khalaqtani wa ana 'abduk, wa ana 'ala 'ahdika wa wa'dika mastata't, a'udhu bika min sharri ma sana't, abu'u laka bi ni'matika 'alayya, wa abu'u bidhanbi faghfir li fa innahu la yaghfirudh-dhunuba illa ant.",
    m: "Ae Allah! Tu mera Rab hai, tere siwa koi ibadat ke laiq nahi. Tune mujhe paida kiya, main tera banda hoon aur apni taqat bhar tere ahd aur wade par qaim hoon. Main apne kiye ki burai se teri panah mangta hoon. Tere ehsaan ka iqrar karta hoon aur apne gunah ka bhi iqrar karta hoon, pas mujhe maaf kar de, kyunki tere siwa koi gunah maaf nahi karta.",
    s: "Sahih Bukhari" },
  { c: "Subah-Shaam", t: "SubhanAllahi wa bihamdihi", ar: "سُبْحَانَ ٱللَّهِ وَبِحَمْدِهِ",
    tr: "SubhanAllahi wa bihamdihi",
    m: "Allah paak hai aur usi ki tareef hai. (Din mein 100 baar padhne ki fazilat hadith mein aayi hai.)", s: "Sahih Bukhari & Muslim" },
  { c: "Khana-Peena", t: "Khane se pehle", ar: "بِسْمِ ٱللَّهِ",
    tr: "Bismillah", m: "Allah ke naam se (shuru karta hoon).", s: "Abu Dawud, Tirmidhi" },
  { c: "Khana-Peena", t: "Khane se pehle (bhool jaye to)", ar: "بِسْمِ ٱللَّهِ أَوَّلَهُ وَآخِرَهُ",
    tr: "Bismillahi awwalahu wa akhirahu", m: "Allah ke naam se, is khane ke shuru mein bhi aur aakhir mein bhi. (Shuru mein bhool jaye to yaad aane par padhe.)", s: "Abu Dawud, Tirmidhi" },
  { c: "Khana-Peena", t: "Khane ke baad", ar: "ٱلْحَمْدُ لِلَّهِ ٱلَّذِي أَطْعَمَنِي هَٰذَا وَرَزَقَنِيهِ مِنْ غَيْرِ حَوْلٍ مِنِّي وَلَا قُوَّةٍ",
    tr: "Alhamdu lillahil-ladhi at'amani hadha wa razaqanihi min ghayri hawlin minni wa la quwwah",
    m: "Tamam tareefein Allah ke liye jisne mujhe yeh khilaya aur bina meri kisi taqat aur koshish ke mujhe ata kiya.", s: "Abu Dawud, Tirmidhi" },
  { c: "Ghar-Safar", t: "Ghar se nikalte waqt", ar: "بِسْمِ ٱللَّهِ، تَوَكَّلْتُ عَلَى ٱللَّهِ، وَلَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِٱللَّهِ",
    tr: "Bismillah, tawakkaltu 'alallah, wa la hawla wa la quwwata illa billah",
    m: "Allah ke naam se, maine Allah par bharosa kiya; burai se bachne ki taqat aur nek kaam ki quwwat sirf Allah hi ki taraf se hai.", s: "Abu Dawud, Tirmidhi" },
  { c: "Ghar-Safar", t: "Sawari / Safar ki dua", ar: "سُبْحَانَ ٱلَّذِي سَخَّرَ لَنَا هَٰذَا وَمَا كُنَّا لَهُ مُقْرِنِينَ، وَإِنَّا إِلَىٰ رَبِّنَا لَمُنْقَلِبُونَ",
    tr: "Subhanal-ladhi sakhkhara lana hadha wa ma kunna lahu muqrinin, wa inna ila Rabbina lamunqalibun",
    m: "Paak hai woh Zaat jisne is sawari ko hamare liye musakhkhar kiya, warna hum ise qaboo nahi kar sakte the, aur hamein apne Rab ki taraf lautna hai.", s: "Quran 43:13-14; Sahih Muslim" },
  { c: "Masjid-Namaz", t: "Masjid mein dakhil hote waqt", ar: "ٱللَّهُمَّ ٱفْتَحْ لِي أَبْوَابَ رَحْمَتِكَ",
    tr: "Allahummaf-tah li abwaba rahmatik", m: "Ae Allah! Mere liye apni rehmat ke darwaze khol de.", s: "Sahih Muslim" },
  { c: "Masjid-Namaz", t: "Masjid se nikalte waqt", ar: "ٱللَّهُمَّ إِنِّي أَسْأَلُكَ مِنْ فَضْلِكَ",
    tr: "Allahumma inni as'aluka min fadlik", m: "Ae Allah! Main tujhse tere fazl (meherbani) ka sawal karta hoon.", s: "Sahih Muslim" },
  { c: "Wuzu-Bathroom", t: "Bathroom jaane se pehle", ar: "ٱللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ ٱلْخُبُثِ وَٱلْخَبَائِثِ",
    tr: "Allahumma inni a'udhu bika minal-khubuthi wal-khaba'ith",
    m: "Ae Allah! Main teri panah mangta hoon nar aur mada shaitanon se.", s: "Sahih Bukhari & Muslim" },
  { c: "Wuzu-Bathroom", t: "Bathroom se nikalne ke baad", ar: "غُفْرَانَكَ",
    tr: "Ghufranak", m: "(Ae Allah!) Main teri maghfirat (maafi) chahta hoon.", s: "Abu Dawud, Tirmidhi" },
  { c: "Wuzu-Bathroom", t: "Wuzu ke baad", ar: "أَشْهَدُ أَنْ لَا إِلَٰهَ إِلَّا ٱللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ، وَأَشْهَدُ أَنَّ مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ",
    tr: "Ash-hadu an la ilaha illallahu wahdahu la sharika lah, wa ash-hadu anna Muhammadan 'abduhu wa rasuluh",
    m: "Main gawahi deta hoon ki Allah ke siwa koi ibadat ke laiq nahi, woh akela hai, uska koi shareek nahi, aur gawahi deta hoon ki Muhammad (S.A.W.) uske bande aur rasool hain.", s: "Sahih Muslim" },
  { c: "Quran ki Duain", t: "Pareshani mein (Dua-e-Yunus A.S.)", ar: "لَّا إِلَٰهَ إِلَّا أَنتَ سُبْحَانَكَ إِنِّي كُنتُ مِنَ ٱلظَّالِمِينَ",
    tr: "La ilaha illa anta subhanaka inni kuntu minaz-zalimin",
    m: "Tere siwa koi ibadat ke laiq nahi, tu paak hai, beshak main hi zulm karne walon mein se tha.", s: "Quran 21:87" },
  { c: "Quran ki Duain", t: "Ilm mein izafe ki dua", ar: "رَّبِّ زِدْنِي عِلْمًا",
    tr: "Rabbi zidni 'ilma", m: "Ae mere Rab! Mere ilm mein izafa farma.", s: "Quran 20:114" },
  { c: "Quran ki Duain", t: "Dunya aur Aakhirat ki bhalai", ar: "رَبَّنَا آتِنَا فِي ٱلدُّنْيَا حَسَنَةً وَفِي ٱلْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ ٱلنَّارِ",
    tr: "Rabbana atina fid-dunya hasanatan wa fil-akhirati hasanatan wa qina 'adhaban-nar",
    m: "Ae hamare Rab! Hamein dunya mein bhalai de, aakhirat mein bhi bhalai de, aur hamein aag ke azab se bacha.", s: "Quran 2:201" },
  { c: "Quran ki Duain", t: "Walidain ke liye dua", ar: "رَّبِّ ٱرْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا",
    tr: "Rabbir-hamhuma kama rabbayani saghira",
    m: "Ae mere Rab! In dono (walidain) par reham farma, jaisa unhone bachpan mein meri parvarish ki.", s: "Quran 17:24" }
];

/* English data. The original Hinglish arrays above/below are used when the language is Hinglish. */
var DUAS_EN = (function () {
  var cats = ["Morning & Evening", "Food & Drink", "Home & Travel", "Mosque & Prayer", "Wudu & Bathroom", "Duas from the Quran"];
  var cat = [0, 0, 0, 0, 1, 1, 1, 2, 2, 3, 3, 4, 4, 4, 5, 5, 5, 5];
  var ti = ["Dua on waking up", "Dua before sleeping", "Sayyidul Istighfar (master of seeking forgiveness)", "SubhanAllahi wa bihamdihi",
    "Before eating", "Before eating (if you forget)", "After eating", "When leaving the house", "Dua for riding / travel",
    "When entering the mosque", "When leaving the mosque", "Before entering the bathroom", "After leaving the bathroom", "After wudu",
    "In distress (Dua of Yunus A.S.)", "For increase in knowledge", "Good in this world and the Hereafter", "Dua for parents"];
  var me = [
    "All praise is for Allah, who gave us life after causing us to die (sleep), and to Him is the return.",
    "O Allah! In Your name I die (sleep) and I live (wake).",
    "O Allah! You are my Lord; there is no god but You. You created me and I am Your servant, and I keep Your covenant and promise as best I can. I seek refuge in You from the evil I have done. I acknowledge Your favour upon me and I acknowledge my sin, so forgive me, for none forgives sins but You.",
    "Glory be to Allah and praise be to Him. (The virtue of saying it 100 times a day is mentioned in hadith.)",
    "In the name of Allah.",
    "In the name of Allah, at its beginning and at its end. (If you forget at the start, say it when you remember.)",
    "All praise is for Allah who fed me this and provided it for me without any power or strength from myself.",
    "In the name of Allah, I trust in Allah; there is no power to avoid evil and no strength to do good except with Allah.",
    "Glory be to the One who has subjected this to us, though we could not have done it ourselves, and to our Lord we will surely return.",
    "O Allah! Open for me the doors of Your mercy.",
    "O Allah! I ask You for Your bounty.",
    "O Allah! I seek refuge in You from male and female devils.",
    "(O Allah!) I seek Your forgiveness.",
    "I bear witness that there is no god but Allah alone, with no partner, and I bear witness that Muhammad (peace be upon him) is His servant and Messenger.",
    "There is no god but You, glory be to You; indeed I was among the wrongdoers.",
    "My Lord, increase me in knowledge.",
    "Our Lord, give us good in this world and good in the Hereafter, and protect us from the punishment of the Fire.",
    "My Lord, have mercy on them (my parents) as they raised me when I was small."];
  return DUAS_HING.map(function (d, i) { return { c: cats[cat[i]], t: ti[i], ar: d.ar, tr: d.tr, m: me[i], s: d.s }; });
})();
var DUAS = LANG === "hing" ? DUAS_HING : DUAS_EN;

var QUIZ_EN = [
  ["How many pillars does Islam have?", ["3", "4", "5", "6"], 2, "Shahada, Prayer, Fasting, Zakat and Hajj: 5 in total."],
  ["How many surahs are in the Quran?", ["99", "114", "120", "30"], 1, "The Quran has 114 surahs."],
  ["Which is the longest surah of the Quran?", ["Al-Baqarah", "Aal-e-Imran", "An-Nisa", "Al-Maidah"], 0, "Surah Al-Baqarah (286 verses)."],
  ["Which is the shortest surah of the Quran?", ["Al-Ikhlas", "Al-Kawthar", "Al-Asr", "An-Nas"], 1, "Surah Al-Kawthar has only 3 verses."],
  ["How many Juz (paras) does the Quran have?", ["20", "25", "30", "40"], 2, "The Quran is divided into 30 Juz."],
  ["Revelation first began with the verses of which surah?", ["Al-Fatiha", "Al-Alaq", "Al-Muddaththir", "Al-Baqarah"], 1, "The first verses of Surah Al-Alaq (Iqra) were revealed in the Cave of Hira."],
  ["Who was the first Prophet?", ["Adam (A.S.)", "Nuh (A.S.)", "Ibrahim (A.S.)", "Musa (A.S.)"], 0, "Prophet Adam (A.S.) was the first human and the first Prophet."],
  ["Who is the last Prophet?", ["Isa (A.S.)", "Musa (A.S.)", "Muhammad (S.A.W.)", "Ibrahim (A.S.)"], 2, "Prophet Muhammad (S.A.W.) is Khatam-un-Nabiyyin, the Seal of the Prophets."],
  ["Ramadan is which month of the Islamic calendar?", ["7th", "8th", "9th", "10th"], 2, "Ramadan is the 9th month of the Hijri calendar."],
  ["Eid-ul-Fitr is on the 1st of which month?", ["Ramadan", "Shawwal", "Dhul Hijjah", "Muharram"], 1, "On 1 Shawwal, after Ramadan."],
  ["In which month is Eid-ul-Adha?", ["Shawwal", "Rajab", "Dhul Hijjah", "Safar"], 2, "On 10 Dhul Hijjah."],
  ["What percentage of wealth is Zakat generally?", ["1%", "2.5%", "5%", "10%"], 1, "2.5% of wealth that reaches the nisab."],
  ["Where is Hajj performed?", ["Madinah", "Makkah", "Jerusalem", "Taif"], 1, "In Makkah and around it (Mina, Arafat, Muzdalifah)."],
  ["The Hijrat was from where to where?", ["Makkah to Madinah", "Madinah to Makkah", "Makkah to Taif", "Madinah to Basra"], 0, "The Prophet (S.A.W.) migrated from Makkah to Madinah."],
  ["Who was the first Khalifa of Islam?", ["Umar (R.A.)", "Abu Bakr (R.A.)", "Usman (R.A.)", "Ali (R.A.)"], 1, "Hazrat Abu Bakr Siddiq (R.A.)."],
  ["In which surah is Ayatul Kursi?", ["Al-Baqarah", "Aal-e-Imran", "An-Nisa", "Yaseen"], 0, "Surah Al-Baqarah, verse 255."],
  ["Which surah begins without Bismillah?", ["Al-Anfal", "At-Tawbah", "Yunus", "Hud"], 1, "Surah At-Tawbah (9)."],
  ["Who is Jibreel (A.S.)?", ["A Prophet", "The angel who brought revelation", "A Companion", "The first muezzin"], 1, "Jibreel (A.S.) is the angel who brought Allah's revelation to the Prophets."],
  ["In which month is Laylatul Qadr?", ["Rajab", "Shaban", "Ramadan", "Muharram"], 2, "Laylatul Qadr is among the nights of Ramadan."],
  ["What was the name of the Prophet's (S.A.W.) mother?", ["Khadija", "Aamina", "Fatima", "Aisha"], 1, "Hazrat Aamina."],
  ["By which title is Prophet Ibrahim (A.S.) called in the Quran?", ["Khalilullah", "Kaleemullah", "Ruhullah", "Safiyyullah"], 0, "Khalilullah (friend of Allah). Quran 4:125."],
  ["How many months are in the Hijri calendar?", ["10", "11", "12", "13"], 2, "12 months."],
  ["Which is the first month of the Hijri year?", ["Ramadan", "Muharram", "Rajab", "Safar"], 1, "Muharram."],
  ["On which day is the Jumu'ah prayer?", ["Thursday", "Friday", "Saturday", "Sunday"], 1, "On Friday."],
  ["Which masjid did the Prophet (S.A.W.) first build after reaching Madinah?", ["Masjid Quba", "Masjid-e-Nabawi", "Masjid Al-Aqsa", "Masjid Al-Haram"], 0, "After the Hijrat, Masjid Quba was built in Quba."],
  ["Over about how many years was the Quran revealed to the Prophet (S.A.W.)?", ["10", "23", "40", "63"], 1, "About 23 years."]
].map(function (x) { return { q: x[0], o: x[1], a: x[2], e: x[3] }; });

function renderDuas() {
  begin();
  var cats = ["Sab"];
  DUAS.forEach(function (d) { if (cats.indexOf(d.c) === -1) cats.push(d.c); });
  var cur = "Sab";
  view.innerHTML = '<div id="dc"></div><div id="dl"></div>' +
    '<div class="muted" style="margin:12px 4px;line-height:1.6">' + _t("Note: Before sharing the app with others, please have the text of these duas verified by a scholar or a reliable book.") + '</div>';
  function draw() {
    $("#dc").innerHTML = cats.map(function (c) {
      return '<button class="chip' + (c === cur ? " on" : "") + '" data-c="' + esc(c) + '">' + esc(c === "Sab" ? _t("All") : _t(c)) + "</button>";
    }).join("");
    $("#dl").innerHTML = DUAS.map(function (d, i) {
      if (cur !== "Sab" && d.c !== cur) return "";
      return '<div class="ayah"><span class="tag">' + esc(_t(d.c)) + "</span> <b>" + esc(d.t) + "</b>" +
        '<div class="ar sm">' + esc(d.ar) + "</div>" +
        '<div class="muted" style="margin-top:6px">' + esc(d.tr) + "</div>" +
        '<div class="tr">' + esc(d.m) + "</div>" +
        '<div class="muted" style="margin-top:6px">📚 ' + esc(d.s) + "</div>" +
        '<button class="btn alt" data-cp="' + i + '" style="margin-top:8px">' + _t("Copy") + '</button></div>';
    }).join("");
  }
  draw();
  view.onclick = function (e) {
    var c = e.target.closest("[data-c]");
    if (c) { cur = c.getAttribute("data-c"); draw(); return; }
    var b = e.target.closest("[data-cp]");
    if (b) {
      var d = DUAS[Number(b.getAttribute("data-cp"))];
      var text = d.t + "\n" + d.ar + "\n" + d.tr + "\n" + d.m + "\n(" + d.s + ")";
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast(_t("Copied ✓")); }, function () { toast(_t("Could not copy")); });
      } else {
        toast(_t("Copy is not available in this browser"));
      }
    }
  };
}

/* ---------------- ZAKAT ---------------- */
var NISAB_SILVER_G = 612.36; // 52.5 tola
var NISAB_GOLD_G = 87.48;    // 7.5 tola
function zakatCalc(v) {
  var total = v.g * v.gp + v.s * v.sp + v.cash + v.biz + v.oth;
  var net = Math.max(0, total - v.debt);
  var rate = v.basis === "gold" ? v.gp : v.sp;
  var nisab = (v.basis === "gold" ? NISAB_GOLD_G : NISAB_SILVER_G) * rate;
  var ok = rate > 0;
  var due = ok && net >= nisab;
  return { total: total, net: net, nisab: nisab, ok: ok, due: due, zakat: due ? net * 0.025 : 0 };
}

/* ---------------- 99 NAMES OF ALLAH ---------------- */
var NAMES99 = [
  ["اللَّه", "Allah", "The One True God, the Greatest Name"],
  ["الرَّحْمَٰن", "Ar-Rahman", "The Most Compassionate"],
  ["الرَّحِيم", "Ar-Raheem", "The Most Merciful"],
  ["الْمَلِك", "Al-Malik", "The King, the Sovereign"],
  ["الْقُدُّوس", "Al-Quddus", "The Most Holy, Pure"],
  ["السَّلَام", "As-Salam", "The Source of Peace"],
  ["الْمُؤْمِن", "Al-Mu'min", "The Giver of Faith and Security"],
  ["الْمُهَيْمِن", "Al-Muhaymin", "The Guardian, the Protector"],
  ["الْعَزِيز", "Al-'Aziz", "The Almighty, the Mighty"],
  ["الْجَبَّار", "Al-Jabbar", "The Compeller"],
  ["الْمُتَكَبِّر", "Al-Mutakabbir", "The Supreme, the Greatest"],
  ["الْخَالِق", "Al-Khaliq", "The Creator"],
  ["الْبَارِئ", "Al-Bari'", "The Maker, the Evolver"],
  ["الْمُصَوِّر", "Al-Musawwir", "The Fashioner, the Shaper"],
  ["الْغَفَّار", "Al-Ghaffar", "The Repeatedly Forgiving"],
  ["الْقَهَّار", "Al-Qahhar", "The All-Subduer"],
  ["الْوَهَّاب", "Al-Wahhab", "The Bestower"],
  ["الرَّزَّاق", "Ar-Razzaq", "The Provider"],
  ["الْفَتَّاح", "Al-Fattah", "The Opener, the Judge"],
  ["الْعَلِيم", "Al-'Alim", "The All-Knowing"],
  ["الْقَابِض", "Al-Qabid", "The Withholder"],
  ["الْبَاسِط", "Al-Basit", "The Extender, the Expander"],
  ["الْخَافِض", "Al-Khafid", "The Reducer, the Abaser"],
  ["الرَّافِع", "Ar-Rafi'", "The Exalter"],
  ["الْمُعِزّ", "Al-Mu'izz", "The Giver of Honour"],
  ["الْمُذِلّ", "Al-Mudhill", "The Giver of Dishonour"],
  ["السَّمِيع", "As-Sami'", "The All-Hearing"],
  ["الْبَصِير", "Al-Basir", "The All-Seeing"],
  ["الْحَكَم", "Al-Hakam", "The Judge"],
  ["الْعَدْل", "Al-'Adl", "The Utterly Just"],
  ["اللَّطِيف", "Al-Latif", "The Subtle, the Gentle"],
  ["الْخَبِير", "Al-Khabir", "The All-Aware"],
  ["الْحَلِيم", "Al-Halim", "The Forbearing, the Clement"],
  ["الْعَظِيم", "Al-'Azim", "The Magnificent, the Great"],
  ["الْغَفُور", "Al-Ghafur", "The Great Forgiver"],
  ["الشَّكُور", "Ash-Shakur", "The Most Appreciative"],
  ["الْعَلِيّ", "Al-'Ali", "The Most High"],
  ["الْكَبِير", "Al-Kabir", "The Most Great"],
  ["الْحَفِيظ", "Al-Hafiz", "The Preserver"],
  ["الْمُقِيت", "Al-Muqit", "The Sustainer, the Nourisher"],
  ["الْحَسِيب", "Al-Hasib", "The Reckoner"],
  ["الْجَلِيل", "Al-Jalil", "The Majestic"],
  ["الْكَرِيم", "Al-Karim", "The Most Generous"],
  ["الرَّقِيب", "Ar-Raqib", "The Watchful"],
  ["الْمُجِيب", "Al-Mujib", "The Responsive to prayer"],
  ["الْوَاسِع", "Al-Wasi'", "The All-Encompassing"],
  ["الْحَكِيم", "Al-Hakim", "The Perfectly Wise"],
  ["الْوَدُود", "Al-Wadud", "The Most Loving"],
  ["الْمَجِيد", "Al-Majid", "The Most Glorious"],
  ["الْبَاعِث", "Al-Ba'ith", "The Resurrector"],
  ["الشَّهِيد", "Ash-Shahid", "The Witness"],
  ["الْحَقّ", "Al-Haqq", "The Absolute Truth"],
  ["الْوَكِيل", "Al-Wakil", "The Trustee, Disposer of affairs"],
  ["الْقَوِيّ", "Al-Qawiyy", "The All-Strong"],
  ["الْمَتِين", "Al-Matin", "The Firm, the Steadfast"],
  ["الْوَلِيّ", "Al-Wali", "The Protecting Friend"],
  ["الْحَمِيد", "Al-Hamid", "The Praiseworthy"],
  ["الْمُحْصِي", "Al-Muhsi", "The All-Enumerating"],
  ["الْمُبْدِئ", "Al-Mubdi'", "The Originator"],
  ["الْمُعِيد", "Al-Mu'id", "The Restorer"],
  ["الْمُحْيِي", "Al-Muhyi", "The Giver of Life"],
  ["الْمُمِيت", "Al-Mumit", "The Giver of Death"],
  ["الْحَيّ", "Al-Hayy", "The Ever-Living"],
  ["الْقَيُّوم", "Al-Qayyum", "The Self-Subsisting Sustainer"],
  ["الْوَاجِد", "Al-Wajid", "The Perceiver, the Finder"],
  ["الْوَاحِد", "Al-Wahid", "The One"],
  ["الْأَحَد", "Al-Ahad", "The Only One, the Unique"],
  ["الصَّمَد", "As-Samad", "The Eternal Refuge"],
  ["الْقَادِر", "Al-Qadir", "The All-Powerful"],
  ["الْمُقْتَدِر", "Al-Muqtadir", "The Determiner, the Dominant"],
  ["الْمُقَدِّم", "Al-Muqaddim", "The Expediter"],
  ["الْمُؤَخِّر", "Al-Mu'akhkhir", "The Delayer"],
  ["الْأَوَّل", "Al-Awwal", "The First"],
  ["الْآخِر", "Al-Akhir", "The Last"],
  ["الظَّاهِر", "Az-Zahir", "The Manifest"],
  ["الْبَاطِن", "Al-Batin", "The Hidden"],
  ["الْوَالِي", "Al-Wali (Al-Waali)", "The Governing Master"],
  ["الْمُتَعَالِي", "Al-Muta'ali", "The Self-Exalted"],
  ["الْبَرّ", "Al-Barr", "The Source of All Goodness"],
  ["التَّوَّاب", "At-Tawwab", "The Ever-Accepting of Repentance"],
  ["الْمُنْتَقِم", "Al-Muntaqim", "The Avenger"],
  ["الْعَفُوّ", "Al-'Afuww", "The Pardoner"],
  ["الرَّءُوف", "Ar-Ra'uf", "The Most Kind"],
  ["مَالِكُ الْمُلْك", "Malik-ul-Mulk", "Owner of All Sovereignty"],
  ["ذُو الْجَلَالِ وَالْإِكْرَام", "Dhul-Jalali wal-Ikram", "Lord of Majesty and Generosity"],
  ["الْمُقْسِط", "Al-Muqsit", "The Equitable"],
  ["الْجَامِع", "Al-Jami'", "The Gatherer"],
  ["الْغَنِيّ", "Al-Ghani", "The Self-Sufficient"],
  ["الْمُغْنِي", "Al-Mughni", "The Enricher"],
  ["الْمَانِع", "Al-Mani'", "The Preventer"],
  ["الضَّار", "Ad-Darr", "The One who allows harm, by His wisdom"],
  ["النَّافِع", "An-Nafi'", "The Propitious, the Benefactor"],
  ["النُّور", "An-Nur", "The Light"],
  ["الْهَادِي", "Al-Hadi", "The Guide"],
  ["الْبَدِيع", "Al-Badi'", "The Incomparable Originator"],
  ["الْبَاقِي", "Al-Baqi", "The Everlasting"],
  ["الْوَارِث", "Al-Warith", "The Ultimate Inheritor"],
  ["الرَّشِيد", "Ar-Rashid", "The Guide to the Right Path"],
  ["الصَّبُور", "As-Sabur", "The Most Patient"]
];
function names99Fav() { return store.get("fav99", []); }
function speakArabic(text) {
  try {
    var ss = window.speechSynthesis;
    if (!ss || typeof SpeechSynthesisUtterance === "undefined") { toast(_t("Voice is not available on this phone/browser.")); return; }
    ss.cancel();
    var u = new SpeechSynthesisUtterance(text);
    u.lang = "ar-SA"; u.rate = 0.8;
    ss.speak(u);
  } catch (e) { toast(_t("Voice is not available on this phone/browser.")); }
}
function renderNames99() {
  begin();
  var fav = names99Fav();
  var onlyFav = false;
  view.innerHTML =
    '<div class="card center"><h2>' + _t("✨ 99 Names of Allah") + '</h2>' +
    '<div class="muted">' + _t("Asma-ul-Husna — tap 🔊 to hear, ⭐ to save your favourites") + '</div></div>' +
    '<input id="nq" class="inp" placeholder="' + esc(_t("Search by name or meaning")) + '">' +
    '<div class="bar" style="justify-content:center"><button class="chip" id="nfv">' + _t("⭐ Favourites only") + '</button></div>' +
    '<div id="nl"></div>';
  function draw() {
    var q = ($("#nq").value || "").toLowerCase().trim();
    var out = NAMES99.map(function (nm, i) {
      if (onlyFav && fav.indexOf(i) === -1) return "";
      if (q && nm[1].toLowerCase().indexOf(q) === -1 && nm[2].toLowerCase().indexOf(q) === -1) return "";
      var isFav = fav.indexOf(i) !== -1;
      return '<div class="ayah"><div class="ayh"><span class="tag">' + (i + 1) + '</span>' +
        '<div class="btns"><button class="pbtn" data-sp="' + i + '">🔊</button><button class="pbtn' + (isFav ? " on" : "") + '" data-fv="' + i + '">⭐</button></div></div>' +
        '<div class="ar2" style="font-size:28px;text-align:center">' + esc(nm[0]) + '</div>' +
        '<b style="display:block;text-align:center;margin-top:4px">' + esc(nm[1]) + '</b>' +
        '<div class="tr" style="text-align:center">' + esc(_t(nm[2])) + "</div></div>";
    }).join("");
    $("#nl").innerHTML = out || '<div class="card muted center">' + _t("Nothing found") + '</div>';
  }
  $("#nq").oninput = draw;
  $("#nfv").onclick = function () { onlyFav = !onlyFav; this.classList.toggle("on", onlyFav); draw(); };
  view.onclick = function (e) {
    var sp = e.target.closest("[data-sp]");
    if (sp) { speakArabic(NAMES99[Number(sp.getAttribute("data-sp"))][0]); return; }
    var fv = e.target.closest("[data-fv]");
    if (fv) {
      var i = Number(fv.getAttribute("data-fv"));
      var at = fav.indexOf(i);
      if (at >= 0) fav.splice(at, 1); else fav.push(i);
      store.set("fav99", fav);
      draw();
    }
  };
  draw();
}

function renderZakat() {
  begin();
  var F = [["gp", _t("Gold rate (per gram)")], ["sp", _t("Silver rate (per gram)")], ["g", _t("Gold owned (grams)")],
    ["s", _t("Silver owned (grams)")], ["cash", _t("Cash + bank balance")], ["biz", _t("Business goods (stock)")],
    ["oth", _t("Investments / loans owed to you")], ["debt", _t("Your debts (due now)")]];
  var sv = store.get("zk", {});
  view.innerHTML =
    '<div class="card"><b>' + _t("Zakat Calculator") + '</b>' +
    '<div class="muted" style="margin:6px 0">' + _t("Enter all amounts in your own currency. You must enter today's gold and silver rates yourself.") + '</div>' +
    F.map(function (f) {
      return "<label>" + f[1] + '</label><input class="inp" type="number" inputmode="decimal" step="any" min="0" id="z_' + f[0] +
        '" value="' + (sv[f[0]] ? esc(sv[f[0]]) : "") + '">';
    }).join("") +
    "<label>" + _t("Calculate nisab using") + "</label>" +
    '<select id="z_basis" class="inp"><option value="silver">' + _t("Silver (612.36 g) - generally preferred") + '</option>' +
    '<option value="gold">' + _t("Gold (87.48 g)") + '</option></select></div>' +
    '<div class="card res" id="zr"></div>' +
    '<div class="muted" style="margin:8px 4px;line-height:1.6">' + _t("This is only an estimate. Zakat is due only after the wealth has been held for one lunar year (hawl). For a final ruling, please ask your Mufti / scholar.") + '</div>';
  $("#z_basis").value = sv.basis === "gold" ? "gold" : "silver";

  function num(id) {
    var v = parseFloat(String($("#z_" + id).value).replace(",", "."));
    return isFinite(v) && v > 0 ? v : 0;
  }
  function calc() {
    var v = { basis: $("#z_basis").value };
    var save = { basis: v.basis };
    F.forEach(function (f) { v[f[0]] = num(f[0]); save[f[0]] = $("#z_" + f[0]).value; });
    store.set("zk", save);
    var r = zakatCalc(v);
    var out = _t("Total wealth:") + " <b>" + fmt(r.total) + "</b><br>" + _t("After deducting debts:") + " <b>" + fmt(r.net) + "</b><br>";
    if (!r.ok) {
      out += _t("Enter the {metal} rate to calculate nisab.", { metal: v.basis === "gold" ? _t("gold") : _t("silver") });
    } else {
      out += _t("Nisab ({n}):", { n: v.basis === "gold" ? _t("87.48 g gold") : _t("612.36 g silver") }) + " <b>" + fmt(r.nisab) + "</b><br>";
      out += r.due ? _t("Zakat is due on you:") + " <b>" + fmt(r.zakat) + "</b> (2.5%)" : _t("Your wealth is below nisab, so Zakat is not due.");
    }
    $("#zr").innerHTML = out;
  }
  view.oninput = calc;
  view.onchange = calc;
  calc();
}

/* ---------------- QUIZ ---------------- */
var QUIZ_HING = [
  { q: "Islam ke kitne buniyadi arkan (pillars) hain?", o: ["3", "4", "5", "6"], a: 2, e: "Kalima, Namaz, Roza, Zakat aur Hajj: kul 5." },
  { q: "Quran mein kitni surahs hain?", o: ["99", "114", "120", "30"], a: 1, e: "Quran mein 114 surahs hain." },
  { q: "Quran ki sabse badi surah kaun si hai?", o: ["Al-Baqarah", "Aal-e-Imran", "An-Nisa", "Al-Maidah"], a: 0, e: "Surah Al-Baqarah (286 ayat)." },
  { q: "Quran ki sabse chhoti surah kaun si hai?", o: ["Al-Ikhlas", "Al-Kawthar", "Al-Asr", "An-Nas"], a: 1, e: "Surah Al-Kawthar sirf 3 ayat ki hai." },
  { q: "Quran mein kitne paare (Juz) hain?", o: ["20", "25", "30", "40"], a: 2, e: "Quran 30 paaron mein taqseem hai." },
  { q: "Sabse pehli wahi kis surah ki aayaton se shuru hui?", o: ["Al-Fatiha", "Al-Alaq", "Al-Muddaththir", "Al-Baqarah"], a: 1, e: "Ghar-e-Hira mein Surah Al-Alaq ki shuruati aayatein (Iqra) nazil huin." },
  { q: "Pehle Nabi kaun the?", o: ["Adam (A.S.)", "Nuh (A.S.)", "Ibrahim (A.S.)", "Musa (A.S.)"], a: 0, e: "Hazrat Adam (A.S.) pehle insaan aur pehle Nabi hain." },
  { q: "Aakhiri Nabi kaun hain?", o: ["Isa (A.S.)", "Musa (A.S.)", "Muhammad (S.A.W.)", "Ibrahim (A.S.)"], a: 2, e: "Hazrat Muhammad (S.A.W.) Khatam-un-Nabiyyin hain." },
  { q: "Ramadan Islamic calendar ka kaun sa mahina hai?", o: ["7wan", "8wan", "9wan", "10wan"], a: 2, e: "Ramadan Hijri calendar ka 9wan mahina hai." },
  { q: "Eid-ul-Fitr kis mahine ki pehli tareekh ko hoti hai?", o: ["Ramadan", "Shawwal", "Dhul Hijjah", "Muharram"], a: 1, e: "Ramadan ke baad 1 Shawwal ko." },
  { q: "Eid-ul-Adha kis mahine mein hoti hai?", o: ["Shawwal", "Rajab", "Dhul Hijjah", "Safar"], a: 2, e: "10 Dhul Hijjah ko." },
  { q: "Zakat aam taur par kitne percent hoti hai (maal par)?", o: ["1%", "2.5%", "5%", "10%"], a: 1, e: "Nisab tak pahunche maal par 2.5%." },
  { q: "Hajj kahan ada kiya jata hai?", o: ["Madinah", "Makkah", "Jerusalem", "Taif"], a: 1, e: "Makkah aur uske aas-paas (Mina, Arafat, Muzdalifah)." },
  { q: "Hijrat kahan se kahan hui?", o: ["Makkah se Madinah", "Madinah se Makkah", "Makkah se Taif", "Madinah se Basra"], a: 0, e: "Nabi (S.A.W.) ne Makkah se Madinah hijrat farmai." },
  { q: "Islam ke pehle Khalifa kaun the?", o: ["Umar (R.A.)", "Abu Bakr (R.A.)", "Usman (R.A.)", "Ali (R.A.)"], a: 1, e: "Hazrat Abu Bakr Siddiq (R.A.)." },
  { q: "Ayatul Kursi kis surah mein hai?", o: ["Al-Baqarah", "Aal-e-Imran", "An-Nisa", "Yaseen"], a: 0, e: "Surah Al-Baqarah, ayat 255." },
  { q: "Kaunsi surah Bismillah ke bina shuru hoti hai?", o: ["Al-Anfal", "At-Tawbah", "Yunus", "Hud"], a: 1, e: "Surah At-Tawbah (9)." },
  { q: "Jibreel (A.S.) kaun hain?", o: ["Ek Nabi", "Wahi lane wale farishte", "Ek Sahabi", "Pehle muazzin"], a: 1, e: "Jibreel (A.S.) woh farishte hain jo Allah ki wahi Nabiyon tak pahunchate the." },
  { q: "Laylatul Qadr kis mahine mein hai?", o: ["Rajab", "Shaban", "Ramadan", "Muharram"], a: 2, e: "Laylatul Qadr Ramadan ki raaton mein hai." },
  { q: "Nabi Muhammad (S.A.W.) ki walida ka naam kya tha?", o: ["Khadija", "Aamina", "Fatima", "Aisha"], a: 1, e: "Hazrat Aamina." },
  { q: "Nabi Ibrahim (A.S.) ko Quran mein kis laqab se pukara gaya?", o: ["Khalilullah", "Kaleemullah", "Ruhullah", "Safiyyullah"], a: 0, e: "Khalilullah (Allah ke dost). Quran 4:125." },
  { q: "Hijri calendar mein kitne mahine hote hain?", o: ["10", "11", "12", "13"], a: 2, e: "12 mahine." },
  { q: "Hijri saal ka pehla mahina kaun sa hai?", o: ["Ramadan", "Muharram", "Rajab", "Safar"], a: 1, e: "Muharram." },
  { q: "Jumma ki namaz kis din hoti hai?", o: ["Thursday", "Friday", "Saturday", "Sunday"], a: 1, e: "Jumma (Friday) ko." },
  { q: "Madinah pohnchkar Nabi (S.A.W.) ne shuru mein kaunsi masjid ki buniyad rakhi?", o: ["Masjid Quba", "Masjid-e-Nabawi", "Masjid Al-Aqsa", "Masjid Al-Haram"], a: 0, e: "Hijrat ke baad Quba mein Masjid Quba bani." },
  { q: "Quran Nabi (S.A.W.) par takreeban kitne saal mein nazil hua?", o: ["10", "23", "40", "63"], a: 1, e: "Takreeban 23 saal mein." }
];

var QUIZ = LANG === "hing" ? QUIZ_HING : QUIZ_EN;

function renderQuiz() {
  begin();
  var best = store.get("quizBest", 0);
  view.innerHTML = '<div class="card center"><h2>' + _t("Islamic Quiz") + '</h2>' +
    '<div class="muted">' + _t("10 questions · Best score: ") + best + '/10</div>' +
    '<button class="btn" id="qs" style="margin-top:14px">' + _t("Start") + '</button></div>';
  $("#qs").onclick = startQuiz;
}

function startQuiz() {
  begin();
  var qs = shuffle(QUIZ).slice(0, 10);
  var i = 0, score = 0;
  function show() {
    var q = qs[i];
    var opts = shuffle(q.o.map(function (t, k) { return { t: t, c: k === q.a }; }));
    view.innerHTML = '<div class="card"><div class="muted">' + _t("Question ") + (i + 1) + _t("/10 · Score ") + score + "</div>" +
      '<h3 style="margin:10px 0">' + esc(q.q) + "</h3>" +
      opts.map(function (o, k) { return '<button class="opt" data-k="' + k + '">' + esc(o.t) + "</button>"; }).join("") +
      '<div id="ex" class="muted" style="margin-top:8px"></div><div id="nx"></div></div>';
    var done = false;
    view.onclick = function (e) {
      var b = e.target.closest(".opt");
      if (!b || done) return;
      done = true;
      var pick = Number(b.getAttribute("data-k"));
      var all = view.querySelectorAll(".opt");
      for (var k = 0; k < all.length; k++) {
        if (opts[k].c) all[k].classList.add("ok");
      }
      if (opts[pick].c) { score++; } else { b.classList.add("bad"); }
      $("#ex").textContent = (opts[pick].c ? _t("✓ Correct! ") : _t("✗ Wrong. ")) + q.e;
      $("#nx").innerHTML = '<button class="btn" id="nb" style="margin-top:10px">' + (i === 9 ? _t("See result") : _t("Next question →")) + "</button>";
      $("#nb").onclick = function () { i++; if (i < 10) show(); else finish(); };
    };
  }
  function finish() {
    var best = store.get("quizBest", 0);
    var nb = score > best;
    if (nb) store.set("quizBest", score);
    view.onclick = null;
    view.innerHTML = '<div class="card center"><h2>' + _t("Score: ") + score + "/10</h2>" +
      '<div class="muted">' + (nb ? _t("New best score! 🎉") : _t("Best score: ") + best + "/10") + "</div>" +
      '<div class="bar" style="justify-content:center;margin-top:14px"><button class="btn" id="again">' + _t("Play again") + '</button>' +
      '<button class="btn alt" id="hm">' + _t("Home") + '</button></div></div>';
    $("#again").onclick = startQuiz;
    $("#hm").onclick = function () { go("home"); };
  }
  show();
}

/* ---------------- ARABIC HELPERS ---------------- */
var AUDHU = "أَعُوذُ بِٱللَّهِ مِنَ ٱلشَّيْطَٰنِ ٱلرَّجِيمِ";
var AUDHU_PLAIN = "أَعُوذُ بِاللَّهِ مِنَ الشَّيْطَانِ الرَّجِيمِ";
var BISM = "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ";
function normAr(s) {
  return String(s).replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "").replace(/\u0671/g, "\u0627");
}
/* API har surah (1 aur 9 ke ilawa) ki pehli aayat ke aage Bismillah jod deti hai. Use alag karo. */
function stripBism(text) {
  var w = String(text).trim().split(/\s+/);
  if (w.length > 4 && normAr(w.slice(0, 4).join(" ")) === normAr(BISM)) return w.slice(4).join(" ");
  return text;
}
function aiVerse(sn, s, a, ar, tr) {
  return "Quran, Surah " + sn + " (" + s + ":" + a + "): explain the meaning and tafseer of this verse in simple " + AI_LANG[LANG] +
    ", and relate it to daily life. Cite a mufassir only if you are sure.\n" + (ar ? ar + "\n" : "") + "Translation: " + tr;
}
function askAI(text) {
  store.set("pendingPrompt", text);
  go("chat");
}
/* ---------------- AYAH IMAGE (WhatsApp share) ---------------- */
async function shareAyahImage(ref, ar, tr) {
  try {
    var W = 1080, H = 1080;
    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var g = cv.getContext("2d");
    var grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "#0b3d2e"); grad.addColorStop(1, "#06241c");
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    g.strokeStyle = "#d4af37"; g.lineWidth = 6;
    g.strokeRect(30, 30, W - 60, H - 60);
    function wrap(text, font, maxW, lineH, startY) {
      g.font = font; g.textAlign = "center"; g.fillStyle = "#f4e9c9";
      var words = String(text || "").split(" "), line = "", y = startY, lines = [];
      for (var i = 0; i < words.length; i++) {
        var test = line + words[i] + " ";
        if (g.measureText(test).width > maxW && line) { lines.push(line); line = words[i] + " "; }
        else line = test;
      }
      lines.push(line);
      lines.forEach(function (l) { g.fillText(l.trim(), W / 2, y); y += lineH; });
      return y;
    }
    var y = wrap(ar, "42px 'Scheherazade New','Noto Naskh Arabic',serif", W - 140, 62, 260);
    y += 30;
    y = wrap(tr, "26px sans-serif", W - 160, 38, y);
    g.font = "24px sans-serif"; g.fillStyle = "#d4af37"; g.textAlign = "center";
    g.fillText(ref, W / 2, H - 90);
    g.font = "20px sans-serif"; g.fillStyle = "#8fae9e";
    g.fillText("Noor – Islam AI", W / 2, H - 50);
    cv.toBlob(async function (blob) {
      if (!blob) { toast(_t("Image could not be made.")); return; }
      var file;
      try { file = new File([blob], "ayah.png", { type: "image/png" }); } catch (e0) { file = null; }
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: ref }); return; } catch (e) {}
      }
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url; a.download = "noor-" + String(ref).replace(/[^a-z0-9]/gi, "_") + ".png";
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      toast(_t("Image saved ✓ — share it on WhatsApp"));
    }, "image/png");
  } catch (e) { toast(_t("Image could not be made.")); }
}
function bmList() { return store.get("bookmarks", []); }
function bmToggle(it) {
  var l = bmList(), id = it.s + ":" + it.a, at = -1;
  for (var i = 0; i < l.length; i++) if (l[i].id === id) at = i;
  if (at >= 0) { l.splice(at, 1); store.set("bookmarks", l); toast(_t("Bookmark removed")); return false; }
  if (l.length >= 200) { toast(_t("Bookmarks are full (max 200)")); return false; }
  l.unshift({ id: id, s: it.s, sn: it.sn, a: it.a, ar: String(it.ar || "").slice(0, 1500), tr: String(it.tr || "").slice(0, 1500) });
  store.set("bookmarks", l);
  track("bookmark", { section: "bookmarks", topic: it.sn + " " + id });
  toast(_t("Bookmarked ⭐"));
  return true;
}
function itemsHtml(items) {
  return items.map(function (it, i) {
    return '<div class="ayah"><div class="ayh"><span class="tag">' + esc(it.sn) + " " + it.s + ":" + it.a + "</span>" +
      '<div class="btns"><button class="pbtn" data-bk="' + i + '">⭐</button><button class="pbtn" data-ai="' + i + '">🤖</button>' +
      '<button class="pbtn" data-im="' + i + '">📷</button><button class="pbtn" data-op="' + i + '">📖</button></div></div>' +
      (it.ar ? '<div class="ar sm">' + esc(it.ar) + "</div>" : "") +
      '<div class="tr">' + esc(it.tr) + "</div></div>";
  }).join("");
}

/* ---------------- HADITH ---------------- */
var HBOOKS = [["bukhari", "Sahih Bukhari", 7000], ["muslim", "Sahih Muslim", 3000], ["abudawud", "Sunan Abu Dawud", 5000],
  ["tirmidhi", "Jami at-Tirmidhi", 3900], ["nasai", "Sunan an-Nasa'i", 5700], ["ibnmajah", "Sunan Ibn Majah", 4300]];
var HBASE = ["https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1", "https://raw.githubusercontent.com/fawazahmed0/hadith-api/1"];

async function fetchHadith(lang, book, n) {
  var lastErr = null;
  for (var i = 0; i < HBASE.length; i++) {
    try {
      var r = await fetch(HBASE[i] + "/editions/" + lang + "-" + book + "/" + n + ".json");
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("HTTP " + r.status);
      var j = await r.json();
      var h = j && j.hadiths ? j.hadiths[0] : j;
      if (!h || !h.text) return null;
      return { text: String(h.text), grades: Array.isArray(h.grades) ? h.grades : [] };
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("fail");
}

function renderHadith() {
  var my = begin();
  var hs = Object.assign({ book: "bukhari", lang: "eng", n: 1 }, store.get("hlast", {}));
  view.innerHTML =
    '<div class="card"><b>' + _t("Hadith") + '</b><div class="muted" style="margin:4px 0 8px">' + _t("Choose a book and hadith number. Arabic is shown with a translation and (where available) the grading.") + '</div>' +
    '<select id="hbk" class="inp">' + optsHtml(HBOOKS.map(function (b) { return [b[0], b[1]]; }), hs.book) + "</select>" +
    '<div class="bar"><select id="hlg" class="inp sm">' + optsHtml([["eng", "English"], ["urd", "Urdu"]], hs.lang) + "</select>" +
    '<input id="hno" class="inp sm" type="number" inputmode="numeric" min="1" value="' + esc(hs.n) + '"></div>' +
    '<div class="bar"><button class="btn grow" id="hgo">' + _t("Show") + '</button><button class="btn alt" id="hrn">' + _t("🎲 Random") + '</button>' +
    '<button class="btn alt" id="hdy">' + _t("Today's") + '</button></div></div>' +
    '<div id="hres"></div>' +
    '<div class="muted" style="margin:8px 4px;line-height:1.6">' + _t("Hadith data comes from a free open-source database (internet required). ") +
    _t("For the grading (Sahih / Hasan / Da'if) and the full chain of narrators, please confirm with a reliable book or scholar.") + "</div>";

  function maxOf(book) {
    for (var i = 0; i < HBOOKS.length; i++) if (HBOOKS[i][0] === book) return HBOOKS[i][2];
    return 3000;
  }
  function nameOf(book) {
    for (var i = 0; i < HBOOKS.length; i++) if (HBOOKS[i][0] === book) return HBOOKS[i][1];
    return book;
  }
  async function show(n) {
    n = Math.max(1, Math.floor(Number(n)) || 1);
    var book = $("#hbk").value, lang = $("#hlg").value;
    $("#hno").value = n;
    store.set("hlast", { book: book, lang: lang, n: n });
    track("query", { section: "hadith", topic: nameOf(book) + " #" + n });
    $("#hres").innerHTML = '<div class="card muted">' + _t("Loading...") + '</div>';
    try {
      var rs = await Promise.all([fetchHadith(lang, book, n), fetchHadith("ara", book, n).catch(function () { return null; })]);
      if (my !== token) return;
      var t = rs[0], a = rs[1];
      if (!t && !a) { $("#hres").innerHTML = '<div class="card">' + _t("No hadith found with this number. Try another number.") + '</div>'; return; }
      var grades = (t ? t.grades : []).concat(a ? a.grades : []);
      var seen = {};
      var gh = grades.filter(function (g) {
        var k = (g.name || "") + "|" + (g.grade || "");
        if (seen[k] || !g.grade) return false;
        seen[k] = true;
        return true;
      }).map(function (g) { return '<span class="tag">' + esc(g.grade) + (g.name ? " · " + esc(g.name) : "") + "</span> "; }).join("");
      $("#hres").innerHTML =
        '<div class="ayah"><b>' + esc(nameOf(book)) + " #" + n + "</b><div style='margin-top:6px'>" + gh + "</div>" +
        (a ? '<div class="ar sm">' + esc(a.text) + "</div>" : "") +
        (t ? '<div class="tr' + (lang === "urd" ? " urdu" : "") + '">' + esc(t.text) + "</div>" : "") +
        '<div class="bar" style="margin-top:10px"><button class="btn alt" id="hpv">' + _t("← Previous") + '</button>' +
        '<button class="btn grow" id="hai">' + _t("🤖 Explain with AI") + '</button><button class="btn alt" id="hnx">' + _t("Next →") + '</button></div></div>';
      $("#hpv").onclick = function () { show(n - 1); };
      $("#hnx").onclick = function () { show(n + 1); };
      $("#hai").onclick = function () {
        askAI("Hadith (" + nameOf(book) + " #" + n + "): explain the meaning and the lesson of this hadith in simple " + AI_LANG[LANG] +
          ". About its grading, say only what is written above.\n" + (a ? a.text + "\n" : "") + (t ? t.text : ""));
      };
    } catch (e) {
      if (my !== token) return;
      $("#hres").innerHTML = '<div class="card">' + _t("Could not load. Check your internet. ") + '<button class="btn" id="hrt">' + _t("Retry") + '</button></div>';
      $("#hrt").onclick = function () { show(n); };
    }
  }
  $("#hgo").onclick = function () { show(Number($("#hno").value)); };
  $("#hrn").onclick = function () { show(Math.floor(Math.random() * maxOf($("#hbk").value)) + 1); };
  $("#hdy").onclick = function () {
    $("#hbk").value = "bukhari";
    show(Math.floor(Date.now() / 86400000) % 7000 + 1);
  };
}

/* ---------------- AAYAT DHOONDO ---------------- */
var TOPICS = [
  [_t("Patience"), ["2:153", "2:155", "3:200", "39:10", "94:5", "94:6"]],
  [_t("Worry & Peace"), ["13:28", "2:286", "94:5", "94:6", "65:2", "65:3"]],
  [_t("Trust in Allah"), ["3:159", "65:3", "9:129", "3:173"]],
  [_t("Gratitude"), ["2:152", "14:7", "2:172", "31:12"]],
  [_t("Forgiveness & Repentance"), ["39:53", "3:135", "66:8", "4:110", "25:70"]],
  [_t("Provision"), ["11:6", "51:58", "62:10", "67:15", "65:3"]],
  [_t("Dua"), ["2:186", "40:60", "7:55"]],
  [_t("Parents"), ["17:23", "17:24", "31:14", "46:15"]],
  [_t("Knowledge"), ["20:114", "39:9", "58:11", "35:28"]],
  [_t("Death & Hereafter"), ["3:185", "21:35", "57:20"]],
  [_t("God-consciousness (Taqwa)"), ["3:102", "49:13", "2:197"]],
  [_t("Justice & Character"), ["16:90", "4:135", "5:8"]]
];

function renderSearch() {
  var my = begin();
  var tr0 = store.get("tr", "ur.jalandhry");
  var items = [];
  view.innerHTML =
    '<div class="card"><b>' + _t("Find Verses") + '</b>' +
    "<label>" + _t("Translation") + "</label>" +
    '<select id="stt" class="inp">' + optsHtml([["ur.jalandhry", "Urdu"], ["hi.hindi", "Hindi"], ["en.sahih", "English"], ["ta.tamil", "Tamil"]], tr0) + "</select>" +
    '<div class="muted" style="margin:6px 0">' + _t("Choose a topic:") + '</div><div id="tps">' +
    TOPICS.map(function (t, i) { return '<button class="chip" data-tp="' + i + '">' + esc(t[0]) + "</button>"; }).join("") +
    "</div>" +
    '<div class="muted" style="margin:10px 0 4px">' + _t("Or type a keyword (in the language of the translation chosen above):") + '</div>' +
    '<div class="bar"><input id="sq" class="inp sm" placeholder="' + _t("e.g. patience") + '"><button class="btn" id="sgo">' + _t("Search") + '</button></div></div>' +
    '<div id="sres"></div>' +
    '<div class="muted" style="margin:8px 4px;line-height:1.6">' + _t("Topic verses are hand-picked. Keyword search matches the words of the translation (not the meaning). To ask by meaning, use 🤖 AI Chat.") + '</div>';

  $("#stt").onchange = function () { store.set("tr", this.value); };

  function show(list, head) {
    items = list;
    $("#sres").innerHTML = (head ? '<div class="muted" style="margin:8px 4px">' + esc(head) + "</div>" : "") + itemsHtml(list);
  }
  async function topic(i) {
    var t = TOPICS[i], tr = $("#stt").value;
    track("query", { section: "search", topic: "topic: " + t[0] });
    $("#sres").innerHTML = '<div class="card muted">' + _t("Loading...") + '</div>';
    var rs = await Promise.all(t[1].map(function (r) {
      return getJSON("https://api.alquran.cloud/v1/ayah/" + r + "/editions/quran-uthmani," + tr, "ay_" + r + "_" + tr)
        .catch(function () { return null; });
    }));
    if (my !== token) return;
    var list = [];
    rs.forEach(function (j) {
      if (!j || !Array.isArray(j.data)) return;
      var a = j.data.filter(function (e) { return e.edition.identifier === "quran-uthmani"; })[0];
      var b = j.data.filter(function (e) { return e.edition.identifier === tr; })[0];
      if (!a || !b) return;
      list.push({
        s: a.surah.number, sn: a.surah.englishName, a: a.numberInSurah,
        ar: (a.numberInSurah === 1 && a.surah.number !== 1) ? stripBism(a.text) : a.text, tr: b.text
      });
    });
    if (!list.length) { $("#sres").innerHTML = '<div class="card">' + _t("Could not load. Check your internet.") + '</div>'; return; }
    show(list, t[0] + ": " + list.length + " " + _t("verses"));
  }
  async function kw() {
    var q = $("#sq").value.trim();
    if (!q) return;
    var tr = $("#stt").value;
    track("query", { section: "search", topic: "keyword", queryText: q });
    $("#sres").innerHTML = '<div class="card muted">' + _t("Searching...") + '</div>';
    try {
      var r = await fetch("https://api.alquran.cloud/v1/search/" + encodeURIComponent(q) + "/all/" + tr);
      var j = null;
      try { j = await r.json(); } catch (e0) {}
      if (my !== token) return;
      var m = j && j.data && j.data.matches;
      if (!m || !m.length) { $("#sres").innerHTML = '<div class="card">' + _t("Nothing found. Try another word or change the translation language.") + '</div>'; return; }
      var list = m.slice(0, 40).map(function (x) {
        return { s: x.surah.number, sn: x.surah.englishName, a: x.numberInSurah, ar: "", tr: x.text };
      });
      show(list, m.length + " " + _t("results") + (m.length > 40 ? " " + _t("(showing first 40)") : ""));
    } catch (e) {
      if (my !== token) return;
      $("#sres").innerHTML = '<div class="card">' + _t("Search failed. Check your internet.") + '</div>';
    }
  }
  $("#sgo").onclick = kw;
  $("#sq").onkeydown = function (e) { if (e.key === "Enter") kw(); };
  view.onclick = function (e) {
    var tp = e.target.closest("[data-tp]");
    if (tp) { topic(Number(tp.getAttribute("data-tp"))); return; }
    var op = e.target.closest("[data-op]");
    if (op) { var it = items[Number(op.getAttribute("data-op"))]; if (it) openSurah(it.s, it.a); return; }
    var bk = e.target.closest("[data-bk]");
    if (bk) { var it2 = items[Number(bk.getAttribute("data-bk"))]; if (it2) bmToggle(it2); return; }
    var im = e.target.closest("[data-im]");
    if (im) {
      var di = items[Number(im.getAttribute("data-im"))];
      if (di) shareAyahImage(di.sn + " " + di.s + ":" + di.a, di.ar, di.tr);
      return;
    }
    var ai = e.target.closest("[data-ai]");
    if (ai) {
      var d = items[Number(ai.getAttribute("data-ai"))];
      if (d) askAI(aiVerse(d.sn, d.s, d.a, d.ar, d.tr));
    }
  };
}

/* ---------------- AI CHAT (backend proxy: koi API key phone/HTML mein nahi) ---------------- */
var aiCall = httpsCallable(functions, "aiChat");

function md(s) {
  return esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/^\s*[-*] /gm, "• ").replace(/\n/g, "<br>");
}
function aiErrText(e) {
  var c = (e && e.code) || "";
  if (c === "functions/resource-exhausted") return _t("Hourly limit reached. Please try again later.");
  if (c === "functions/permission-denied") return _t("This account does not have AI access.");
  if (c === "functions/unauthenticated") return _t("Please log in again.");
  if (c === "functions/not-found" || c === "functions/unavailable") return _t("The AI server is not available right now (is the Cloud Function deployed? Is the internet OK?).");
  if (c === "functions/invalid-argument") return (e.message || _t("The question was not valid."));
  return _t("No answer from AI (") + (c || (e && e.message) || "error") + ")";
}
async function callAI(chat) {
  var hist = chat.slice(-14).map(function (m) { return { r: m.r === "user" ? "user" : "ai", t: String(m.t).slice(0, 2000) }; });
  while (hist.length && hist[0].r !== "user") hist.shift();
  var res = await aiCall({ messages: hist });
  var t = res && res.data && res.data.text;
  if (!t) throw new Error(_t("AI returned an empty answer, please try again"));
  return String(t);
}

function renderChat() {
  var my = begin();
  var chat = store.get("chat", []);
  var busy = false;
  var samples = [_t("What does the Quran say about patience?"), _t("What are the obligatory acts of wudu?"), _t("On whom is Zakat obligatory?")];
  view.innerHTML =
    '<div id="msgs"></div><div id="cerr"></div>' +
    '<div class="chatbar"><textarea id="ci" class="inp" rows="2" maxlength="1500" placeholder="' + _t("Type your question...") + '"></textarea><button class="btn" id="cs">➤</button></div>' +
    '<div class="bar"><button class="btn alt" id="cc">' + _t("Clear chat") + '</button></div>' +
    '<div class="muted" style="margin:8px 4px;line-height:1.6">' + _t("AI can make mistakes. Verify verses and hadith in the Quran / Hadith tabs, and ask a Mufti for religious rulings. ") +
    _t("Your questions are sent to the AI service.") + "</div>";

  function paint() {
    var box = $("#msgs");
    if (!chat.length) {
      box.innerHTML = '<div class="card center"><div class="muted">' + _t("Ask anything: Quran, Hadith, prayer, fasting, zakat...") + '</div><div style="margin-top:8px">' +
        samples.map(function (s, i) { return '<button class="chip" data-q="' + i + '">' + esc(s) + "</button>"; }).join("") + "</div></div>";
      return;
    }
    box.innerHTML = chat.map(function (m) { return '<div class="msg ' + m.r + '" dir="auto">' + md(m.t) + "</div>"; }).join("");
  }
  function toBottom() { window.scrollTo(0, document.body.scrollHeight); }

  async function send(text) {
    text = String(text || "").trim().slice(0, 1500);
    if (!text || busy) return;
    busy = true;
    $("#cerr").innerHTML = "";
    $("#ci").value = "";
    track("query", { section: "chat", topic: "ai_question", queryText: text });
    chat.push({ r: "user", t: text });
    paint();
    var ty = document.createElement("div");
    ty.className = "msg ai";
    ty.textContent = _t("Thinking...");
    $("#msgs").appendChild(ty);
    toBottom();
    try {
      var reply = await callAI(chat);
      chat.push({ r: "ai", t: reply });
      store.set("chat", chat.slice(-40));
    } catch (e) {
      chat.pop();
      if (my !== token) return;
      $("#ci").value = text;
      $("#cerr").innerHTML = '<div class="card" style="border:1px solid #d06060">❌ ' + esc(aiErrText(e)) +
        '<br><span class="muted">' + _t("Your question has been put back in the box.") + '</span></div>';
    }
    if (my !== token) return;
    busy = false;
    paint();
    toBottom();
  }

  $("#cs").onclick = function () { send($("#ci").value); };
  $("#cc").onclick = function () {
    if (!chat.length) return;
    if (window.confirm(_t("Delete the whole chat?"))) { chat = []; store.set("chat", []); paint(); }
  };
  view.onclick = function (e) {
    var q = e.target.closest("[data-q]");
    if (q) send(samples[Number(q.getAttribute("data-q"))]);
  };
  paint();
  var pend = store.get("pendingPrompt", null);
  if (pend) {
    store.set("pendingPrompt", null);
    send(pend);
  }
}

/* ---------------- BOOKMARKS ---------------- */
function renderBookmarks() {
  begin();
  var l = bmList();
  view.innerHTML = '<div class="card center"><h2>' + _t("⭐ Bookmarks") + '</h2><div class="muted">' + _t("Saved only on this phone, with your account.") + '</div></div>' +
    (l.length ? l.map(function (it, i) {
      return '<div class="ayah"><div class="ayh"><span class="tag">' + esc(it.sn) + " " + esc(it.s) + ":" + esc(it.a) + "</span>" +
        '<div class="btns"><button class="pbtn" data-ai="' + i + '">🤖</button><button class="pbtn" data-im="' + i + '">📷</button>' +
        '<button class="pbtn" data-op="' + i + '">📖</button><button class="pbtn" data-rm="' + i + '">✕</button></div></div>' +
        (it.ar ? '<div class="ar sm">' + esc(it.ar) + "</div>" : "") + '<div class="tr">' + esc(it.tr) + "</div></div>";
    }).join("") : '<div class="card muted center">' + _t("No bookmarks yet. Tap ⭐ in Quran or Find Verses.") + '</div>');
  view.onclick = function (e) {
    var rm = e.target.closest("[data-rm]");
    if (rm) {
      var cur = bmList(); cur.splice(Number(rm.getAttribute("data-rm")), 1); store.set("bookmarks", cur);
      renderBookmarks();
      return;
    }
    var op = e.target.closest("[data-op]");
    if (op) { var it = l[Number(op.getAttribute("data-op"))]; if (it) openSurah(it.s, it.a); return; }
    var im = e.target.closest("[data-im]");
    if (im) {
      var di = l[Number(im.getAttribute("data-im"))];
      if (di) shareAyahImage(di.sn + " " + di.s + ":" + di.a, di.ar, di.tr);
      return;
    }
    var ai = e.target.closest("[data-ai]");
    if (ai) {
      var d = l[Number(ai.getAttribute("data-ai"))];
      if (d) askAI(aiVerse(d.sn, d.s, d.a, d.ar, d.tr));
    }
  };
}

/* ---------------- MERI HISTORY (sirf apni) ---------------- */
var EV_ICON = { login: "🔑", logout: "🚪", section_view: "👁", query: "🔎", bookmark: "⭐" };
async function renderHistory() {
  var my = begin();
  view.innerHTML = '<div class="card center"><h2>' + _t("🕘 My History") + '</h2><div class="muted">' + _t("Your own recent activity (visible only to you).") + '</div></div><div id="hh" class="muted center">' + _t("Loading...") + '</div>';
  try {
    var rows = await loadMyHistory(100);
    if (my !== token) return;
    $("#hh").className = "";
    $("#hh").innerHTML = rows.length ? '<div class="card">' + rows.map(function (r) {
      return '<div class="hrow"><span>' + (EV_ICON[r.eventType] || "•") + " " + esc(r.eventType) +
        (r.section ? " · " + esc(r.section) : "") + (r.topic ? " · " + esc(r.topic) : "") +
        (r.queryText ? '<br><span class="muted">' + esc(r.queryText) + "</span>" : "") + '</span><span class="muted">' +
        (r.ts ? esc(r.ts.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })) : "—") + "</span></div>";
    }).join("") + "</div>" : '<div class="card muted center">' + _t("No activity yet.") + '</div>';
  } catch (e) {
    if (my !== token) return;
    var code = e && e.code ? e.code : "";
    $("#hh").innerHTML = '<div class="card">❌ ' + _t("Could not load history (") + esc(code || (e && e.message) || "error") + ")" +
      (code.indexOf("failed-precondition") !== -1 ? "<br>" + _t("A Firestore index is missing. Create it in the Firebase console (collection activityLogs: uid ascending, ts descending).") : "") + "</div>";
  }
}

/* ---------------- ADMIN (sirf owner) ---------------- */
function renderAdmin() {
  begin();
  if (!isOwner(curUser)) {
    view.innerHTML = '<div class="card center">' + _t("⛔ Access blocked. This section is for the owner only.") + '</div>';
    return;
  }
  view.innerHTML = '<div id="admroot"></div>';
  import("./admin.js").then(function (m) {
    if (!isOwner(curUser) || !$("#admroot")) return;
  cleanup = m.mountAdmin($("#admroot"), curUser); nxMountAdmin();
  }).catch(function (e) {
    view.innerHTML = '<div class="card">' + _t("Could not load Admin: ") + esc(e && e.message) + "</div>";
  });
}

  /* ---------------- NX: SCORE + PROFILE (Step 4, Part 2) ---------------- */
  var NX_PRAYERS = ["Fajr", "Zuhr", "Asr", "Maghrib", "Isha"];
  function nxP2(n) { return (n < 10 ? "0" : "") + n; }
  function nxYmd(dt) {
    dt = dt || new Date();
    return dt.getFullYear() + "-" + nxP2(dt.getMonth() + 1) + "-" + nxP2(dt.getDate());
  }
  function nxNum(v, max) {
    v = Number(v);
    if (!isFinite(v) || v < 0) return 0;
    return Math.min(Math.floor(v), max);
  }
  function nxPoints(x) {
    if (!x) return 0;
    var n = 0, i;
    if (Array.isArray(x.p)) for (i = 0; i < 5; i++) if (x.p[i]) n++;
    return n * 10 + nxNum(x.quran, 10) * 5 +
      Math.min(Math.floor(nxNum(x.tasbeeh, 100000) / 33) * 2, 30) +
      Math.min(nxNum(x.dua, 1000) * 3, 15);
  }
  function nxDay(d, k) {
    var x = d.days[k];
    if (!x || typeof x !== "object") x = d.days[k] = {};
    x.tasbeeh = nxNum(x.tasbeeh, 100000);
    x.quran = nxNum(x.quran, 20000);
    x.dua = nxNum(x.dua, 1000);
    if (!Array.isArray(x.p) || x.p.length !== 5) x.p = [0, 0, 0, 0, 0];
    return x;
  }
  function nxKey() { return "nx_score_" + (curUser ? curUser.uid : "x"); }
  function nxLoad() {
    var d = store.get(nxKey(), null);
    if (!d || typeof d !== "object") d = {};
    if (!d.days || typeof d.days !== "object") d.days = {};
    d.base = nxNum(d.base, 100000000);
    var ks = Object.keys(d.days).sort();
    while (ks.length > 120) {
      var o = ks.shift();
      d.base += nxPoints(d.days[o]);
      delete d.days[o];
    }
    return d;
  }
  function nxSave(d) { store.set(nxKey(), d); nxSchedule(); }
  function nxTotal(d) {
    var t = d.base;
    Object.keys(d.days).forEach(function (k) { t += nxPoints(d.days[k]); });
    return t;
  }
  function nxStreak(d) {
    var s = 0, dt = new Date(), i;
    if (nxPoints(d.days[nxYmd(dt)]) === 0) dt.setDate(dt.getDate() - 1);
    for (i = 0; i < 400; i++) {
      if (nxPoints(d.days[nxYmd(dt)]) > 0) { s++; dt.setDate(dt.getDate() - 1); } else break;
    }
    return s;
  }
  function nxAdd(kind, n) {
    try {
      if (!curUser) return;
      var d = nxLoad(), x = nxDay(d, nxYmd());
      x[kind] = (x[kind] || 0) + (n || 1);
      nxSave(d);
    } catch (e) {}
  }
  function nxQuranOnce(n) {
    try {
      if (!curUser) return;
      var d = nxLoad(), x = nxDay(d, nxYmd());
      if (!Array.isArray(x.qs)) x.qs = [];
      if (x.qs.indexOf(n) !== -1) return;
      x.qs.push(n);
      x.quran = (x.quran || 0) + 1;
      nxSave(d);
    } catch (e) {}
  }
  function nxOnGo(name) {
    if (name === "duas") nxAdd("dua", 1); if (name === "profile") nxPullProfile();
  }
  if (typeof openSurah === "function") {
    var nxOS = openSurah;
    openSurah = function (n) { nxQuranOnce(n); return nxOS.apply(this, arguments); };
  }

  function renderScore() {
    begin();
    var d = nxLoad(), day = nxDay(d, nxYmd());
    var pts = nxPoints(day), left = [], i;
    for (i = 0; i < 5; i++) if (!day.p[i]) left.push(_t("{p} prayer", { p: _t(NX_PRAYERS[i]) }));
    if (!day.quran) left.push(_t("Quran"));
    if (day.tasbeeh < 33) left.push(_t("Tasbeeh (33)"));
    if (!day.dua) left.push(_t("Dua"));
    var chips = NX_PRAYERS.map(function (n, i) {
      return '<button class="chip' + (day.p[i] ? " on" : "") + '" data-p="' + i + '">' + (day.p[i] ? "✅ " : "⬜ ") + _t(n) + "</button>";
    }).join("");
    var rows = "";
    for (i = 6; i >= 0; i--) {
      var dt = new Date();
      dt.setDate(dt.getDate() - i);
      var kk = nxYmd(dt), pp = nxPoints(d.days[kk]);
      rows += '<div style="display:flex;align-items:center;gap:8px;margin:6px 0"><span class="muted" style="width:52px">' + kk.slice(5) +
        '</span><div style="flex:1;background:#1c2b24;border-radius:6px;height:10px"><div style="width:' +
        Math.min(100, Math.round(pp / 145 * 100)) + '%;background:#d4af37;height:10px;border-radius:6px"></div></div><b style="width:34px;text-align:right">' + pp + "</b></div>";
    }
    view.innerHTML = '<div id="nxs">' +
      '<div class="card center"><div class="muted">' + _t("Today's points") + '</div>' +
      '<div style="font-size:40px;font-weight:700;color:#d4af37">' + pts + "</div>" +
      '<div class="muted">' + _t("🏆 Total ") + nxTotal(d) + " · " + _t("🔥 Streak ") + nxStreak(d) + " " + _t("days") + "</div></div>" +
      '<div class="card"><b>' + _t("Today's Prayers") + '</b><div class="bar" style="flex-wrap:wrap;margin-top:8px">' + chips + "</div></div>" +
      '<div class="card"><b>' + _t("Today's tally") + '</b><div style="margin-top:8px;line-height:2">' +
      _t("📿 Tasbeeh: ") + "<b>" + day.tasbeeh + "</b> " + _t("(2 points per 33)") + "<br>" +
      _t("📖 Quran: ") + '<b>' + day.quran + '</b> <button class="chip" data-q="-1">−</button> <button class="chip" data-q="1">+</button> ' + _t("(5 points per surah or page)") + '<br>' +
      _t("🤲 Dua: ") + "<b>" + day.dua + "</b> " + _t("(3 points per dua opened)") + "</div></div>" +
      '<div class="card"><b>' + _t("Still to do today") + '</b><div class="muted" style="margin-top:6px;line-height:1.7">' +
      (left.length ? esc(left.join(", ")) : _t("Alhamdulillah, all done for today ✅")) + "</div></div>" +
      '<div class="card"><b>' + _t("Last 7 days") + '</b>' + rows + "</div>" +
      '<div class="card muted" style="line-height:1.7;font-size:12px">' + _t("Points: Prayer 10 each · Quran 5 (max 10) · Tasbeeh 2 per 33 (max 30) · Dua 3 (max 15).") + '</div></div>';
    $("#nxs").onclick = function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      var d2 = nxLoad(), x = nxDay(d2, nxYmd());
      if (b.hasAttribute("data-p")) {
        var i2 = Number(b.getAttribute("data-p"));
        x.p[i2] = x.p[i2] ? 0 : 1;
      } else if (b.hasAttribute("data-q")) {
        x.quran = nxNum(x.quran + Number(b.getAttribute("data-q")), 20000);
      } else return;
      nxSave(d2);
      renderScore();
    };
  }

  function nxPKey() { return "nx_prof_" + (curUser ? curUser.uid : "x"); }
  function nxProf() {
    var p = store.get(nxPKey(), null);
    return p && typeof p === "object" ? p : {};
  }
  function nxAvatar(u, p) {
    var src = p.photo || u.photoURL;
    if (src) return '<img class="avatar" alt="" referrerpolicy="no-referrer" src="' + esc(src) + '">';
    return '<div class="avatar ph">' + esc((p.nick || u.displayName || u.email || "?").charAt(0).toUpperCase()) + "</div>";
  }
  function nxPhoto(file, cb) {
    var r = new FileReader();
    r.onload = function () {
      var im = new Image();
      im.onload = function () {
        var s = Math.min(im.width, im.height), c = document.createElement("canvas");
        c.width = 128;
        c.height = 128;
        c.getContext("2d").drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, 0, 0, 128, 128);
        cb(c.toDataURL("image/jpeg", 0.7));
      };
      im.onerror = function () { cb(null); };
      im.src = r.result;
    };
    r.onerror = function () { cb(null); };
    r.readAsDataURL(file);
  }

  function renderProfileNx() {
    begin();
    var u = curUser, owner = isOwner(u), p = nxProf(), d = nxLoad(), tmp;
    view.innerHTML =
      '<div class="card center"><div id="nxav">' + nxAvatar(u, p) + "</div>" +
      "<h2>" + esc(p.nick || u.displayName || "—") + "</h2>" +
      (p.real ? '<div class="muted">' + esc(p.real) + "</div>" : "") +
      '<div class="muted">' + esc(u.email || "") + "</div>" +
      (owner ? '<div style="margin-top:8px"><span class="tag">🛡️ ' + _t("Owner") + '</span></div>' : "") +
      '<div style="margin-top:10px">🏆 ' + nxTotal(d) + " " + _t("points · 🔥 ") + nxStreak(d) + " " + _t("days") + "</div>" +
      '<div class="bar" style="justify-content:center;margin-top:10px"><button class="btn alt" id="nxgo">' + _t("View my score") + '</button></div></div>' +
      '<div class="card"><b>' + _t("Edit profile") + '</b>' +
      '<input id="nxn" class="inp" maxlength="30" placeholder="' + _t("Nickname") + '" value="' + esc(p.nick || "") + '" style="margin-top:8px">' +
      '<input id="nxr" class="inp" maxlength="60" placeholder="' + _t("Real name (optional)") + '" value="' + esc(p.real || "") + '" style="margin-top:8px">' +
      '<input id="nxf" type="file" accept="image/*" style="margin-top:8px;width:100%">' +
      '<div class="bar" style="margin-top:10px"><button class="btn" id="nxsv">' + _t("💾 Save") + '</button><button class="btn alt" id="nxrm">' + _t("↩ Default photo") + '</button></div></div>' +
      (owner ? '<div class="card"><b>' + _t("Your UID") + '</b><div class="uid">' + esc(u.uid) + '</div><div class="bar"><button class="btn alt" id="cu">' + _t("Copy UID") + '</button></div></div>' : "") +
      '<div class="card"><b>' + _t("Language") + '</b><select id="nxlg" class="inp" style="margin-top:8px">' + optsHtml(LANGS, LANG) + "</select></div>" +
      '<button class="btn" id="so" style="width:100%">🚪 ' + _t("Sign out") + "</button>";
    $("#nxlg").onchange = function () { setLang(this.value); };
    $("#nxgo").onclick = function () { go("score"); };
    $("#nxf").onchange = function () {
      var f = this.files && this.files[0];
      if (!f) return;
      nxPhoto(f, function (data) {
        if (!data) { toast(_t("Could not open the photo, try another")); return; }
        tmp = data;
        $("#nxav").innerHTML = '<img class="avatar" alt="" src="' + data + '">';
        toast(_t("Photo ready, tap Save"));
      });
    };
    $("#nxrm").onclick = function () {
      tmp = "";
      $("#nxav").innerHTML = nxAvatar(u, { nick: p.nick });
      toast(_t("Default photo, tap Save"));
    };
    $("#nxsv").onclick = function () {
      var nick = $("#nxn").value.trim().slice(0, 30), real = $("#nxr").value.trim().slice(0, 60);
      if (!nick) { toast(_t("Enter a nickname")); return; }
      store.set(nxPKey(), { nick: nick, real: real, photo: tmp !== undefined ? tmp : p.photo || "" });
      toast(_t("Profile saved ✓")); nxPushProfile(); nxHeader();
      renderProfileNx();
    };
    if (owner) {
      $("#cu").onclick = function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(u.uid).then(function () { toast(_t("UID copied ✓")); }, function () { toast(_t("Could not copy; press and hold to select the UID")); });
        } else { toast(_t("Press and hold to select the UID")); }
      };
    }
    $("#so").onclick = doSignOut;
  }
  /* ---------------- NX: CLOUD SYNC (Step 4, Part 3) ---------------- */
  var nxFS = null, nxTimer = null, nxPulled = {};
  function nxFirestore() {
    if (!nxFS) {
      nxFS = Promise.all([
        import("./firebase-config.js"),
        import("https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js")
      ]).then(function (r) { return { db: r[0].db, f: r[1] }; });
    }
    return nxFS;
  }
  function nxSchedule() {
    clearTimeout(nxTimer);
    nxTimer = setTimeout(function () { nxTimer = null; nxPush(); }, 4000);
  }
  function nxPush() {
    if (!curUser) return;
    var uid = curUser.uid, d = nxLoad(), k = nxYmd(), x = nxDay(d, k), np = 0, i;
    for (i = 0; i < 5; i++) if (x.p[i]) np++;
    var st = nxStreak(d);
    var best = Math.max(nxNum(d.best, 100000), st);
    if (best !== d.best) { d.best = best; store.set(nxKey(), d); }
    var total = nxNum(nxTotal(d), 10000000);
    return nxFirestore().then(function (o) {
      var f = o.f;
      return f.setDoc(f.doc(o.db, "scores", uid), {
        total: total, streak: st, bestStreak: best, lastDay: k, updatedAt: f.serverTimestamp()
      }).then(function () {
        return f.setDoc(f.doc(o.db, "scores", uid, "days", k), {
          date: k, tasbeeh: x.tasbeeh, quran: nxNum(x.quran, 20000), namaz: np,
          dua: x.dua, points: nxPoints(x), updatedAt: f.serverTimestamp()
        });
      });
    }).catch(function (e) {
      try { console.warn("nx sync", e && e.code); } catch (_) {}
    });
  }
  function nxPushProfile() {
    if (!curUser) return;
    var uid = curUser.uid, p = nxProf();
    if (!p.nick) return;
    var photo = typeof p.photo === "string" && p.photo.indexOf("data:image/") === 0 && p.photo.length <= 40000 ? p.photo : "";
    nxFirestore().then(function (o) {
      var f = o.f;
      return f.setDoc(f.doc(o.db, "profiles", uid), {
        nickname: p.nick, realName: p.real || "", photoData: photo, updatedAt: f.serverTimestamp()
      });
    }).then(function () {
      toast(_t("Synced to cloud ✓"));
    }).catch(function (e) {
      toast(_t("Cloud sync failed: ") + ((e && e.code) || "error"));
    });
  }
  function nxPullProfile() {
    if (!curUser || nxPulled[curUser.uid]) return;
    nxPulled[curUser.uid] = 1;
    if (nxProf().nick) return;
    var uid = curUser.uid;
    nxFirestore().then(function (o) {
      return o.f.getDoc(o.f.doc(o.db, "profiles", uid));
    }).then(function (s) {
      if (!s.exists() || !curUser || curUser.uid !== uid) return;
      var v = s.data();
      store.set(nxPKey(), { nick: String(v.nickname || ""), real: String(v.realName || ""), photo: String(v.photoData || "") });
      nxHeader();
      if ($("#nxsv")) renderProfileNx();
    }).catch(function () {});
  }
  function nxFlush() {
    clearTimeout(nxTimer);
    nxTimer = null;
    return Promise.resolve(nxPush());
  }
  function nxHeader() {
    var b = $("#hp");
    if (!b) return;
    if (!curUser) { b.className = "hp"; b.textContent = "👤"; return; }
    var p = nxProf(), src = p.photo || curUser.photoURL;
    if (src) {
      b.className = "hp";
      b.innerHTML = '<img alt="" referrerpolicy="no-referrer" src="' + esc(src) + '">';
    } else {
      b.className = "hp ltr";
      b.textContent = String(p.nick || curUser.displayName || curUser.email || "?").charAt(0).toUpperCase();
    }
  }
  /* Cloud se pichhle din wapas lao (local data gaya ho to). Namaz ka sirf count cloud mein hai, isliye tick Fajr se bharte hain. */
  function nxPullScores() {
    if (!curUser) return;
    var uid = curUser.uid;
    nxFirestore().then(function (o) {
      var f = o.f;
      return f.getDocs(f.query(f.collection(o.db, "scores", uid, "days"), f.orderBy("date", "desc"), f.limit(130)));
    }).then(function (snap) {
      if (!curUser || curUser.uid !== uid) return;
      var d = nxLoad(), changed = 0;
      snap.forEach(function (s) {
        var v = s.data(), k = String(v.date || s.id);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
        var x = nxDay(d, k), before = nxPoints(x), i, have = 0;
        x.tasbeeh = Math.max(x.tasbeeh, nxNum(v.tasbeeh, 100000));
        x.quran = Math.max(x.quran, nxNum(v.quran, 20000));
        x.dua = Math.max(x.dua, nxNum(v.dua, 1000));
        for (i = 0; i < 5; i++) if (x.p[i]) have++;
        var want = nxNum(v.namaz, 5);
        for (i = 0; i < 5 && have < want; i++) if (!x.p[i]) { x.p[i] = 1; have++; }
        if (nxPoints(x) !== before) changed++;
      });
      if (changed) {
        store.set(nxKey(), d);
        toast(_t("Score restored from cloud ✓"));
        if ($("#nxs")) renderScore();
      }
    }).catch(function () {});
  }
  document.addEventListener("visibilitychange", function () {
    if (document.hidden && nxTimer) { clearTimeout(nxTimer); nxTimer = null; nxPush(); }
  });
  function nxMountAdmin() {
    var r = $("#admroot");
    if (!r || !isOwner(curUser)) return;
    var box = document.createElement("div");
    box.id = "nxadm";
    r.insertAdjacentElement("beforebegin", box);
    import("./admin-nx.js").then(function (m) {
      if (!isOwner(curUser) || !$("#nxadm")) return;
      m.mountNx($("#nxadm"), curUser);
    }).catch(function (e) {
      box.innerHTML = '<div class="card">' + _t("Could not load the score panel: ") + esc(e && e.message) + "</div>";
    });
  }
/* ---------------- NAVIGATION ---------------- */
var tabs = {
  home: renderHome, quran: renderQuran, namaz: renderNamaz, tasbeeh: renderTasbeeh, more: renderMore,
  qibla: renderQibla, duas: renderDuas, zakat: renderZakat, quiz: renderQuiz,
  hadith: renderHadith, search: renderSearch, chat: renderChat, names99: renderNames99,
  bookmarks: renderBookmarks, history: renderHistory, profile: renderProfileNx, score: renderScore, admin: renderAdmin
};
var navOf = { qibla: "more", duas: "more", zakat: "more", quiz: "more", hadith: "more", search: "more", names99: "more",
  bookmarks: "more", history: "more", profile: "more", score: "more", admin: "more" };
function go(name) {
  if (!tabs[name] || !curUser) return;
  var on = navOf[name] || name;
  var btns = document.querySelectorAll("#nav button");
  for (var i = 0; i < btns.length; i++) {
    btns[i].classList.toggle("on", btns[i].getAttribute("data-tab") === on);
  }
  window.scrollTo(0, 0);
  track("section_view", { section: name }); nxOnGo(name);
  tabs[name]();
}
document.getElementById("nav").addEventListener("click", function (e) {
  var b = e.target.closest("button[data-tab]");
  if (b) go(b.getAttribute("data-tab"));
});
document.getElementById("hp").addEventListener("click", function () { go("profile"); });

/* ---------------- LOGIN GATE + BOOT ---------------- */
var gate = document.getElementById("gate");
var shell = document.getElementById("shell");
function showGate(kind, msg) {
  begin();
  shell.hidden = true;
  gate.hidden = false;
  var h = '<div class="gbox"><div class="glogo">☪ Noor <span class="aib">AI</span></div>';
  if (kind === "loading") {
    h += '<div class="muted">' + _t("Loading...") + '</div>';
  } else if (kind === "login") {
    h += '<div class="muted" style="line-height:1.7;margin-bottom:14px">' + _t("Quran, Prayer, Hadith, Duas and AI — all in one place.") + '<br>' + _t("Log in with Google to get started.") + '</div>' +
      '<button class="btn gbtn" id="gl">' + _t("Log in with Google") + '</button>' +
      (msg ? '<div class="gerr">' + esc(msg) + "</div>" : "") +
      '<div class="muted" style="margin-top:14px;font-size:12px;line-height:1.6">' + _t("Your name, email and activity are recorded when you log in. ") +
      _t("If the login window does not open, open the link in Chrome (an in-app browser can block Google login).") + "</div>";
  } else if (kind === "denied") {
    h += '<div class="gerr" style="font-size:16px">' + _t("⛔ Access Denied") + '</div><div class="muted" style="margin:10px 0;line-height:1.7">' + esc(msg || _t("Your account is not approved for this app. Ask the owner to add you to the allowlist.")) + "</div>" +
      '<button class="btn alt" id="gs">' + _t("Log in with another account") + '</button>';
  } else if (kind === "setup") {
    h += '<div class="gerr" style="text-align:left;line-height:1.7">' + _t("⚙ Setup needed: ") + '<b>firebase-config.js</b>' + _t(" — paste your Firebase details (apiKey, authDomain, projectId, appId) there.") + '</div>';
  } else {
    h += '<div class="gerr">❌ ' + esc(msg || _t("Something went wrong")) + '</div><div class="bar" style="justify-content:center;margin-top:12px"><button class="btn" id="gr">' + _t("Try again") + '</button><button class="btn alt" id="gs">' + _t("Sign out") + '</button></div>';
  }
  if (kind !== "loading" && kind !== "setup") h += '<div style="margin-top:14px"><select id="glg" class="inp" aria-label="Language">' + optsHtml(LANGS, LANG) + "</select></div>";
  gate.innerHTML = h + "</div>";
  var glg = document.getElementById("glg");
  if (glg) glg.onchange = function () { setLang(this.value, true); };
  var gl = document.getElementById("gl");
  if (gl) gl.onclick = async function () {
    gl.disabled = true;
    try { await signInWithGoogle(); } catch (e) { showGate("login", authMsg(e)); }
    var g2 = document.getElementById("gl");
    if (g2) g2.disabled = false;
  };
  var gs = document.getElementById("gs");
  if (gs) gs.onclick = function () { signOutUser({ log: false }).catch(function () {}); };
  var gr = document.getElementById("gr");
  if (gr) gr.onclick = function () { location.reload(); };
}

function authMsg(e) {
  var c = (e && e.code) || "";
  var m = {
    "auth/popup-closed-by-user": "The login window was closed. Please try again.",
    "auth/cancelled-popup-request": "Login was cancelled. Please try again.",
    "auth/popup-blocked": "The login popup was blocked. Allow popups or open the link in Chrome.",
    "auth/network-request-failed": "Network problem. Check your internet and try again.",
    "auth/unauthorized-domain": "This website address is not authorized for login yet.",
    "auth/account-exists-with-different-credential": "An account already exists with a different sign-in method.",
    "auth/operation-not-allowed": "Google sign-in is not enabled."
  }[c];
  return m ? _t(m) : authErrorText(e);
}
var booted = null;
async function doSignOut() {
  var u = curUser;
  stopHeartbeat();
  begin();
  try { await Promise.race([nxFlush(), new Promise(function (r) { setTimeout(r, 3000); })]); } catch (e0) {}
  try { await signOutUser(); } catch (e) { toast(_t("Problem signing out, please try again")); return; }
  try { sessionStorage.removeItem("noor_login_logged"); } catch (e2) {}
  if (u) clearUserData(u.uid);
}

function boot() {
  if (!configReady) { showGate("setup"); return; }
  showGate("loading");
  watchAuth({
    onSignedOut: function () {
      stopHeartbeat();
      booted = null;
      curUser = null;
      nxHeader();
      showGate("login");
    },
    onSignedIn: async function (user) {
      if (booted === user.uid) return;
      booted = null;
      curUser = null;
      showGate("loading");
      if (user.emailVerified !== true) { showGate("denied", _t("Your email is not verified.")); return; }
      var acc = await checkAccess(user); // fail-closed: error aaye to catch -> error screen, app nahi khulta
      if (!acc.allowed) { showGate("denied"); return; }
      var first = true;
      try { first = sessionStorage.getItem("noor_login_logged") !== user.uid; } catch (e) {}
      curUser = user;
      nxHeader();
      await upsertUser(user, first);
      if (first) {
        await logEvent("login");
        try { sessionStorage.setItem("noor_login_logged", user.uid); } catch (e) {}
      }
      booted = user.uid;
      startHeartbeat();
      gate.hidden = true;
      shell.hidden = false;
      go("home");
      nxPullProfile();
      nxPullScores();
      try { var gt = sessionStorage.getItem("noor_goto"); if (gt) { sessionStorage.removeItem("noor_goto"); go(gt); } } catch (e3) {}
    },
    onError: function (e) { showGate("error", authMsg(e)); }
  });
}
if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () { navigator.serviceWorker.register("./sw.js").catch(function () {}); });
}
boot();
