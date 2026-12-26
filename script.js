const clubs = [
  { naam: "Ajax",            logo: "https://upload.wikimedia.org/wikipedia/en/7/79/Ajax_Amsterdam.svg" },
  { naam: "PSV",             logo: "https://upload.wikimedia.org/wikipedia/en/0/05/PSV_Eindhoven.svg" },
  { naam: "Feyenoord",       logo: "https://upload.wikimedia.org/wikipedia/en/f/f1/Feyenoord_logo.svg" },
  { naam: "AZ",              logo: "https://upload.wikimedia.org/wikipedia/commons/e/e0/AZ_Alkmaar.svg" },
  { naam: "FC Utrecht",      logo: "https://upload.wikimedia.org/wikipedia/commons/4/48/FC_Utrecht.svg" },
  { naam: "Twente",          logo: "https://upload.wikimedia.org/wikipedia/en/e/e3/FC_Twente.svg" },
  { naam: "NEC",             logo: "https://upload.wikimedia.org/wikipedia/commons/b/b4/NEC_Logo.png" },
  { naam: "Heerenveen",      logo: "https://upload.wikimedia.org/wikipedia/en/e/e1/SC_Heerenveen_logo.svg" },
  { naam: "Groningen",       logo: "https://upload.wikimedia.org/wikipedia/commons/2/2c/FC_Groningen_logo.svg" },
  { naam: "Sparta",          logo: "https://upload.wikimedia.org/wikipedia/en/9/9f/Sparta_Rotterdam_logo.svg" },
  { naam: "RKC",             logo: "https://upload.wikimedia.org/wikipedia/en/6/67/RKC_Waalwijk_logo.svg" },
  { naam: "Go Ahead Eagles", logo: "https://upload.wikimedia.org/wikipedia/commons/d/d4/Go_Ahead_Eagles_logo.svg" },
  { naam: "NAC Breda",       logo: "images/nac-breda-v2.png" },
  { naam: "Willem II",       logo: "https://upload.wikimedia.org/wikipedia/en/7/77/Willem_II_logo.svg" },
];

let ajaxWedstrijden = [];

const afcLogos = {
  "AFC JO11-4":          "images/afc.png",
  "ASV Blauw-Wit JO11-5":"images/blauw-wit.png",
  "DTA Fortius JO11-2":  "images/fortius.png",
  "Sloterdijk JO11-1":   "images/sloterdijk.png",
};

let afcWedstrijden = [];

// ── Firebase sync ─────────────────────────────────────────────

const FIREBASE_URL = 'https://olliebet-default-rtdb.europe-west1.firebasedatabase.app';

async function fbLees() {
  if (!FIREBASE_URL) return null;
  try {
    const res = await fetch(`${FIREBASE_URL}/spelers.json`);
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch(e) { return null; }
}

async function fbSchrijf(lijst) {
  if (!FIREBASE_URL) return;
  try {
    await fetch(`${FIREBASE_URL}/spelers.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lijst),
    });
  } catch(e) {}
}

function startFirebaseSync() {
  if (!FIREBASE_URL) return;
  const es = new EventSource(`${FIREBASE_URL}/spelers.json`);
  es.addEventListener('put', e => {
    const { data } = JSON.parse(e.data);
    if (!Array.isArray(data)) return;
    localStorage.setItem("olliebet-gebruikers", JSON.stringify(data));
    renderGebruikers();
  });
  es.addEventListener('error', () => {
    es.close();
    setTimeout(startFirebaseSync, 30000);
  });
}

// ── Chat ──────────────────────────────────────────────────────

let chatBerichten = [];

async function fbChatLees() {
  if (!FIREBASE_URL) return {};
  try {
    const res = await fetch(`${FIREBASE_URL}/chat.json`);
    const data = await res.json();
    return data && typeof data === 'object' ? data : {};
  } catch(e) { return {}; }
}

// Reset chat elke 24 uur. Een gedeelde timestamp in Firebase
// (/chat-meta/lastReset) zorgt dat alleen de eerste client die de
// drempel passeert daadwerkelijk wist; de rest ziet dan een lege chat
// via de bestaande sync.
const CHAT_RESET_MS = 24 * 60 * 60 * 1000;
async function checkChatReset() {
  if (!FIREBASE_URL) return;
  try {
    const res = await fetch(`${FIREBASE_URL}/chat-meta/lastReset.json`);
    const last = await res.json();
    const nu = Date.now();
    if (!last || (nu - Number(last)) >= CHAT_RESET_MS) {
      // Markeer eerst de nieuwe reset-tijd om dubbele resets te voorkomen
      await fetch(`${FIREBASE_URL}/chat-meta/lastReset.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nu),
      });
      await fetch(`${FIREBASE_URL}/chat.json`, { method: 'DELETE' });
    }
  } catch(e) { /* stil falen, geen reset is geen ramp */ }
}

async function fbChatPush(bericht) {
  if (!FIREBASE_URL) return null;
  try {
    const res = await fetch(`${FIREBASE_URL}/chat.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bericht),
    });
    return await res.json();
  } catch(e) { return null; }
}

function chatObjectNaarLijst(obj) {
  if (!obj) return [];
  return Object.entries(obj)
    .map(([id, m]) => ({ id, ...m }))
    .sort((a, b) => (a.tijd || 0) - (b.tijd || 0));
}

function startChatSync() {
  if (!FIREBASE_URL) return;
  const es = new EventSource(`${FIREBASE_URL}/chat.json`);
  es.addEventListener('put', e => {
    const { path, data } = JSON.parse(e.data);
    if (path === '/') {
      chatBerichten = chatObjectNaarLijst(data);
    } else {
      const id = path.replace(/^\//, '');
      if (data === null) {
        chatBerichten = chatBerichten.filter(m => m.id !== id);
      } else {
        const idx = chatBerichten.findIndex(m => m.id === id);
        const nieuw = { id, ...data };
        if (idx >= 0) chatBerichten[idx] = nieuw;
        else chatBerichten.push(nieuw);
        chatBerichten.sort((a, b) => (a.tijd || 0) - (b.tijd || 0));
      }
    }
    renderChat();
  });
  es.addEventListener('patch', e => {
    const { path, data } = JSON.parse(e.data);
    if (path === '/' && data && typeof data === 'object') {
      for (const [id, m] of Object.entries(data)) {
        const idx = chatBerichten.findIndex(x => x.id === id);
        const nieuw = { id, ...m };
        if (idx >= 0) chatBerichten[idx] = nieuw;
        else chatBerichten.push(nieuw);
      }
      chatBerichten.sort((a, b) => (a.tijd || 0) - (b.tijd || 0));
      renderChat();
    }
  });
  es.addEventListener('error', () => {
    es.close();
    setTimeout(startChatSync, 30000);
  });
}

function formatChatTijd(t) {
  if (!t) return "";
  const d = new Date(t);
  const h = d.getHours().toString().padStart(2, '0');
  const m = d.getMinutes().toString().padStart(2, '0');
  return `${h}:${m}`;
}

function escapeHTML(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function renderChat() {
  const container = document.getElementById("chat-berichten");
  if (!container) return;
  const actief = actiefGebruiker();
  const hint   = document.getElementById("chat-hint");
  const input  = document.getElementById("chat-input");
  const btn    = document.getElementById("chat-verstuur");

  input.disabled = false;
  btn.disabled = false;
  if (!actief) {
    hint.textContent = "Kies eerst een speler om te kunnen versturen.";
    btn.disabled = true;
  } else {
    hint.textContent = `Je chat als ${actief}`;
  }

  if (chatBerichten.length === 0) {
    container.innerHTML = `<div class="chat-leeg">Nog geen berichten. Begin het gesprek!</div>`;
    return;
  }

  const bijnaBeneden = container.scrollHeight - container.scrollTop - container.clientHeight < 60;
  container.innerHTML = chatBerichten.map(m => {
    const eigen = m.afzender === actief;
    return `
      <div class="chat-bericht${eigen ? ' eigen' : ''}">
        <span class="afzender">${escapeHTML(m.afzender || 'onbekend')}</span>
        <span class="tekst">${escapeHTML(m.tekst || '')}</span>
        <span class="tijd">${formatChatTijd(m.tijd)}</span>
      </div>
    `;
  }).join("");

  if (bijnaBeneden) container.scrollTop = container.scrollHeight;
}

async function verstuurBericht() {
  const input  = document.getElementById("chat-input");
  const actief = actiefGebruiker();
  if (!actief) return;
  const tekst  = input.value.trim();
  if (!tekst) return;

  const bericht = { afzender: actief, tekst, tijd: Date.now() };
  input.value = "";

  // Direct tonen zonder wachten op roundtrip
  chatBerichten.push({ id: `tmp-${Date.now()}`, ...bericht });
  renderChat();

  const container = document.getElementById("chat-berichten");
  if (container) container.scrollTop = container.scrollHeight;

  await fbChatPush(bericht);
}

async function laadChatEnStart() {
  await checkChatReset();
  const data = await fbChatLees();
  chatBerichten = chatObjectNaarLijst(data);
  startChatSync();
  // Ook periodiek checken zodat een open tab vanzelf reset na 24u
  setInterval(checkChatReset, 60 * 60 * 1000); // elk uur
}

// ── Gebruikers ────────────────────────────────────────────────

function laadGebruikers() {
  return JSON.parse(localStorage.getItem("olliebet-gebruikers") || "[]");
}

function slaGebruikersOp(lijst) {
  localStorage.setItem("olliebet-gebruikers", JSON.stringify(lijst));
  fbSchrijf(lijst);
}

// Bij ELKE page load (inclusief refresh) ben je nog niemand: je moet
// eerst je naam typen via "+ Speler". Voorspellingen blijven onder
// die naam bewaard in Firebase + localStorage, dus als je dezelfde
// naam intypt krijg je je oude data terug. De spelerslijst zelf
// blijft staan zodat predictions en gokstand kunnen koppelen — maar
// hij wordt verborgen in de UI tot je deze sessie hebt getypt.
try { localStorage.removeItem("olliebet-actief"); } catch(e) {}
try { sessionStorage.removeItem("olliebet-actief"); } catch(e) {}
try { sessionStorage.removeItem("olliebet-naam-getypt"); } catch(e) {}

function actiefGebruiker() {
  return sessionStorage.getItem("olliebet-actief") || null;
}

function setActiefGebruiker(naam) {
  if (naam) sessionStorage.setItem("olliebet-actief", naam);
  else sessionStorage.removeItem("olliebet-actief");
}

function renderGebruikers() {
  const lijst = laadGebruikers();
  let actief = actiefGebruiker();
  // Auto-select niet meer: speler moet zelf zijn naam typen.
  // Wel: als de opgeslagen actieve naam niet meer bestaat, wis 'm.
  if (actief && !lijst.includes(actief)) {
    setActiefGebruiker(null);
    actief = null;
  }
  const container = document.getElementById("gebruikers-lijst");
  container.innerHTML = "";

  // Toon ALLEEN de actieve gebruiker als knop (degene die deze sessie
  // z'n naam heeft getypt). Andere spelers staan wel in de Firebase-
  // lijst (nodig voor gokstand etc.) maar zijn niet zichtbaar als
  // aanklikbare knop — typen is verplicht.
  if (actief) {
    const wrap = document.createElement("div");
    wrap.className = "gebruiker-wrap";

    const btn = document.createElement("button");
    btn.className = "gebruiker-btn actief";
    btn.textContent = actief;

    wrap.appendChild(btn);
    container.appendChild(wrap);
  }

  const heeftGebruiker = actief && lijst.includes(actief);
  document.getElementById("main-inhoud").classList.toggle("hidden", !heeftGebruiker);
  document.getElementById("geen-gebruiker").classList.toggle("hidden", heeftGebruiker);

  if (heeftGebruiker) {
    // Ajax + AFC JO11-4 staan niet meer vast op het beginscherm —
    // de speler vindt ze (en elke andere club / elk AFC team) via
    // de zoekbalk bovenaan.
  } else {
    // Geen actieve gebruiker: open meteen het naam-invoerveld zodat
    // de speler direct kan typen. Typen is verplicht.
    const form = document.getElementById("nieuwe-gebruiker-form");
    if (form && form.classList.contains("hidden")) {
      form.classList.remove("hidden");
      const inp = document.getElementById("nieuwe-naam");
      if (inp) { try { inp.focus(); } catch(e) {} }
    }
  }
}

function verwijderGebruiker(naam) {
  if (!confirm(`Wil je ${naam} verwijderen?`)) return;
  let lijst = laadGebruikers();
  lijst = lijst.filter(n => n !== naam);
  slaGebruikersOp(lijst);
  localStorage.removeItem(`olliebet-vrij-${naam}`);
  localStorage.removeItem(`olliebet-ajax-${naam}`);
  localStorage.removeItem(`olliebet-afc-${naam}`);
  if (actiefGebruiker() === naam) {
    setActiefGebruiker(null);
  }
  renderGebruikers();
}

function wisselGebruiker(naam) {
  setActiefGebruiker(naam);
  renderGebruikers();
  renderFavorieten();
  updateGokstandBadge();
}

function toonNieuweGebruiker() {
  document.getElementById("nieuwe-gebruiker-form").classList.remove("hidden");
  document.getElementById("nieuwe-naam").focus();
}

function verbergNieuweGebruiker() {
  document.getElementById("nieuwe-gebruiker-form").classList.add("hidden");
  document.getElementById("nieuwe-naam").value = "";
}

function voegGebruikerToe() {
  const naam = document.getElementById("nieuwe-naam").value.trim();
  if (!naam) return;
  const lijst = laadGebruikers();
  // Naam bestaat al? Dan log je gewoon in als die naam (je oude
  // voorspellingen komen terug). Anders toevoegen.
  if (!lijst.includes(naam)) {
    lijst.push(naam);
    slaGebruikersOp(lijst);
  }
  setActiefGebruiker(naam);
  sessionStorage.setItem("olliebet-naam-getypt", "1");
  verbergNieuweGebruiker();
  renderGebruikers();
}

// Enter-toets in naamveld
document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("nieuwe-naam").addEventListener("keydown", e => {
    if (e.key === "Enter") voegGebruikerToe();
  });
});

// ── Live wedstrijd data ───────────────────────────────────────

const FOOTBALL_API_KEY = 'eb6f5903b47f4cb3a34ef8598e83ee08';

const clubNaamMapping = {
  "AFC Ajax": "Ajax", "Ajax": "Ajax",
  "PSV Eindhoven": "PSV", "PSV": "PSV",
  "Feyenoord": "Feyenoord",
  "AZ Alkmaar": "AZ", "AZ": "AZ",
  "FC Utrecht": "FC Utrecht",
  "FC Twente": "Twente", "Twente": "Twente",
  "NEC Nijmegen": "NEC", "NEC": "NEC",
  "SC Heerenveen": "Heerenveen", "Heerenveen": "Heerenveen",
  "FC Groningen": "Groningen", "Groningen": "Groningen",
  "Sparta Rotterdam": "Sparta", "Sparta": "Sparta",
  "RKC Waalwijk": "RKC", "RKC": "RKC",
  "Go Ahead Eagles": "Go Ahead Eagles",
  "NAC Breda": "NAC Breda",
  "Willem II": "Willem II",
};

const dagNamen = ["zo", "ma", "di", "wo", "do", "vr", "za"];
const maandNamen = ["januari","februari","maart","april","mei","juni","juli","augustus","september","oktober","november","december"];

function formatDatum(utcDate) {
  const d = new Date(utcDate);
  const dag = dagNamen[d.getDay()];
  const maand = maandNamen[d.getMonth()];
  const tijd = d.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" });
  return `${dag} ${d.getDate()} ${maand} ${tijd}`;
}

function clubNaam(apiNaam) {
  return clubNaamMapping[apiNaam] || apiNaam;
}

async function fetchAjaxWedstrijden() {
  try {
    const res = await fetch(`data/ajax-matches.json?t=${Date.now()}`);
    ajaxWedstrijden = await res.json();
    renderAjaxWedstrijden();
    updateLiveMinuten();
  } catch (e) {
    document.getElementById("ajax-wedstrijden").innerHTML =
      `<p style="color:#666;text-align:center">Kon wedstrijden niet laden.</p>`;
  }
}

// Parse Nederlandse datum string als "za 25 april 20:00" naar Date object.
// Geen jaar in de string: huidig jaar, of volgend jaar als de datum > 2 maanden terug ligt.
function parseNlDatum(s) {
  if (!s) return null;
  const maanden = {
    'januari':0,'februari':1,'maart':2,'april':3,'mei':4,'juni':5,
    'juli':6,'augustus':7,'september':8,'oktober':9,'november':10,'december':11
  };
  const m = s.match(/(\d{1,2})\s+([a-z]+)(?:\s+(\d{1,2}):(\d{2}))?/i);
  if (!m) return null;
  const dag   = parseInt(m[1], 10);
  const maand = maanden[m[2].toLowerCase()];
  if (maand === undefined) return null;
  const uur   = m[3] !== undefined ? parseInt(m[3], 10) : 12;
  const min   = m[4] !== undefined ? parseInt(m[4], 10) : 0;
  const nu    = new Date();
  let jaar    = nu.getFullYear();
  let d       = new Date(jaar, maand, dag, uur, min);
  // Als datum meer dan 60 dagen terug ligt, neem aan dat het volgend jaar bedoeld is
  const tweeMaandenGeleden = new Date(nu.getTime() - 60 * 24 * 3600 * 1000);
  if (d < tweeMaandenGeleden) {
    d = new Date(jaar + 1, maand, dag, uur, min);
  }
  return d;
}

// Houd alleen wedstrijden die nog niet (of net) gespeeld zijn over.
// Drempel: 3 uur na aftrap is de wedstrijd "voorbij".
function filterToekomstigeWedstrijden(arr) {
  const drempel = Date.now() - 3 * 3600 * 1000;
  return (arr || []).filter(w => {
    const d = parseNlDatum(w.datum);
    if (!d) return true;  // onbekend formaat? laat staan
    return d.getTime() > drempel;
  });
}

async function fetchAfcWedstrijden() {
  try {
    const res = await fetch(`data/afc-matches.json?t=${Date.now()}`);
    const ruw = await res.json();
    afcWedstrijden = filterToekomstigeWedstrijden(ruw);
    renderAfcWedstrijden();
  } catch (e) {
    document.getElementById("afc-wedstrijden").innerHTML =
      `<p style="color:#666;text-align:center">Kon wedstrijden niet laden.</p>`;
  }
}

async function fetchLiveMatches() {
  try {
    const res = await fetch('https://api.football-data.org/v4/matches?status=LIVE,IN_PLAY,PAUSED', {
      headers: { 'X-Auth-Token': FOOTBALL_API_KEY }
    });
    const data = await res.json();
    return data.matches || [];
  } catch (e) {
    return [];
  }
}

async function updateLiveMinuten() {
  const wedstrijden = await fetchLiveMatches();
  // Match op id (uniek over alle competities) ipv naam
  const liveMap = {};
  wedstrijden.forEach(m => {
    const home = m.score?.fullTime?.home ?? m.score?.halfTime?.home ?? 0;
    const away = m.score?.fullTime?.away ?? m.score?.halfTime?.away ?? 0;
    liveMap[m.id] = {
      minuut:     m.minute ?? m.score?.duration ?? '?',
      thuisScore: home,
      uitScore:   away,
      status:     m.status,
    };
  });

  ajaxWedstrijden.forEach((w, i) => {
    const badge = document.getElementById(`live-ajax-${i}`);
    if (!badge) return;
    const live = liveMap[w.id];
    if (live) {
      const minuutLabel = live.status === 'PAUSED' ? 'rust' : `${live.minuut}'`;
      badge.textContent = `🔴 ${live.thuisScore}-${live.uitScore} · ${minuutLabel}`;
      badge.classList.add("live");
    } else {
      badge.textContent = "";
      badge.classList.remove("live");
    }
  });
}

// ── Helpers ───────────────────────────────────────────────────

function logoVanClub(naam) {
  const club = clubs.find(c => c.naam === naam);
  return club ? club.logo : "";
}

function sleutel(type) {
  return `olliebet-${type}-${actiefGebruiker()}`;
}

// ── Ajax wedstrijden ──────────────────────────────────────────

function renderAjaxWedstrijden() {
  const container  = document.getElementById("ajax-wedstrijden");
  const opgeslagen = JSON.parse(localStorage.getItem(sleutel("ajax")) || "{}");
  container.innerHTML = "";

  if (ajaxWedstrijden.length === 0) {
    container.innerHTML = `<p style="color:#666;text-align:center">Wedstrijden laden...</p>`;
    return;
  }

  ajaxWedstrijden.forEach((w, i) => {
    const v   = opgeslagen[w.id] || {};
    const div = document.createElement("div");
    div.className = "ajax-wedstrijd";
    div.innerHTML = `
      <span class="datum">${w.datum}${w.toernooi ? ` <span class="toernooi-badge">${escapeHTML(w.toernooi)}</span>` : ''}</span>
      <div class="ajax-match">
        <div class="club-blok-klein">
          <img src="${w.thuisLogo || logoVanClub(w.thuis)}" alt="${w.thuis}" />
          <span>${w.thuis}</span>
          <input class="scorer-input" type="text" placeholder="Scorers..." value="${v.thuisScorers ?? ""}" id="ajax-scorers-thuis-${i}" />
        </div>
        <div class="score-midden-klein">
          <input type="number" min="0" max="20" placeholder="0" value="${v.thuisScore ?? ""}" id="ajax-thuis-${i}" />
          <span>–</span>
          <input type="number" min="0" max="20" placeholder="0" value="${v.uitScore ?? ""}" id="ajax-uit-${i}" />
          <span class="live-minuut" id="live-ajax-${i}"></span>
        </div>
        <div class="club-blok-klein rechts">
          <img src="${w.uitLogo || logoVanClub(w.uit)}" alt="${w.uit}" />
          <span>${w.uit}</span>
          <input class="scorer-input" type="text" placeholder="Scorers..." value="${v.uitScorers ?? ""}" id="ajax-scorers-uit-${i}" />
        </div>
      </div>
    `;
    container.appendChild(div);
  });

  const btn = document.createElement("button");
  btn.textContent = "Sla Ajax voorspellingen op";
  btn.onclick = slaAjaxOp;
  container.appendChild(btn);
}

function slaAjaxOp() {
  const data = {};
  const speler = actiefGebruiker();
  ajaxWedstrijden.forEach((w, i) => {
    const v = {
      thuisScore:    document.getElementById(`ajax-thuis-${i}`).value,
      uitScore:      document.getElementById(`ajax-uit-${i}`).value,
      thuisScorers:  document.getElementById(`ajax-scorers-thuis-${i}`).value,
      uitScorers:    document.getElementById(`ajax-scorers-uit-${i}`).value,
    };
    data[w.id] = v;
    fbVoorspelSchrijf(w.id, speler, v);
  });
  localStorage.setItem(sleutel("ajax"), JSON.stringify(data));
  const btn = document.querySelector("#ajax-wedstrijden button");
  btn.textContent = "✅ Opgeslagen!";
  setTimeout(() => btn.textContent = "Sla Ajax voorspellingen op", 2500);
  updateGokstandBadge();
}

// ── AFC wedstrijden ───────────────────────────────────────────

function renderAfcWedstrijden() {
  const container  = document.getElementById("afc-wedstrijden");
  const opgeslagen = JSON.parse(localStorage.getItem(sleutel("afc")) || "{}");
  container.innerHTML = "";

  afcWedstrijden.forEach((w, i) => {
    const v   = opgeslagen[i] || {};
    const div = document.createElement("div");
    div.className = "ajax-wedstrijd";
    div.innerHTML = `
      <span class="datum">${w.datum}${w.toernooi ? ` <span class="toernooi-badge">${escapeHTML(w.toernooi)}</span>` : ''}</span>
      <div class="ajax-match">
        <div class="club-blok-klein">
          <img src="${w.thuisLogo || ""}" alt="${w.thuis}" />
          <span>${w.thuis}</span>
          <input class="scorer-input" type="text" placeholder="Scorers..." value="${v.thuisScorers ?? ""}" id="afc-scorers-thuis-${i}" />
        </div>
        <div class="score-midden-klein">
          <input type="number" min="0" max="20" placeholder="0" value="${v.thuisScore ?? ""}" id="afc-thuis-${i}" />
          <span>–</span>
          <input type="number" min="0" max="20" placeholder="0" value="${v.uitScore ?? ""}" id="afc-uit-${i}" />
        </div>
        <div class="club-blok-klein rechts">
          <img src="${w.uitLogo || ""}" alt="${w.uit}" />
          <span>${w.uit}</span>
          <input class="scorer-input" type="text" placeholder="Scorers..." value="${v.uitScorers ?? ""}" id="afc-scorers-uit-${i}" />
        </div>
      </div>
    `;
    container.appendChild(div);
  });

  const btn = document.createElement("button");
  btn.textContent = "Sla AFC voorspellingen op";
  btn.onclick = slaAfcOp;
  container.appendChild(btn);
}

function slaAfcOp() {
  const data = {};
  afcWedstrijden.forEach((_, i) => {
    data[i] = {
      thuisScore:   document.getElementById(`afc-thuis-${i}`).value,
      uitScore:     document.getElementById(`afc-uit-${i}`).value,
      thuisScorers: document.getElementById(`afc-scorers-thuis-${i}`).value,
      uitScorers:   document.getElementById(`afc-scorers-uit-${i}`).value,
    };
  });
  localStorage.setItem(sleutel("afc"), JSON.stringify(data));
  const btn = document.querySelector("#afc-wedstrijden button");
  btn.textContent = "✅ Opgeslagen!";
  setTimeout(() => btn.textContent = "Sla AFC voorspellingen op", 2500);
}

// ── Uitslagen ─────────────────────────────────────────────────

let activePagina = "wedstrijden";

async function toonPagina(pagina) {
  if (activePagina === pagina) {
    pagina = "wedstrijden";
  }
  activePagina = pagina;

  document.getElementById("main-inhoud").classList.toggle("hidden", pagina !== "wedstrijden");
  document.getElementById("uitslagen-panel").classList.toggle("hidden", pagina !== "uitslagen");
  document.getElementById("stand-panel").classList.toggle("hidden", pagina !== "stand");
  document.getElementById("chat-panel").classList.toggle("hidden", pagina !== "chat");
  document.getElementById("samenvattingen-panel").classList.toggle("hidden", pagina !== "samenvattingen");
  document.getElementById("spelletje-panel").classList.toggle("hidden", pagina !== "spelletje");
  document.getElementById("btn-spelletje").classList.toggle("actief", pagina === "spelletje");
  document.getElementById("btn-spelletje").textContent = pagina === "spelletje" ? "Wedstrijden" : "Spelletje";
  if (pagina === "spelletje") {
    kiesSpelletje(huidigSpel);
  } else {
    stopSnake();
  }
  document.getElementById("btn-uitslagen").classList.toggle("actief", pagina === "uitslagen");
  document.getElementById("btn-uitslagen").textContent = pagina === "uitslagen" ? "Wedstrijden" : "Uitslagen";
  document.getElementById("btn-stand").classList.toggle("actief", pagina === "stand");
  document.getElementById("btn-stand").textContent = pagina === "stand" ? "Wedstrijden" : "Stand";
  document.getElementById("btn-chat").classList.toggle("actief", pagina === "chat");
  document.getElementById("btn-chat").textContent = pagina === "chat" ? "Wedstrijden" : "Chat";
  document.getElementById("btn-samenvattingen").classList.toggle("actief", pagina === "samenvattingen");
  document.getElementById("btn-samenvattingen").textContent = pagina === "samenvattingen" ? "Wedstrijden" : "Samenvattingen";

  if (pagina === "samenvattingen") {
    renderSamenvattingen();
  }

  document.getElementById("btn-gokstand").classList.toggle("actief", pagina === "gokstand");
  document.getElementById("btn-gokstand").firstChild.textContent = pagina === "gokstand" ? "Wedstrijden " : "Stand van het gokken ";
  document.getElementById("gokstand-panel").classList.toggle("hidden", pagina !== "gokstand");

  if (pagina === "gokstand") {
    renderGokstand();
  }

  if (pagina === "chat") {
    renderChat();
    setTimeout(() => {
      const el = document.getElementById("chat-berichten");
      if (el) el.scrollTop = el.scrollHeight;
      const inp = document.getElementById("chat-input");
      if (inp) inp.focus();
    }, 50);
  }

  if (pagina === "uitslagen") {
    document.getElementById("uitslagen-lijst").innerHTML = `<p style="text-align:center;color:#666">Laden...</p>`;
    try {
      if (gekozenClub) {
        document.getElementById("uitslagen-titel").textContent = `Uitslagen ${gekozenClub.naam}`;
        if (!clubsResults) {
          const res = await fetch(`data/clubs-results.json?t=${Date.now()}`);
          clubsResults = await res.json();
        }
        const results = clubsResults[String(gekozenClubId)] || [];
        renderUitslagen(results, `club-${gekozenClubId}`);
      } else {
        document.getElementById("uitslagen-titel").textContent = `Uitslagen Ajax`;
        const res = await fetch(`data/ajax-results.json?t=${Date.now()}`);
        renderUitslagen(await res.json(), "ajax");
      }
    } catch(e) {
      document.getElementById("uitslagen-lijst").innerHTML = `<p style="text-align:center;color:#666">Kon uitslagen niet laden.</p>`;
    }
  }

  if (pagina === "stand") {
    document.getElementById("stand-lijst").innerHTML = `<p style="text-align:center;color:#666">Laden...</p>`;
    const toggle = document.getElementById("stand-toggle");
    try {
      if (gekozenClub && gekozenClub.amateurScraper) {
        if (toggle) toggle.classList.add("hidden");
        document.getElementById("stand-titel").textContent = `${gekozenClub.naam} stand`;
        const res = await fetch(`data/afc-teams/${gekozenClub.basis}-stand.json?t=${Date.now()}`);
        if (!res.ok) throw new Error('niet beschikbaar');
        renderAfcStand(await res.json(), gekozenClub.naam);
      } else if (gekozenClub && gekozenClub.competitie) {
        if (toggle) toggle.classList.add("hidden");
        document.getElementById("stand-titel").textContent = `${gekozenClub.competitieNaam || gekozenClub.competitie} stand`;
        if (!competitionStands) {
          const res = await fetch(`data/competition-stands.json?t=${Date.now()}`);
          competitionStands = await res.json();
        }
        const stand = competitionStands[gekozenClub.competitie] || [];
        renderStand(stand, gekozenClub.naam);
      } else {
        // Geen club gekozen → géén automatische Eredivisie/AFC stand meer.
        // Speler moet eerst een club zoeken bovenaan.
        if (toggle) toggle.classList.add("hidden");
        document.getElementById("stand-titel").textContent = "Stand";
        document.getElementById("stand-lijst").innerHTML =
          `<p style="text-align:center;color:#666;padding:30px 10px">Zoek bovenaan een club om hun stand te zien.</p>`;
      }
    } catch(e) {
      document.getElementById("stand-lijst").innerHTML = `<p style="text-align:center;color:#666">Kon stand niet laden.</p>`;
    }
  }

}

// Welke stand wordt getoond als geen club gekozen is: 'eredivisie' of 'afc'
let standType = localStorage.getItem('olliebet-stand-type') || 'eredivisie';

function kiesStand(type) {
  standType = type;
  localStorage.setItem('olliebet-stand-type', type);
  document.querySelectorAll('.stand-toggle-btn').forEach(b => {
    b.classList.toggle('actief', b.dataset.stand === type);
  });
  toonGekozenStand();
}

async function toonGekozenStand() {
  // Synchroniseer knop-actief stijl met huidige standType
  document.querySelectorAll('.stand-toggle-btn').forEach(b => {
    b.classList.toggle('actief', b.dataset.stand === standType);
  });
  document.getElementById("stand-lijst").innerHTML = `<p style="text-align:center;color:#666">Laden...</p>`;
  try {
    if (standType === 'afc') {
      document.getElementById("stand-titel").textContent = `AFC JO11-4 stand`;
      const res = await fetch(`data/afc-teams/afc-jo11-4-stand.json?t=${Date.now()}`);
      renderAfcStand(await res.json());
    } else {
      document.getElementById("stand-titel").textContent = `Eredivisie stand`;
      const res = await fetch(`data/eredivisie-stand.json?t=${Date.now()}`);
      renderStand(await res.json(), "Ajax");
    }
  } catch (e) {
    document.getElementById("stand-lijst").innerHTML = `<p style="text-align:center;color:#666">Kon stand niet laden.</p>`;
  }
}

function renderStand(stand, accentClub = 'Ajax') {
  const container = document.getElementById("stand-lijst");
  container.innerHTML = `
    <table class="stand-tabel">
      <thead>
        <tr>
          <th>#</th>
          <th colspan="2">Club</th>
          <th>G</th>
          <th>P</th>
          <th>DS</th>
        </tr>
      </thead>
      <tbody>
        ${stand.map(t => `
          <tr class="${t.club === accentClub ? 'ajax-rij' : ''}">
            <td class="pos">${t.positie}</td>
            <td class="logo-cel"><img src="${t.logo}" alt="${t.club}" /></td>
            <td class="club-naam">${t.club}</td>
            <td>${t.gespeeld}</td>
            <td class="punten">${t.punten}</td>
            <td class="${t.doelsaldo > 0 ? 'pos-ds' : t.doelsaldo < 0 ? 'neg-ds' : ''}">${t.doelsaldo > 0 ? '+' : ''}${t.doelsaldo}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function renderAfcStand(stand, accentClub = 'AFC JO11-4') {
  const container = document.getElementById("stand-lijst");
  const accentLower = (accentClub || '').toLowerCase();
  container.innerHTML = `
    <table class="stand-tabel">
      <thead>
        <tr>
          <th>#</th>
          <th colspan="2">Club</th>
          <th>G</th>
          <th>P</th>
          <th>DS</th>
        </tr>
      </thead>
      <tbody>
        ${stand.map(t => {
          const naamLower = (t.club || '').toLowerCase();
          const isAccent = naamLower === accentLower
            || naamLower.includes(accentLower)
            || accentLower.includes(naamLower);
          return `
          <tr class="${isAccent ? 'ajax-rij' : ''}">
            <td class="pos">${t.positie}</td>
            <td class="logo-cel">${t.logo ? `<img src="${t.logo}" alt="${t.club}" />` : ''}</td>
            <td class="club-naam">${t.club}</td>
            <td>${t.gespeeld}</td>
            <td class="punten">${t.punten}</td>
            <td class="${t.doelsaldo > 0 ? 'pos-ds' : t.doelsaldo < 0 ? 'neg-ds' : ''}">${t.doelsaldo > 0 ? '+' : ''}${t.doelsaldo}</td>
          </tr>
        `;
        }).join('')}
      </tbody>
    </table>
  `;
}

function besteVoorspeller(matchId, actueleThuis, actueleUit, type = 'ajax') {
  const gebruikers = laadGebruikers();
  let beste = null;
  let besteAfstand = Infinity;

  gebruikers.forEach(naam => {
    const voorspellingen = JSON.parse(localStorage.getItem(`olliebet-${type}-${naam}`) || "{}");
    const v = voorspellingen[matchId];
    if (!v || v.thuisScore === "" || v.uitScore === "") return;

    const afstand = Math.abs(Number(v.thuisScore) - actueleThuis) +
                    Math.abs(Number(v.uitScore)   - actueleUit);

    if (afstand < besteAfstand) {
      besteAfstand = afstand;
      beste = { naam, afstand };
    } else if (afstand === besteAfstand && beste) {
      beste.naam += ` & ${naam}`;
    }
  });

  return beste;
}

function renderUitslagen(results, type = 'ajax') {
  const container = document.getElementById("uitslagen-lijst");
  container.innerHTML = "";

  [...results].reverse().forEach(m => {
    const ajaxWon  = (m.thuis === "Ajax" && m.thuisScore > m.uitScore) ||
                     (m.uit   === "Ajax" && m.uitScore  > m.thuisScore);
    const ajaxDraw = m.thuisScore === m.uitScore;
    const winnaar  = besteVoorspeller(m.id, m.thuisScore, m.uitScore, type);

    const div = document.createElement("div");
    div.className = "uitslag-rij";
    div.innerHTML = `
      <span class="uitslag-datum">${m.datum}</span>
      <div class="uitslag-clubs">
        <img src="${m.thuisLogo}" alt="${m.thuis}" />
        <span class="${m.thuis === 'Ajax' && (ajaxWon || ajaxDraw) ? 'winnaar' : ''}">${m.thuis}</span>
      </div>
      <span class="uitslag-score">${m.thuisScore} – ${m.uitScore}</span>
      <div class="uitslag-clubs">
        <span class="${m.uit === 'Ajax' && (ajaxWon || ajaxDraw) ? 'winnaar' : ''}">${m.uit}</span>
        <img src="${m.uitLogo}" alt="${m.uit}" />
      </div>
      ${winnaar ? `<span class="beste-voorspeller">🏆 ${winnaar.naam}</span>` : ''}
    `;
    container.appendChild(div);
  });
}

// ── Club zoeken ───────────────────────────────────────────────

let zoekTimeout = null;
let gekozenClub = null;
let gekozenClubId = null;
let clubWedstrijden = [];
let clubsLijst = null;
let clubsMatches = null;
let clubsResults = null;
let competitionStands = null;

function sleutelClub(teamId) {
  return `olliebet-club-${teamId}-${actiefGebruiker()}`;
}

// ── Favoriete clubs ───────────────────────────────────────────

function laadFavorieten() {
  try {
    return JSON.parse(localStorage.getItem("olliebet-favorieten") || "[]");
  } catch(e) { return []; }
}

function slaFavorietenOp(lijst) {
  localStorage.setItem("olliebet-favorieten", JSON.stringify(lijst));
}

function isFavoriet(clubId) {
  return laadFavorieten().some(c => c.id === clubId);
}

function toggleFavoriet(club) {
  const lijst = laadFavorieten();
  const idx   = lijst.findIndex(c => c.id === club.id);
  if (idx >= 0) lijst.splice(idx, 1);
  else lijst.push({
    id: club.id,
    naam: club.naam,
    logo: club.logo || '',
    land: club.land || '',
    competitie: club.competitie || null,
  });
  slaFavorietenOp(lijst);
  renderFavorieten();
}

function verwijderFavoriet(clubId) {
  const lijst = laadFavorieten().filter(c => c.id !== clubId);
  slaFavorietenOp(lijst);
  renderFavorieten();
}

async function renderFavorieten() {
  const container = document.getElementById("favorieten-sectie");
  if (!container) return;
  const favs = laadFavorieten();
  container.innerHTML = "";
  if (favs.length === 0) return;

  // Zorg dat clubsMatches geladen is
  if (!clubsMatches) {
    try {
      const res = await fetch(`data/clubs-matches.json?t=${Date.now()}`);
      clubsMatches = await res.json();
    } catch(e) {
      clubsMatches = {};
    }
  }

  // Backfill: oude favorieten (zonder competitie veld) krijgen 'm alsnog
  // uit clubsLijst, zodat de Opstelling-knop verschijnt.
  await laadClubsLijst();
  let aangepast = false;
  favs.forEach(f => {
    if (!f.competitie && clubsLijst) {
      const m = clubsLijst.find(c => c.id === f.id);
      if (m && m.competitie) { f.competitie = m.competitie; aangepast = true; }
    }
  });
  if (aangepast) slaFavorietenOp(favs);

  for (const fav of favs) {
    let matches = (clubsMatches[String(fav.id)] || []).slice();
    // Merge ESPN-schedule (CL-kwalificatie, cup, internationale wedstrijden)
    if (fav.competitie) {
      try {
        const extra = await fetchEspnClubMatches(fav.competitie, fav.naam);
        const key = w => {
          const d = parseNlDatum(w.datum);
          const dag = d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : (w.datum || '');
          return `${dag}|${normTeam(w.thuis)}|${normTeam(w.uit)}`;
        };
        const bestaand = new Set(matches.map(key));
        for (const w of extra) {
          if (!bestaand.has(key(w))) {
            matches.push(w);
            bestaand.add(key(w));
          }
        }
        matches.sort((a, b) => {
          const da = parseNlDatum(a.datum)?.getTime() || 0;
          const db = parseNlDatum(b.datum)?.getTime() || 0;
          return da - db;
        });
      } catch (e) { /* zonder ESPN werken we door */ }
    }
    const opgeslagen = JSON.parse(localStorage.getItem(sleutelClub(fav.id)) || "{}");

    const kop = document.createElement("div");
    kop.className = "favoriet-kop";
    kop.innerHTML = `
      <h2 class="sectie-titel" style="margin:0">Komende ${escapeHTML(fav.naam)} wedstrijden</h2>
      <button class="favoriet-verwijder" title="Verwijder favoriet">✕</button>
    `;
    kop.querySelector(".favoriet-verwijder").onclick = () => verwijderFavoriet(fav.id);
    container.appendChild(kop);

    const wrap = document.createElement("div");
    wrap.className = "ajax-wedstrijden";

    if (matches.length === 0) {
      wrap.innerHTML = `<p style="color:#666;text-align:center">Geen geplande wedstrijden gevonden.</p>`;
    } else {
      matches.forEach((w, i) => {
        const v = opgeslagen[w.id] || {};
        const div = document.createElement("div");
        div.className = "ajax-wedstrijd";
        const uid = `fav-${fav.id}-${i}`;
        div.innerHTML = `
          <span class="datum">${w.datum}${w.toernooi ? ` <span class="toernooi-badge">${escapeHTML(w.toernooi)}</span>` : ''}</span>
          <div class="ajax-match">
            <div class="club-blok-klein">
              <img src="${w.thuisLogo}" alt="${escapeHTML(w.thuis)}" onerror="this.style.display='none'" />
              <span>${escapeHTML(w.thuis)}</span>
              <input class="scorer-input" type="text" placeholder="Scorers..." value="${escapeHTML(v.thuisScorers ?? '')}" data-fav-id="${fav.id}" data-veld="thuisScorers" data-match="${w.id}" />
            </div>
            <div class="score-midden-klein">
              <input type="number" min="0" max="20" placeholder="0" value="${v.thuisScore ?? ''}" data-fav-id="${fav.id}" data-veld="thuisScore" data-match="${w.id}" />
              <span>–</span>
              <input type="number" min="0" max="20" placeholder="0" value="${v.uitScore ?? ''}" data-fav-id="${fav.id}" data-veld="uitScore" data-match="${w.id}" />
            </div>
            <div class="club-blok-klein rechts">
              <img src="${w.uitLogo}" alt="${escapeHTML(w.uit)}" onerror="this.style.display='none'" />
              <span>${escapeHTML(w.uit)}</span>
              <input class="scorer-input" type="text" placeholder="Scorers..." value="${escapeHTML(v.uitScorers ?? '')}" data-fav-id="${fav.id}" data-veld="uitScorers" data-match="${w.id}" />
            </div>
          </div>
          ${fav.competitie ? maakOpstellingHTML(uid) : ''}
        `;
        wrap.appendChild(div);
        if (fav.competitie) bindOpstelling(uid, fav.competitie, w);
      });

      const btn = document.createElement("button");
      btn.textContent = "Sla voorspellingen op";
      btn.onclick = () => slaFavorietOp(fav.id, btn);
      wrap.appendChild(btn);
    }
    container.appendChild(wrap);
  }
}

function slaFavorietOp(clubId, btn) {
  const data = {};
  const speler = actiefGebruiker();
  document.querySelectorAll(`[data-fav-id="${clubId}"]`).forEach(inp => {
    const mid = inp.dataset.match;
    const v   = inp.dataset.veld;
    data[mid] = data[mid] || {};
    data[mid][v] = inp.value;
  });
  for (const [mid, v] of Object.entries(data)) {
    fbVoorspelSchrijf(mid, speler, v);
  }
  localStorage.setItem(sleutelClub(clubId), JSON.stringify(data));
  btn.textContent = "✅ Opgeslagen!";
  setTimeout(() => btn.textContent = "Sla voorspellingen op", 2500);
  updateGokstandBadge();
}

// ── Samenvattingen ────────────────────────────────────────────

let samenvattingClubId = null;

async function renderSamenvattingen() {
  const keuze = document.getElementById("samenvattingen-keuze");
  const lijst = document.getElementById("samenvattingen-lijst");
  const titel = document.getElementById("samenvattingen-titel");
  const favs  = laadFavorieten();

  if (favs.length === 0) {
    keuze.innerHTML = "";
    titel.textContent = "Samenvattingen";
    lijst.innerHTML = `<div class="samenvatting-leeg">Voeg eerst een favoriete club toe via de zoekbalk (klik op het sterretje).</div>`;
    return;
  }

  if (!samenvattingClubId || !favs.some(f => f.id === samenvattingClubId)) {
    samenvattingClubId = favs[0].id;
  }

  keuze.innerHTML = "";
  favs.forEach(f => {
    const btn = document.createElement("button");
    if (f.id === samenvattingClubId) btn.classList.add("actief");
    btn.innerHTML = `${f.logo ? `<img src="${f.logo}" alt="" onerror="this.style.display='none'" />` : ''}<span>${escapeHTML(f.naam)}</span>`;
    btn.onclick = () => {
      samenvattingClubId = f.id;
      renderSamenvattingen();
    };
    keuze.appendChild(btn);
  });

  const club = favs.find(f => f.id === samenvattingClubId);
  titel.textContent = `Samenvattingen ${club.naam}`;
  lijst.innerHTML = `<div class="samenvatting-leeg">Laden...</div>`;

  try {
    if (!clubsResults) {
      const res = await fetch(`data/clubs-results.json?t=${Date.now()}`);
      clubsResults = await res.json();
    }
    // Sorteer op datum aflopend (meest recent eerst). Gebruik datumIso
    // als die er is; anders val terug op oorspronkelijke arrayvolgorde
    // (API geeft chronologisch ascending terug, dus reverse = newest first).
    const ruw = (clubsResults[String(samenvattingClubId)] || []).slice();
    const heeftIso = ruw.some(r => r.datumIso);
    let gesorteerd;
    if (heeftIso) {
      gesorteerd = ruw.sort((a, b) => (b.datumIso || '').localeCompare(a.datumIso || ''));
    } else {
      gesorteerd = ruw.reverse();
    }
    const results = gesorteerd.slice(0, 15);
    if (results.length === 0) {
      lijst.innerHTML = `<div class="samenvatting-leeg">Nog geen uitslagen gevonden voor deze club.</div>`;
      return;
    }
    lijst.innerHTML = "";
    results.forEach(m => {
      const a = document.createElement("a");
      a.className = "samenvatting-item";
      a.href = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${m.thuis} ${m.uit} samenvatting`)}`;
      a.target = "_blank";
      a.rel = "noopener";
      a.innerHTML = `
        <span class="samenvatting-datum">${escapeHTML(m.datum || '')}</span>
        <div class="samenvatting-clubs">
          <img src="${m.thuisLogo || ''}" alt="" onerror="this.style.display='none'" />
          <span>${escapeHTML(m.thuis)}</span>
          <span class="samenvatting-score">${m.thuisScore} – ${m.uitScore}</span>
          <span>${escapeHTML(m.uit)}</span>
          <img src="${m.uitLogo || ''}" alt="" onerror="this.style.display='none'" />
        </div>
        <span class="samenvatting-play">▶ Bekijk</span>
      `;
      lijst.appendChild(a);
    });
  } catch(e) {
    lijst.innerHTML = `<div class="samenvatting-leeg">Kon uitslagen niet laden.</div>`;
  }
}

// ── Stand van het gokken ──────────────────────────────────────

let alleVoorspellingen = {};   // { matchId: { speler: {thuisScore, uitScore, thuisScorers, uitScorers} } }
let werkelijkeScorers = {};    // { matchId: { thuisScorers, uitScorers } }

async function fbVoorspelSchrijf(matchId, speler, v) {
  if (!FIREBASE_URL || !speler || !matchId) return;
  try {
    await fetch(`${FIREBASE_URL}/voorspellingen/${matchId}/${encodeURIComponent(speler)}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(v),
    });
  } catch(e) {}
}

async function fbVoorspelAllesLees() {
  if (!FIREBASE_URL) return {};
  try {
    const res = await fetch(`${FIREBASE_URL}/voorspellingen.json`);
    return (await res.json()) || {};
  } catch(e) { return {}; }
}

async function fbWerkelijkSchrijf(matchId, val) {
  if (!FIREBASE_URL) return;
  try {
    await fetch(`${FIREBASE_URL}/werkelijk/${matchId}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(val),
    });
  } catch(e) {}
}

async function fbWerkelijkAllesLees() {
  if (!FIREBASE_URL) return {};
  try {
    const res = await fetch(`${FIREBASE_URL}/werkelijk.json`);
    return (await res.json()) || {};
  } catch(e) { return {}; }
}

function startGokstandSync() {
  if (!FIREBASE_URL) return;
  const es1 = new EventSource(`${FIREBASE_URL}/voorspellingen.json`);
  es1.addEventListener('put', e => {
    const { path, data } = JSON.parse(e.data);
    if (path === '/') {
      alleVoorspellingen = data || {};
    } else {
      const [_, mid, speler] = path.split('/');
      if (mid && speler) {
        alleVoorspellingen[mid] = alleVoorspellingen[mid] || {};
        if (data === null) delete alleVoorspellingen[mid][decodeURIComponent(speler)];
        else alleVoorspellingen[mid][decodeURIComponent(speler)] = data;
      } else if (mid) {
        if (data === null) delete alleVoorspellingen[mid];
        else alleVoorspellingen[mid] = data;
      }
    }
    updateGokstandBadge();
    if (activePagina === "gokstand") renderGokstand();
  });
  es1.addEventListener('error', () => { es1.close(); setTimeout(startGokstandSync, 30000); });

  const es2 = new EventSource(`${FIREBASE_URL}/werkelijk.json`);
  es2.addEventListener('put', e => {
    const { path, data } = JSON.parse(e.data);
    if (path === '/') {
      werkelijkeScorers = data || {};
    } else {
      const mid = path.replace(/^\//, '');
      if (data === null) delete werkelijkeScorers[mid];
      else werkelijkeScorers[mid] = data;
    }
    updateGokstandBadge();
    if (activePagina === "gokstand") renderGokstand();
  });
  es2.addEventListener('error', () => { es2.close(); });
}

function normaliseerNaam(s) {
  return (s || '').toString().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function scorerMatch(voorspeldeTekst, werkelijkeNaam) {
  const v = normaliseerNaam(voorspeldeTekst);
  const w = normaliseerNaam(werkelijkeNaam);
  if (!v || !w) return false;
  // Split actual name into words, check if the last word (achternaam) or full is in predicted
  const woorden = w.split(' ').filter(Boolean);
  if (woorden.length === 0) return false;
  // Full name match
  if (v.includes(w)) return true;
  // Last word (achternaam) match as whole word
  const achter = woorden[woorden.length - 1];
  if (achter.length < 3) return false;
  const regex = new RegExp(`\\b${achter}\\b`);
  return regex.test(v);
}

function berekenPuntenVoorMatch(voorspelling, werkelijkScore, werkelijkScorers) {
  if (!voorspelling) return 0;
  const vT = parseInt(voorspelling.thuisScore, 10);
  const vU = parseInt(voorspelling.uitScore, 10);
  if (isNaN(vT) || isNaN(vU)) return 0;

  let pt = 0;
  if (vT === werkelijkScore.thuis && vU === werkelijkScore.uit) {
    pt += 5;
  } else {
    const vRes = Math.sign(vT - vU);
    const wRes = Math.sign(werkelijkScore.thuis - werkelijkScore.uit);
    if (vRes === wRes) pt += 2;
  }

  if (werkelijkScorers) {
    const voorspeldeTekst = `${voorspelling.thuisScorers || ''} ${voorspelling.uitScorers || ''}`;
    const werkelijkLijst = [
      ...(werkelijkScorers.thuisScorers || '').split(/[,;]/),
      ...(werkelijkScorers.uitScorers || '').split(/[,;]/),
    ].map(s => s.trim()).filter(Boolean);

    werkelijkLijst.forEach(naam => {
      if (scorerMatch(voorspeldeTekst, naam)) pt += 3;
    });
  }
  return pt;
}

async function laadAlleResultaten() {
  if (!clubsResults) {
    try {
      const res = await fetch(`data/clubs-results.json?t=${Date.now()}`);
      clubsResults = await res.json();
    } catch(e) { clubsResults = {}; }
  }
  // Maak unieke lijst van finished matches
  const map = {};
  Object.values(clubsResults).forEach(arr => {
    (arr || []).forEach(m => {
      if (m && m.id && m.thuisScore != null && m.uitScore != null) {
        map[m.id] = m;
      }
    });
  });
  return map;
}

async function laadAlleMatchInfo() {
  // Alle bekende wedstrijden (afgerond + komend) op id
  const map = {};
  if (!clubsResults) {
    try {
      const res = await fetch(`data/clubs-results.json?t=${Date.now()}`);
      clubsResults = await res.json();
    } catch(e) { clubsResults = {}; }
  }
  if (!clubsMatches) {
    try {
      const res = await fetch(`data/clubs-matches.json?t=${Date.now()}`);
      clubsMatches = await res.json();
    } catch(e) { clubsMatches = {}; }
  }
  Object.values(clubsResults || {}).forEach(arr => {
    (arr || []).forEach(m => { if (m && m.id) map[m.id] = m; });
  });
  Object.values(clubsMatches || {}).forEach(arr => {
    (arr || []).forEach(m => { if (m && m.id && !map[m.id]) map[m.id] = m; });
  });
  return map;
}

function berekenPuntenPerSpeler(alleMatches) {
  const spelers = laadGebruikers();
  const totalen = {};
  spelers.forEach(s => totalen[s] = { totaal: 0, exact: 0, uitslag: 0, scorers: 0 });

  Object.values(alleMatches).forEach(m => {
    const actueel = { thuis: m.thuisScore, uit: m.uitScore };
    const ws = werkelijkeScorers[m.id];
    const voorspels = alleVoorspellingen[m.id] || {};
    spelers.forEach(speler => {
      const v = voorspels[speler];
      if (!v) return;
      const vT = parseInt(v.thuisScore, 10);
      const vU = parseInt(v.uitScore, 10);
      if (isNaN(vT) || isNaN(vU)) return;
      if (vT === actueel.thuis && vU === actueel.uit) {
        totalen[speler].exact += 1;
        totalen[speler].totaal += 5;
      } else if (Math.sign(vT - vU) === Math.sign(actueel.thuis - actueel.uit)) {
        totalen[speler].uitslag += 1;
        totalen[speler].totaal += 2;
      }
      if (ws) {
        const voorspeldeTekst = `${v.thuisScorers || ''} ${v.uitScorers || ''}`;
        const werkelijkLijst = [
          ...(ws.thuisScorers || '').split(/[,;]/),
          ...(ws.uitScorers || '').split(/[,;]/),
        ].map(s => s.trim()).filter(Boolean);
        werkelijkLijst.forEach(naam => {
          if (scorerMatch(voorspeldeTekst, naam)) {
            totalen[speler].scorers += 1;
            totalen[speler].totaal += 3;
          }
        });
      }
    });
  });
  return totalen;
}

async function updateGokstandBadge() {
  const btn = document.getElementById("gokstand-badge");
  if (!btn) return;
  const speler = actiefGebruiker();
  if (!speler) { btn.classList.add("hidden"); return; }
  const matches = await laadAlleResultaten();
  const totalen = berekenPuntenPerSpeler(matches);
  const pt = totalen[speler] ? totalen[speler].totaal : 0;
  btn.textContent = pt;
  btn.classList.toggle("hidden", pt === 0);
}

async function renderGokstand() {
  const lijst = document.getElementById("gokstand-lijst");
  lijst.innerHTML = `<p style="text-align:center;color:#666;padding:1rem">Laden...</p>`;

  const matches = await laadAlleResultaten();
  const totalen = berekenPuntenPerSpeler(matches);
  const spelers = laadGebruikers();

  if (spelers.length === 0) {
    lijst.innerHTML = `<p style="text-align:center;color:#666;padding:1rem">Voeg spelers toe om een stand te zien.</p>`;
    return;
  }

  const gesorteerd = spelers
    .map(s => ({ naam: s, ...totalen[s] }))
    .sort((a, b) => b.totaal - a.totaal);

  // Voorspellingen per speler verzamelen (incl. komende wedstrijden)
  const matchInfo = await laadAlleMatchInfo();
  const voorspellingenPerSpeler = {};
  spelers.forEach(s => voorspellingenPerSpeler[s] = []);
  Object.entries(alleVoorspellingen || {}).forEach(([mid, perSpeler]) => {
    const m = matchInfo[mid];
    Object.entries(perSpeler || {}).forEach(([speler, v]) => {
      if (!voorspellingenPerSpeler[speler]) return;
      const vT = parseInt(v.thuisScore, 10);
      const vU = parseInt(v.uitScore, 10);
      if (isNaN(vT) || isNaN(vU)) return;
      voorspellingenPerSpeler[speler].push({
        datum:      (m && m.datum) || '',
        thuis:      (m && m.thuis) || '(onbekend)',
        uit:        (m && m.uit) || '(onbekend)',
        thuisLogo:  (m && m.thuisLogo) || '',
        uitLogo:    (m && m.uitLogo) || '',
        vT, vU,
        wT:         m && m.thuisScore != null ? m.thuisScore : null,
        wU:         m && m.uitScore   != null ? m.uitScore   : null,
      });
    });
  });
  // Sorteer elke spelers-lijst: gespeelde wedstrijden eerst (nieuwste boven)
  Object.values(voorspellingenPerSpeler).forEach(lst => {
    lst.sort((a, b) => (b.datum || '').localeCompare(a.datum || ''));
  });

  const voorspellingenHTML = gesorteerd.map(r => {
    const lst = voorspellingenPerSpeler[r.naam] || [];
    if (lst.length === 0) return '';
    const rijen = lst.map(d => {
      const heeftResultaat = d.wT != null && d.wU != null;
      const uitslagHTML = heeftResultaat
        ? `<span class="vp-werkelijk">${d.wT}–${d.wU}</span>`
        : `<span class="vp-wacht">—</span>`;
      return `
        <div class="vp-rij">
          <span class="vp-datum">${escapeHTML(d.datum)}</span>
          <span class="vp-wedstrijd">
            <img src="${d.thuisLogo}" alt="" onerror="this.style.display='none'" class="vp-logo" />
            <span class="vp-club">${escapeHTML(d.thuis)}</span>
            <span class="vp-voorspel">${d.vT}–${d.vU}</span>
            <span class="vp-club">${escapeHTML(d.uit)}</span>
            <img src="${d.uitLogo}" alt="" onerror="this.style.display='none'" class="vp-logo" />
          </span>
          ${uitslagHTML}
        </div>
      `;
    }).join('');
    return `
      <div class="vp-speler-blok">
        <h4 class="vp-speler-naam">${escapeHTML(r.naam)}</h4>
        ${rijen}
      </div>
    `;
  }).join('');

  lijst.innerHTML = `
    <table class="gokstand-tabel">
      <thead>
        <tr>
          <th>#</th>
          <th>Speler</th>
          <th>Punten</th>
          <th title="Exacte score (5 pt)">EX</th>
          <th title="Juiste uitslag (2 pt)">UI</th>
          <th title="Goede scorer (3 pt)">SC</th>
        </tr>
      </thead>
      <tbody>
        ${gesorteerd.map((r, i) => {
          const kl = i === 0 ? 'goud' : i === 1 ? 'zilver' : i === 2 ? 'brons' : '';
          return `
            <tr class="${kl}">
              <td>${i+1}</td>
              <td class="speler">${escapeHTML(r.naam)}</td>
              <td class="punten">${r.totaal}</td>
              <td>${r.exact}</td>
              <td>${r.uitslag}</td>
              <td>${r.scorers}</td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>
    ${voorspellingenHTML ? `<h3 class="vp-kop">Voorspellingen per speler</h3>${voorspellingenHTML}` : ''}
  `;
}

async function laadScorersJson() {
  try {
    const resp = await fetch("data/scorers.json?t=" + Date.now());
    if (!resp.ok) return {};
    return await resp.json();
  } catch (e) {
    return {};
  }
}

async function laadGokstandEnStart() {
  alleVoorspellingen = await fbVoorspelAllesLees();
  const fbWerkelijk = await fbWerkelijkAllesLees();
  const autoScorers = await laadScorersJson();
  // Auto-opgehaalde scorers als basis, handmatige (Firebase) mag overschrijven
  werkelijkeScorers = Object.assign({}, autoScorers, fbWerkelijk);
  startGokstandSync();
  // Upload lokale voorspellingen van huidige speler naar Firebase (voor de leaderboard)
  uploadLokaleVoorspellingen();
  updateGokstandBadge();
}

function uploadLokaleVoorspellingen() {
  const speler = actiefGebruiker();
  if (!speler) return;
  // Ajax
  try {
    const aj = JSON.parse(localStorage.getItem(`olliebet-voorspellingen-ajax-${speler}`) || "{}");
    for (const [mid, v] of Object.entries(aj)) fbVoorspelSchrijf(mid, speler, v);
  } catch(e) {}
  // Clubs (inc favorieten)
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith("olliebet-club-") || !k.endsWith(`-${speler}`)) continue;
    try {
      const obj = JSON.parse(localStorage.getItem(k) || "{}");
      for (const [mid, v] of Object.entries(obj)) fbVoorspelSchrijf(mid, speler, v);
    } catch(e) {}
  }
}

// Amateurteams waarvoor wij een eigen scraper hebben.
// Wordt geladen uit data/afc-teams.json (door de workflow automatisch
// gevuld met ALLE AFC teams — senioren, jeugd, vrouwen, meisjes,
// veteranen). Per team:
//   basis = afc.nl slug (gebruikt voor data/afc-teams/<slug>-…)
//   naam  = zichtbare naam (bv. "AFC JO11-4")
//   land  = "Amateur · AFC · <soort>"
let gescrapedeAmateurTeams = [];

async function laadAfcTeams() {
  if (gescrapedeAmateurTeams.length) return;
  try {
    const res = await fetch(`data/afc-teams.json?t=${Date.now()}`);
    if (!res.ok) return;
    const lijst = await res.json();
    gescrapedeAmateurTeams = lijst.map(t => ({
      basis: t.slug,
      naam:  t.naam,
      land:  `Amateur · AFC · ${t.soort || ''}`.replace(/ · $/, ''),
    }));
  } catch (e) {
    // Laat leeg — zoekresultaten tonen dan geen AFC teams.
  }
}

async function laadClubsLijst() {
  if (clubsLijst) return;
  await laadAfcTeams();
  try {
    const [proRes, amateurRes] = await Promise.all([
      fetch(`data/clubs.json?t=${Date.now()}`),
      fetch(`data/amateur-clubs.json?t=${Date.now()}`).catch(() => null),
    ]);
    const pro = await proRes.json();
    let amateur = [];
    if (amateurRes && amateurRes.ok) {
      const ruw = await amateurRes.json();
      amateur = ruw.map(c => ({
        id: `amateur-${c.naam.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        naam: c.naam,
        logo: '',
        land: `Amateur · ${c.provincie}`,
        provincie: c.provincie,
        wiki: c.wiki || c.naam,
        amateur: true,
      }));
    }
    // Gescrapede teams als eigen entries (logo: AFC)
    const gescraped = gescrapedeAmateurTeams.map(t => ({
      id: `scraped-${t.basis}`,
      naam: t.naam,
      logo: 'images/afc.png',
      land: t.land,
      basis: t.basis,
      amateurScraper: true,
    }));
    clubsLijst = [...gescraped, ...pro, ...amateur];
  } catch(e) {
    clubsLijst = [];
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const input = document.getElementById("club-zoek-input");
  input.addEventListener("input", e => {
    clearTimeout(zoekTimeout);
    const q = e.target.value.trim();
    if (q.length < 2) {
      document.getElementById("club-zoek-resultaten").classList.add("hidden");
      return;
    }
    zoekTimeout = setTimeout(() => zoekClubs(q), 200);
  });

  document.addEventListener("click", e => {
    if (!document.getElementById("club-zoek").contains(e.target)) {
      document.getElementById("club-zoek-resultaten").classList.add("hidden");
    }
  });
});

async function zoekClubs(query) {
  await laadClubsLijst();
  const q = query.toLowerCase();
  const matches = clubsLijst.filter(c => c.naam.toLowerCase().includes(q));
  // Sorteer: 1) gescrapede amateurteams eerst (echte data!), 2) start-match boven contains-match,
  // 3) pro boven generieke amateurclubs (zonder scraper), 4) alfabetisch.
  matches.sort((a, b) => {
    const aPrio = a.amateurScraper ? 0 : (a.amateur ? 2 : 1);
    const bPrio = b.amateurScraper ? 0 : (b.amateur ? 2 : 1);
    if (aPrio !== bPrio) return aPrio - bPrio;
    const aStart = a.naam.toLowerCase().startsWith(q) ? 0 : 1;
    const bStart = b.naam.toLowerCase().startsWith(q) ? 0 : 1;
    if (aStart !== bStart) return aStart - bStart;
    return a.naam.localeCompare(b.naam);
  });
  toonZoekResultaten(matches);
}

function toonZoekResultaten(clubs) {
  const container = document.getElementById("club-zoek-resultaten");
  container.innerHTML = "";
  if (clubs.length === 0) {
    container.innerHTML = `<div class="zoek-geen">Geen clubs gevonden</div>`;
    container.classList.remove("hidden");
    return;
  }
  clubs.slice(0, 8).forEach(club => {
    const item = document.createElement("div");
    item.className = "zoek-item";
    const favKlasse = isFavoriet(club.id) ? " favoriet" : "";
    item.innerHTML = `
      ${club.logo ? `<img src="${club.logo}" alt="" onerror="this.style.display='none'" />` : ''}
      <span class="zoek-naam">${escapeHTML(club.naam)}</span>
      <span class="zoek-land">${escapeHTML(club.land || '')}</span>
      <button class="zoek-ster${favKlasse}" title="Zet op homepagina">★</button>
    `;
    item.onclick = () => kiesClub(club);
    const ster = item.querySelector(".zoek-ster");
    ster.onclick = (e) => {
      e.stopPropagation();
      toggleFavoriet(club);
      ster.classList.toggle("favoriet", isFavoriet(club.id));
    };
    container.appendChild(item);
  });
  container.classList.remove("hidden");
}

async function kiesClub(club) {
  gekozenClub = club;
  gekozenClubId = club.id;
  document.getElementById("club-zoek-input").value = club.naam;
  document.getElementById("club-zoek-resultaten").classList.add("hidden");
  document.getElementById("club-sectie-titel").textContent = `Komende ${club.naam} wedstrijden`;
  document.getElementById("club-sectie").classList.remove("hidden");
  document.getElementById("club-wedstrijden").innerHTML =
    `<p style="color:#666;text-align:center">Laden...</p>`;

  // Gescraped amateur team (eigen scraper, AFC team): laad uit lokale JSON
  if (club.amateurScraper) {
    try {
      const res = await fetch(`data/afc-teams/${club.basis}-matches.json?t=${Date.now()}`);
      clubWedstrijden = res.ok ? await res.json() : [];
    } catch (e) {
      clubWedstrijden = [];
    }
    renderClubWedstrijden();
    return;
  }

  // Amateur clubs zonder eigen scraper: toon placeholder
  if (club.amateur) {
    clubWedstrijden = [];
    await toonAmateurInfo(club);
    return;
  }

  try {
    if (!clubsMatches) {
      const res = await fetch(`data/clubs-matches.json?t=${Date.now()}`);
      clubsMatches = await res.json();
    }
    const lokaal = clubsMatches[String(club.id)];
    if (lokaal && lokaal.length > 0) {
      clubWedstrijden = lokaal.slice();
    } else {
      // Fallback: directe API-call (werkt op localhost)
      try {
        const res = await fetch(
          `https://api.football-data.org/v4/teams/${club.id}/matches?status=SCHEDULED,TIMED`,
          { headers: { 'X-Auth-Token': FOOTBALL_API_KEY } }
        );
        const data = await res.json();
        clubWedstrijden = (data.matches || []).map(m => ({
          id:        m.id,
          datum:     formatDatum(m.utcDate),
          thuis:     m.homeTeam.name,
          thuisLogo: m.homeTeam.crest || '',
          uit:       m.awayTeam.name,
          uitLogo:   m.awayTeam.crest || '',
        }));
      } catch (e) {
        clubWedstrijden = [];
      }
    }

    // Merge ESPN-schedule: bevat óók CL-kwalificatie, KNVB-beker,
    // internationale wedstrijden en oefenpotten (football-data free tier
    // laat die vaak weg). Volledig client-side, geen API-key nodig.
    if (club.competitie) {
      try {
        const extra = await fetchEspnClubMatches(club.competitie, club.naam);
        const key = w => {
          const d = parseNlDatum(w.datum);
          const dag = d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : (w.datum || '');
          return `${dag}|${normTeam(w.thuis)}|${normTeam(w.uit)}`;
        };
        const bestaand = new Set(clubWedstrijden.map(key));
        for (const w of extra) {
          if (!bestaand.has(key(w))) {
            clubWedstrijden.push(w);
            bestaand.add(key(w));
          }
        }
        // Sorteer chronologisch
        clubWedstrijden.sort((a, b) => {
          const da = parseNlDatum(a.datum)?.getTime() || 0;
          const db = parseNlDatum(b.datum)?.getTime() || 0;
          return da - db;
        });
      } catch (e) { /* zonder ESPN werken we door met alleen lokaal */ }
    }

    renderClubWedstrijden();
  } catch(e) {
    document.getElementById("club-wedstrijden").innerHTML =
      `<p style="color:#666;text-align:center">Kon wedstrijden niet laden.</p>`;
  }
}

// ── ESPN client-side match merge ─────────────────────────────
// Voor pro-clubs vullen we de wedstrijdenlijst aan met álle
// wedstrijden uit de ESPN team-schedule (dus ook cup, CL-kwalificatie,
// internationaal, friendlies). ESPN heeft geen API-key nodig.
const espnTeamsCache = {}; // league → [{id, name}]

async function laadEspnTeams(league) {
  if (espnTeamsCache[league]) return espnTeamsCache[league];
  try {
    const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/teams`);
    const data = await res.json();
    const list = [];
    for (const s of (data.sports || [])) {
      for (const l of (s.leagues || [])) {
        for (const t of (l.teams || [])) {
          const team = t.team || t;
          if (team.id && team.displayName) {
            list.push({
              id: team.id,
              name: team.displayName,
              short: team.shortDisplayName || '',
              abbr: team.abbreviation || '',
            });
          }
        }
      }
    }
    espnTeamsCache[league] = list;
    return list;
  } catch (e) {
    espnTeamsCache[league] = [];
    return [];
  }
}

async function vindEspnTeamId(competitie, clubNaamStr) {
  const league = ESPN_LEAGUE[competitie];
  if (!league) return null;
  const teams = await laadEspnTeams(league);
  const want = normTeam(clubNaamStr);
  if (!want) return null;
  const exact = teams.find(t => normTeam(t.name) === want);
  if (exact) return exact.id;
  const bevat = teams.find(t => {
    const n = normTeam(t.name);
    return n.includes(want) || want.includes(n);
  });
  return bevat?.id || null;
}

async function fetchEspnClubMatches(competitie, clubNaamStr) {
  const league = ESPN_LEAGUE[competitie];
  if (!league) return [];
  const teamId = await vindEspnTeamId(competitie, clubNaamStr);
  if (!teamId) return [];
  try {
    const res = await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/teams/${teamId}/schedule`);
    const data = await res.json();
    const nu = Date.now();
    const events = (data.events || []).filter(e => {
      if (!e || !e.date) return false;
      // toekomstige of nu bezig (tot 4u na starttijd)
      return new Date(e.date).getTime() > nu - 4 * 3600 * 1000;
    });
    return events.map(e => {
      const comp = e.competitions?.[0] || {};
      const cs = comp.competitors || [];
      const home = cs.find(c => c.homeAway === 'home')?.team || {};
      const away = cs.find(c => c.homeAway === 'away')?.team || {};
      const homeLogo = home.logos?.[0]?.href || home.logo || '';
      const awayLogo = away.logos?.[0]?.href || away.logo || '';
      const toernooi = e.league?.name || e.season?.slug || comp.notes?.[0]?.headline || '';
      return {
        id:        `espn-${e.id}`,
        datum:     formatDatum(e.date),
        thuis:     clubNaam(home.displayName || ''),
        thuisLogo: homeLogo,
        uit:       clubNaam(away.displayName || ''),
        uitLogo:   awayLogo,
        toernooi,
      };
    });
  } catch (e) {
    return [];
  }
}

// Plaatshouder voor amateurclubs zonder eigen scraper
async function toonAmateurInfo(club) {
  const container = document.getElementById("club-wedstrijden");
  container.innerHTML = `
    <div class="amateur-info">
      <h3>${escapeHTML(club.naam)}</h3>
      <p class="amateur-beschr">Amateurclub uit ${escapeHTML(club.provincie || 'Nederland')}</p>
      <p class="amateur-extract">
        Wedstrijden en stand van amateurclubs zijn niet via een gratis publieke
        API beschikbaar. Voor specifieke clubs (zoals AFC JO11-4) kan een
        eigen scraper worden toegevoegd. Laat weten welke amateurclub je
        wilt toevoegen.
      </p>
    </div>
  `;
}

function renderClubWedstrijden() {
  const container  = document.getElementById("club-wedstrijden");
  const opgeslagen = JSON.parse(localStorage.getItem(sleutelClub(gekozenClubId)) || "{}");
  container.innerHTML = "";

  if (clubWedstrijden.length === 0) {
    container.innerHTML = `<p style="color:#666;text-align:center">Geen geplande wedstrijden gevonden.</p>`;
    return;
  }

  clubWedstrijden.forEach((w, i) => {
    const v   = opgeslagen[w.id] || {};
    const div = document.createElement("div");
    div.className = "ajax-wedstrijd";
    div.innerHTML = `
      <span class="datum">${w.datum}${w.toernooi ? ` <span class="toernooi-badge">${escapeHTML(w.toernooi)}</span>` : ''}</span>
      <div class="ajax-match">
        <div class="club-blok-klein">
          <img src="${w.thuisLogo}" alt="${w.thuis}" onerror="this.style.display='none'" />
          <span>${w.thuis}</span>
          <input class="scorer-input" type="text" placeholder="Scorers..." value="${v.thuisScorers ?? ""}" id="club-scorers-thuis-${i}" />
        </div>
        <div class="score-midden-klein">
          <input type="number" min="0" max="20" placeholder="0" value="${v.thuisScore ?? ""}" id="club-thuis-${i}" />
          <span>–</span>
          <input type="number" min="0" max="20" placeholder="0" value="${v.uitScore ?? ""}" id="club-uit-${i}" />
        </div>
        <div class="club-blok-klein rechts">
          <img src="${w.uitLogo}" alt="${w.uit}" onerror="this.style.display='none'" />
          <span>${w.uit}</span>
          <input class="scorer-input" type="text" placeholder="Scorers..." value="${v.uitScorers ?? ""}" id="club-scorers-uit-${i}" />
        </div>
      </div>
      ${gekozenClub && gekozenClub.competitie ? maakOpstellingHTML(`club-${i}`) : ''}
    `;
    container.appendChild(div);
    if (gekozenClub && gekozenClub.competitie) {
      bindOpstelling(`club-${i}`, gekozenClub.competitie, w);
    }
  });

  const btn = document.createElement("button");
  btn.textContent = "Sla voorspellingen op";
  btn.onclick = slaClubOp;
  container.appendChild(btn);
}

// ── Opstellingen via ESPN ──────────────────────────────────────
// ESPN heeft een open scoreboard/summary endpoint met lineups (gratis,
// geen key). We mappen onze football-data competition codes naar de
// ESPN league code en zoeken het event op datum + teamnamen.
const ESPN_LEAGUE = {
  PL: 'eng.1', PD: 'esp.1', BL1: 'ger.1', SA: 'ita.1', FL1: 'fra.1',
  DED: 'ned.1', PPL: 'por.1', BSA: 'bra.1', ELC: 'eng.2',
  CL: 'uefa.champions', EL: 'uefa.europa',
};

function normTeam(s) {
  return (s || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(fc|sc|afc|vv|de|the|club|sv|cf|ac|as|ssc|rc|cd|sd|ud)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function maakOpstellingHTML(uid) {
  return `
    <button class="opstelling-btn" id="ops-btn-${uid}">📋 Toon opstellingen</button>
    <div class="opstelling-wrap hidden" id="opstelling-${uid}"></div>
  `;
}

function bindOpstelling(uid, competitie, wedstrijd) {
  const btn = document.getElementById(`ops-btn-${uid}`);
  if (!btn) return;
  btn.addEventListener("click", () => toggleOpstelling(uid, btn, competitie, wedstrijd));
}

async function fetchOpstelling(competitie, wedstrijd) {
  const league = ESPN_LEAGUE[competitie];
  if (!league) return { fout: 'Competitie niet ondersteund door ESPN.' };
  const d = parseNlDatum(wedstrijd.datum);
  if (!d) return { fout: 'Datum onbekend.' };
  // ESPN scoreboard accepteert YYYYMMDD; pak een 2-dagen window voor
  // tijdzone-verschillen.
  const ymd = (dd) => `${dd.getFullYear()}${String(dd.getMonth()+1).padStart(2,'0')}${String(dd.getDate()).padStart(2,'0')}`;
  const dayBefore = new Date(d.getTime() - 24*3600*1000);
  const dayAfter  = new Date(d.getTime() + 24*3600*1000);
  const dates = [ymd(dayBefore), ymd(d), ymd(dayAfter)];
  const want = normTeam(wedstrijd.thuis) + normTeam(wedstrijd.uit);
  let event = null;
  for (const ds of dates) {
    try {
      const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/scoreboard?dates=${ds}`;
      const data = await (await fetch(url)).json();
      for (const ev of data.events || []) {
        const cs = ev.competitions?.[0]?.competitors || [];
        const home = cs.find(c => c.homeAway === 'home')?.team?.displayName || '';
        const away = cs.find(c => c.homeAway === 'away')?.team?.displayName || '';
        const key1 = normTeam(home) + normTeam(away);
        const key2 = normTeam(away) + normTeam(home);
        if (key1 === want || key2 === want
            || key1.includes(normTeam(wedstrijd.thuis)) && key1.includes(normTeam(wedstrijd.uit))) {
          event = ev;
          break;
        }
      }
      if (event) break;
    } catch (e) { /* probeer volgende datum */ }
  }
  if (!event) return { fout: 'Wedstrijd niet gevonden bij ESPN.' };
  try {
    const sumUrl = `https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/summary?event=${event.id}`;
    const sum = await (await fetch(sumUrl)).json();
    const rosters = sum.rosters || [];
    if (rosters.length && rosters.some(r => (r.roster || []).length)) {
      return { rosters };
    }
    // Geen bevestigde opstelling → val terug op verwachte opstelling
    // op basis van de laatste wedstrijd van elk team.
    const comps = event.competitions?.[0]?.competitors || [];
    const teams = comps.map(c => ({
      id: c.team?.id,
      naam: c.team?.displayName || '',
      thuisUit: c.homeAway,
    }));
    // Houd thuis vóór uit voor consistente volgorde
    teams.sort((a, b) => (a.thuisUit === 'home' ? -1 : 1));
    const verwachteRosters = [];
    for (const t of teams) {
      if (!t.id) continue;
      const last = await fetchLastTeamLineup(league, t.id);
      if (last) {
        verwachteRosters.push({
          team: { displayName: t.naam },
          formation: last.formation || '',
          roster: last.roster,
          _label: last.label,
        });
      }
    }
    if (verwachteRosters.length) {
      return { rosters: verwachteRosters, verwacht: true };
    }
    return { fout: 'Opstelling nog niet bekend (komt vaak ~1 uur voor aftrap).' };
  } catch (e) {
    return { fout: 'Kon opstelling niet ophalen.' };
  }
}

// Haal de laatste afgeronde wedstrijd van een team op en geef de
// opstelling van dat team terug (voor "verwachte opstelling").
async function fetchLastTeamLineup(league, teamId) {
  try {
    const schedUrl = `https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/teams/${teamId}/schedule`;
    const sched = await (await fetch(schedUrl)).json();
    const events = sched.events || [];
    const now = Date.now();
    const past = events
      .filter(e => e && e.date && new Date(e.date).getTime() < now)
      .sort((a, b) => new Date(b.date) - new Date(a.date));
    for (const ev of past.slice(0, 6)) {
      try {
        const sumUrl = `https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/summary?event=${ev.id}`;
        const sum = await (await fetch(sumUrl)).json();
        const rosters = sum.rosters || [];
        const mine = rosters.find(r => String(r.team?.id) === String(teamId));
        if (!mine || !(mine.roster || []).length) continue;
        // Vind tegenstander-naam
        const comps = sum.header?.competitions?.[0]?.competitors
                   || sum.competitions?.[0]?.competitors
                   || [];
        const opp = comps.find(c => String(c.team?.id) !== String(teamId))?.team?.displayName || '';
        const d = new Date(ev.date);
        const dStr = `${String(d.getDate()).padStart(2,'0')}-${String(d.getMonth()+1).padStart(2,'0')}`;
        return {
          roster: mine.roster,
          formation: mine.formation || '',
          label: opp ? `laatste wedstrijd: ${opp} (${dStr})` : `laatste wedstrijd (${dStr})`,
        };
      } catch (e) { /* probeer volgende */ }
    }
  } catch (e) { /* niets */ }
  return null;
}

async function toggleOpstelling(uid, btn, competitie, wedstrijd) {
  const wrap = document.getElementById(`opstelling-${uid}`);
  if (!wrap) return;
  if (!wrap.classList.contains("hidden")) {
    wrap.classList.add("hidden");
    btn.textContent = "📋 Toon opstellingen";
    return;
  }
  wrap.classList.remove("hidden");
  wrap.innerHTML = `<p style="text-align:center;color:#666;padding:10px">Opstelling laden…</p>`;
  btn.textContent = "📋 Verberg opstellingen";
  const result = await fetchOpstelling(competitie, wedstrijd);
  if (result.fout) {
    wrap.innerHTML = `<p style="text-align:center;color:#888;padding:10px">${escapeHTML(result.fout)}</p>`;
    return;
  }
  const banner = result.verwacht
    ? `<div class="ops-verwacht">⚠️ Verwachte opstelling — gebaseerd op de laatste wedstrijd van elk team. Bevestigde opstelling verschijnt ~1 uur voor aftrap.</div>`
    : '';
  wrap.innerHTML = banner + result.rosters.map(r => {
    const teamNaam = (r.team || {}).displayName || '';
    const formatie = r.formation ? ` — ${r.formation}` : '';
    const sublabel = r._label ? `<div class="ops-sublabel">${escapeHTML(r._label)}</div>` : '';
    const starters = (r.roster || []).filter(p => p.starter);
    const bench    = (r.roster || []).filter(p => !p.starter);
    const lijstA = starters.length ? starters : (r.roster || []).slice(0, 11);
    const lijstB = starters.length ? bench    : (r.roster || []).slice(11);
    const speler = (p) => {
      const naam = (p.athlete || {}).displayName || '';
      const pos  = (p.position && p.position.abbreviation) || '';
      const rug  = p.jersey || '';
      return `<li><span class="ops-rug">${escapeHTML(rug)}</span> <span class="ops-naam">${escapeHTML(naam)}</span> <span class="ops-pos">${escapeHTML(pos)}</span></li>`;
    };
    return `
      <div class="ops-team">
        <h4>${escapeHTML(teamNaam)}${escapeHTML(formatie)}</h4>
        ${sublabel}
        <ul class="ops-lijst ops-starters">${lijstA.map(speler).join('')}</ul>
        ${lijstB.length ? `<details class="ops-bank"><summary>Bank (${lijstB.length})</summary><ul class="ops-lijst">${lijstB.map(speler).join('')}</ul></details>` : ''}
      </div>
    `;
  }).join('');
}

function slaClubOp() {
  const data = {};
  const speler = actiefGebruiker();
  clubWedstrijden.forEach((w, i) => {
    const v = {
      thuisScore:   document.getElementById(`club-thuis-${i}`).value,
      uitScore:     document.getElementById(`club-uit-${i}`).value,
      thuisScorers: document.getElementById(`club-scorers-thuis-${i}`).value,
      uitScorers:   document.getElementById(`club-scorers-uit-${i}`).value,
    };
    data[w.id] = v;
    fbVoorspelSchrijf(w.id, speler, v);
  });
  localStorage.setItem(sleutelClub(gekozenClubId), JSON.stringify(data));
  const btn = document.querySelector("#club-wedstrijden button");
  btn.textContent = "✅ Opgeslagen!";
  setTimeout(() => btn.textContent = "Sla voorspellingen op", 2500);
  updateGokstandBadge();
}

// ── Init ──────────────────────────────────────────────────────

renderGebruikers();
renderFavorieten();
updateLiveMinuten();
setInterval(updateLiveMinuten, 60000);
// Ajax + AFC JO11-4 staan niet meer op het beginscherm; de zoekbalk
// haalt hun data ad hoc op als je ze kiest. Geen vaste interval nodig.

// Firebase: laad spelerslijst bij opstarten en blijf in sync
(async () => {
  const remote = await fbLees();
  if (remote !== null) {
    localStorage.setItem("olliebet-gebruikers", JSON.stringify(remote));
    renderGebruikers();
  }
  startFirebaseSync();
  laadChatEnStart();
  laadGokstandEnStart();
})();

// Chat: Enter-toets versturen
(function bindChatEnter() {
  const inp = document.getElementById("chat-input");
  if (inp) {
    inp.addEventListener("keydown", e => {
      if (e.key === "Enter") {
        e.preventDefault();
        verstuurBericht();
      }
    });
  }
})();

// ── Toegangscode ─────────────────────────────────────────────
const TOEGANGSCODE = "1011";

function controleerCode() {
  const input = document.getElementById("code-input");
  const fout  = document.getElementById("code-fout");
  if (input.value === TOEGANGSCODE) {
    sessionStorage.setItem("olliebet-toegang", "ja");
    document.getElementById("code-gate").classList.add("hidden");
    toonAppKeuze();
    toonChatbot();
  } else {
    fout.classList.remove("hidden");
    input.value = "";
    input.focus();
  }
}

function toonAppKeuze() {
  document.getElementById("app-chooser").classList.remove("hidden");
  document.getElementById("voetbal-app").classList.add("hidden");
  const boeken = document.getElementById("boeken-app");
  if (boeken) boeken.classList.add("hidden");
  toonChatbot();
}

function toonChatbot() {
  const cb = document.getElementById("chatbot");
  if (cb) cb.classList.remove("hidden");
}

function kiesApp(app) {
  sessionStorage.setItem("olliebet-app", app);
  document.getElementById("app-chooser").classList.add("hidden");
  const boeken = document.getElementById("boeken-app");
  const bakken = document.getElementById("bakken-app");
  const voetbal = document.getElementById("voetbal-app");
  if (boeken) boeken.classList.add("hidden");
  if (bakken) bakken.classList.add("hidden");
  if (voetbal) voetbal.classList.add("hidden");
  if (app === "voetbal" && voetbal) {
    voetbal.classList.remove("hidden");
  } else if (app === "boeken" && boeken) {
    boeken.classList.remove("hidden");
    toonBoekSchermNaInloggen();
  } else if (app === "bakken" && bakken) {
    bakken.classList.remove("hidden");
    toonBakkenSchermNaInloggen();
  }
}

function terugNaarKeuze() {
  sessionStorage.removeItem("olliebet-app");
  toonAppKeuze();
}

// ── AI Boekenschrijver ───────────────────────────────────────
// Zet hieronder de URL van je Cloudflare Worker (zie cloudflare-worker/README.md)
// Zolang hier "" staat, laat de app een nette foutmelding zien.
const BOEKEN_WORKER_URL = "https://olliebet-boek.olivierzonderwijk.workers.dev";
const BOEKEN_GENRES = [
  { id: "leerzaam", emoji: "📚", naam: "Leerzaam boek",     leeftijd: "alle leeftijden", beschrijving: "Bijv. hoe wordt water gereinigd, hoe werkt een vulkaan, waarom slapen we?", kleur: "#22c55e" },
  { id: "avontuur", emoji: "🗺️", naam: "Avontuur",          leeftijd: "7 – 13 jaar",      beschrijving: "Spannende tochten, verborgen schatten en helden die alles durven.",         kleur: "#3b82f6" },
  { id: "thriller", emoji: "🔪", naam: "Thriller",          leeftijd: "13 – 17 jaar",     beschrijving: "Mysteries, achtervolgingen en plotwendingen die je niet ziet aankomen.",   kleur: "#f59e0b" },
  { id: "roman",    emoji: "💔", naam: "Roman",             leeftijd: "18+",              beschrijving: "Verhalen over liefde, verlies en het echte leven.",                        kleur: "#ec4899" },
];

// ── Boek-login (eenvoudige user accounts in Firebase) ─────────
const BOEK_GEBRUIKER_KEY = "olliebet-boek-gebruiker";
const BOEK_SALT = "olliebet-boek-2026-x7p"; // app-wide salt, niet geheim

function boekNaamSleutel(naam) {
  // Firebase key-safe: lowercase, alleen letters/cijfers/underscore
  return (naam || "").toLowerCase().trim().replace(/[^a-z0-9]/g, "_").slice(0, 40);
}

async function hashWachtwoord(w) {
  const bytes = new TextEncoder().encode(BOEK_SALT + "|" + w);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, "0")).join("");
}

function huidigeBoekGebruiker() {
  try {
    const raw = localStorage.getItem(BOEK_GEBRUIKER_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch { return null; }
}

function slaBoekGebruikerOp(gebruiker) {
  localStorage.setItem(BOEK_GEBRUIKER_KEY, JSON.stringify(gebruiker));
}

function toonBoekSchermNaInloggen() {
  const auth   = document.getElementById("boeken-auth");
  const layout = document.getElementById("boeken-layout");
  const sub    = document.getElementById("boeken-sub");
  const userBalk = document.getElementById("boeken-user");
  const userNaam = document.getElementById("boeken-user-naam");
  if (!auth || !layout) return;

  const u = huidigeBoekGebruiker();
  if (u && u.naam) {
    auth.classList.add("hidden");
    layout.classList.remove("hidden");
    if (sub) sub.textContent = "Kies een genre om te beginnen";
    if (userBalk) userBalk.classList.remove("hidden");
    if (userNaam) userNaam.textContent = "Ingelogd als " + u.naam;
    huidigBoek = null;
    renderBoekenGenres();
  } else {
    auth.classList.remove("hidden");
    layout.classList.add("hidden");
    if (sub) sub.textContent = "Log in om boeken te maken";
    if (userBalk) userBalk.classList.add("hidden");
    toonBoekAuth("login");
  }
}

function toonBoekAuth(modus) {
  const el = document.getElementById("boeken-auth");
  if (!el) return;
  const fout = `<div class="boek-auth-fout hidden" id="boek-auth-fout"></div>`;
  if (modus === "register") {
    el.innerHTML = `
      <div class="boek-auth-vak">
        <h2 class="boek-auth-titel">Account aanmaken</h2>
        <input type="text" id="boek-auth-naam" class="boek-auth-input" placeholder="Gebruikersnaam" autocomplete="username" maxlength="30" />
        <input type="password" id="boek-auth-ww" class="boek-auth-input" placeholder="Wachtwoord (min. 4 tekens)" autocomplete="new-password" />
        <input type="password" id="boek-auth-ww2" class="boek-auth-input" placeholder="Herhaal wachtwoord" autocomplete="new-password" />
        <button class="boek-auth-knop" onclick="doeBoekRegister()">Account aanmaken</button>
        ${fout}
        <a class="boek-auth-wissel" onclick="toonBoekAuth('login')">of log in met bestaand account</a>
      </div>`;
  } else {
    el.innerHTML = `
      <div class="boek-auth-vak">
        <input type="text" id="boek-auth-naam" class="boek-auth-input" placeholder="Gebruikersnaam" autocomplete="username" maxlength="30" />
        <input type="password" id="boek-auth-ww" class="boek-auth-input" placeholder="Wachtwoord" autocomplete="current-password" />
        <button class="boek-auth-knop" onclick="doeBoekLogin()">Inloggen</button>
        ${fout}
        <a class="boek-auth-wissel" onclick="toonBoekAuth('register')">of maak een account aan</a>
      </div>`;
  }
  // Enter = submit
  setTimeout(() => {
    const inputs = el.querySelectorAll("input");
    inputs.forEach(inp => {
      inp.addEventListener("keydown", e => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (modus === "register") doeBoekRegister(); else doeBoekLogin();
        }
      });
    });
    const naam = document.getElementById("boek-auth-naam");
    if (naam) naam.focus();
  }, 20);
}

function boekAuthFout(tekst) {
  const el = document.getElementById("boek-auth-fout");
  if (!el) return;
  el.textContent = tekst;
  el.classList.remove("hidden");
}

async function doeBoekRegister() {
  const naam = (document.getElementById("boek-auth-naam")?.value || "").trim();
  const ww   = document.getElementById("boek-auth-ww")?.value || "";
  const ww2  = document.getElementById("boek-auth-ww2")?.value || "";
  if (naam.length < 2) return boekAuthFout("Vul een gebruikersnaam in (min. 2 tekens).");
  if (ww.length < 4)   return boekAuthFout("Wachtwoord moet minimaal 4 tekens zijn.");
  if (ww !== ww2)      return boekAuthFout("De wachtwoorden komen niet overeen.");
  const sleutel = boekNaamSleutel(naam);
  if (!sleutel) return boekAuthFout("Ongeldige gebruikersnaam — gebruik letters/cijfers.");

  try {
    const res = await fetch(`${FIREBASE_URL}/boek-gebruikers/${sleutel}.json`);
    const bestaand = await res.json();
    if (bestaand) return boekAuthFout("Deze gebruikersnaam bestaat al — kies een andere of log in.");
    const hash = await hashWachtwoord(ww);
    await fetch(`${FIREBASE_URL}/boek-gebruikers/${sleutel}.json`, {
      method: "PUT",
      body: JSON.stringify({ naam, hash, aangemaakt: Date.now() }),
    });
    slaBoekGebruikerOp({ naam, sleutel });
    toonBoekSchermNaInloggen();
  } catch (err) {
    boekAuthFout("Er ging iets mis — probeer het nog eens.");
  }
}

async function doeBoekLogin() {
  const naam = (document.getElementById("boek-auth-naam")?.value || "").trim();
  const ww   = document.getElementById("boek-auth-ww")?.value || "";
  if (!naam || !ww) return boekAuthFout("Vul gebruikersnaam en wachtwoord in.");
  const sleutel = boekNaamSleutel(naam);
  try {
    const res = await fetch(`${FIREBASE_URL}/boek-gebruikers/${sleutel}.json`);
    const data = await res.json();
    if (!data || !data.hash) return boekAuthFout("Gebruikersnaam of wachtwoord klopt niet.");
    const hash = await hashWachtwoord(ww);
    if (hash !== data.hash) return boekAuthFout("Gebruikersnaam of wachtwoord klopt niet.");
    slaBoekGebruikerOp({ naam: data.naam || naam, sleutel });
    toonBoekSchermNaInloggen();
  } catch (err) {
    boekAuthFout("Er ging iets mis — probeer het nog eens.");
  }
}

function doeBoekUitloggen() {
  localStorage.removeItem(BOEK_GEBRUIKER_KEY);
  huidigBoek = null;
  toonBoekSchermNaInloggen();
}

function renderBoekenGenres() {
  // Welkomscherm — grote knop "Maak een nieuw boek" + Over ons.
  const el = document.getElementById("boeken-genres");
  if (!el) return;
  el.innerHTML = `
    <div class="boek-welkom">
      <button class="welkom-kaart welkom-primair" onclick="toonGenreKeuze()">
        <div class="welkom-kaart-emoji">✨</div>
        <div class="welkom-kaart-titel">Maak een nieuw boek</div>
        <div class="welkom-kaart-sub">Kies een genre en begin</div>
        <div class="welkom-kaart-pijl">→</div>
      </button>
      <button class="welkom-kaart welkom-secundair" onclick="toonOverOns()">
        <div class="welkom-kaart-emoji">ℹ️</div>
        <div class="welkom-kaart-titel">Over ons</div>
        <div class="welkom-kaart-sub">Hoe het werkt &amp; wat het kost</div>
        <div class="welkom-kaart-pijl">→</div>
      </button>
    </div>
  `;
  toonMijnBoekenSidebar(true);
  ladenMijnBoeken();
}

function toonOverOns() {
  const el = document.getElementById("boeken-genres");
  if (!el) return;
  el.innerHTML = `
    <button class="boek-stap-terug" onclick="renderBoekenGenres()">← Terug</button>

    <section class="over-hero">
      <div class="over-hero-emoji">📖</div>
      <h2 class="over-hero-titel">AI Boekenschrijver</h2>
      <p class="over-hero-sub">Jouw eigen boek, in een paar minuten geschreven door kunstmatige intelligentie — precies zoals jij het wil.</p>
    </section>

    <section class="over-sect">
      <h3 class="over-sect-titel"><span class="over-sect-emoji">🚀</span> Zo werkt het</h3>
      <ol class="over-stappen">
        <li><span class="over-stap-nr">1</span><div><b>Kies een genre</b><br/><span>Leerzaam, Avontuur, Thriller of Roman.</span></div></li>
        <li><span class="over-stap-nr">2</span><div><b>Vul in</b><br/><span>Leeftijd, personages, onderwerp, lengte, eventueel plaatjes.</span></div></li>
        <li><span class="over-stap-nr">3</span><div><b>Betaal</b><br/><span>Via Tikkie of met een cadeaucode.</span></div></li>
        <li><span class="over-stap-nr">4</span><div><b>Lees je boek</b><br/><span>Direct bladeren in de boek-viewer. Download als .txt kan ook.</span></div></li>
      </ol>
    </section>

    <section class="over-sect">
      <h3 class="over-sect-titel"><span class="over-sect-emoji">✨</span> Wat kan het?</h3>
      <div class="over-grid">
        <div class="over-kaart"><div class="over-kaart-emoji">📚</div><b>4 genres</b><p>Leerzaam, Avontuur, Thriller, Roman.</p></div>
        <div class="over-kaart"><div class="over-kaart-emoji">👥</div><b>Eigen personages</b><p>Hoofd- en bijpersonen die jij verzint.</p></div>
        <div class="over-kaart"><div class="over-kaart-emoji">💡</div><b>Eigen plot</b><p>Schrijf zelf waar het boek over gaat.</p></div>
        <div class="over-kaart"><div class="over-kaart-emoji">🖼️</div><b>Tot 5 plaatjes</b><p>Komen op logische plekken in het verhaal.</p></div>
        <div class="over-kaart"><div class="over-kaart-emoji">🎂</div><b>Leeftijd 3-99</b><p>Schrijfstijl past zich aan de lezer aan.</p></div>
        <div class="over-kaart"><div class="over-kaart-emoji">📏</div><b>10-200 blz</b><p>Zelf bepalen hoe lang je boek wordt.</p></div>
      </div>
    </section>

    <section class="over-sect">
      <h3 class="over-sect-titel"><span class="over-sect-emoji">💳</span> Wat kost het?</h3>
      <div class="over-prijs">
        <div class="over-prijs-bedrag">€0,05</div>
        <div class="over-prijs-per">per bladzijde</div>
      </div>
      <div class="over-prijs-vb">
        <div class="over-prijs-vb-rij"><span>10 blz</span><b>€0,50</b></div>
        <div class="over-prijs-vb-rij"><span>20 blz</span><b>€1,00</b></div>
        <div class="over-prijs-vb-rij"><span>50 blz</span><b>€2,50</b></div>
        <div class="over-prijs-vb-rij"><span>100 blz</span><b>€5,00</b></div>
        <div class="over-prijs-vb-rij"><span>200 blz</span><b>€10,00</b></div>
      </div>
      <p class="over-prijs-info">Betalen gaat via <b>Tikkie</b>. Heb je een <b>cadeaucode</b> gekregen? Dan is het gratis — tot de code op is.</p>
    </section>

    <section class="over-sect">
      <h3 class="over-sect-titel"><span class="over-sect-emoji">📚</span> Je eigen bibliotheek</h3>
      <p class="over-tekst">Elk boek dat je maakt wordt automatisch opgeslagen bij jouw account. In het hoofdscherm zie je de lijst "Mijn boeken" waar je ze opnieuw kunt openen of met het kruisje kunt verwijderen. Niemand anders kan bij jouw boeken.</p>
    </section>

    <section class="over-sect">
      <h3 class="over-sect-titel"><span class="over-sect-emoji">🔒</span> Veilig en privé</h3>
      <p class="over-tekst">Je wachtwoord wordt versleuteld opgeslagen met <b>SHA-256</b>. Wij kunnen het zelf niet uitlezen. Je blijft ingelogd tot je op "Uitloggen" klikt.</p>
    </section>

    <section class="over-sect">
      <h3 class="over-sect-titel"><span class="over-sect-emoji">🤖</span> Hoe werkt het technisch?</h3>
      <p class="over-tekst">De tekst wordt geschreven door <b>Claude Sonnet 4.5</b> (Anthropic), een van de krachtigste taalmodellen die er bestaan. Je aanvraag gaat via een beveiligde <b>Cloudflare Worker</b> naar Claude — de API-sleutel staat veilig op de server en komt nooit in je browser. Een boek is gemiddeld in <b>30-90 seconden</b> klaar.</p>
    </section>

    <footer class="over-voet">
      <div class="over-voet-emoji">👋</div>
      <p><b>Olliebet</b> is een hobbyproject van Olivier.<br/>Vragen, ideeën of problemen? Zeg het maar!</p>
    </footer>
  `;
  toonMijnBoekenSidebar(false);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function toonGenreKeuze() {
  const el = document.getElementById("boeken-genres");
  if (!el) return;
  el.innerHTML = `
    <button class="boek-stap-terug" onclick="renderBoekenGenres()">← Terug</button>
    <h2 class="boek-genre-titel">Kies een genre</h2>
  ` + BOEKEN_GENRES.map(g => `
    <button class="boek-genre" style="--genre-kleur:${g.kleur}" onclick="kiesBoekGenre('${g.id}')">
      <div class="boek-genre-emoji">${g.emoji}</div>
      <div class="boek-genre-tekst">
        <div class="boek-genre-naam">${escapeHTML(g.naam)}</div>
        <div class="boek-genre-leeftijd">${escapeHTML(g.leeftijd)}</div>
        <div class="boek-genre-info">${escapeHTML(g.beschrijving)}</div>
      </div>
    </button>
  `).join('');
  toonMijnBoekenSidebar(true);
  ladenMijnBoeken();
}

function toonMijnBoekenSidebar(show) {
  const side = document.getElementById("boeken-mijn");
  if (!side) return;
  if (show && huidigeBoekGebruiker()) side.classList.remove("hidden");
  else side.classList.add("hidden");
}

async function ladenMijnBoeken() {
  const u = huidigeBoekGebruiker();
  const lijstEl = document.getElementById("boeken-mijn-lijst");
  const aantalEl = document.getElementById("boeken-mijn-aantal");
  if (!u || !lijstEl) return;
  try {
    const res = await fetch(`${FIREBASE_URL}/boek-gebruikers/${u.sleutel}/boeken.json`);
    const data = await res.json();
    const boeken = data
      ? Object.entries(data).map(([id, b]) => ({ id, ...b })).sort((a, b) => (b.datum || 0) - (a.datum || 0))
      : [];
    renderMijnBoeken(boeken);
    if (aantalEl) aantalEl.textContent = boeken.length ? `(${boeken.length})` : "";
  } catch (err) {
    lijstEl.innerHTML = `<p class="boeken-mijn-leeg">Kon boeken niet laden.</p>`;
  }
}

function renderMijnBoeken(boeken) {
  const lijstEl = document.getElementById("boeken-mijn-lijst");
  if (!lijstEl) return;
  if (!boeken.length) {
    lijstEl.innerHTML = `<p class="boeken-mijn-leeg">Nog geen boeken.<br/>Kies een genre om je eerste boek te maken!</p>`;
    return;
  }
  lijstEl.innerHTML = boeken.map(b => {
    const d = b.datum ? new Date(b.datum) : null;
    const datumStr = d ? `${String(d.getDate()).padStart(2,'0')}-${String(d.getMonth()+1).padStart(2,'0')}-${d.getFullYear()}` : '';
    const kleur = b.genre_kleur || "#a855f7";
    return `
      <div class="boeken-mijn-kaart" style="--genre-kleur:${kleur}" onclick="openOpgeslagenBoek('${b.id}')">
        <div class="boeken-mijn-kaart-emoji">${b.genre_emoji || "📖"}</div>
        <div class="boeken-mijn-kaart-tekst">
          <div class="boeken-mijn-kaart-titel">${escapeHTML(b.titel || "Zonder titel")}</div>
          <div class="boeken-mijn-kaart-meta">${escapeHTML(b.genre_naam || "")} · ${b.bladzijdes || "?"} blz · ${datumStr}</div>
        </div>
        <button class="boeken-mijn-kaart-del" onclick="event.stopPropagation(); verwijderOpgeslagenBoek('${b.id}', this)" title="Verwijderen">×</button>
      </div>
    `;
  }).join('');
}

async function openOpgeslagenBoek(id) {
  const u = huidigeBoekGebruiker();
  if (!u) return;
  try {
    const res = await fetch(`${FIREBASE_URL}/boek-gebruikers/${u.sleutel}/boeken/${id}.json`);
    const b = await res.json();
    if (!b || !b.tekst) return;
    const g = BOEKEN_GENRES.find(x => x.id === b.genre_id) || {
      id: b.genre_id, naam: b.genre_naam, emoji: b.genre_emoji, kleur: b.genre_kleur, leeftijd: b.genre_leeftijd,
    };
    huidigBoek = {
      genre: g,
      leeftijd: b.leeftijd,
      hoofdpersonen: b.hoofdpersonen || "",
      bijpersonen: b.bijpersonen || "",
      onderwerp: b.onderwerp || "",
      bladzijdes: b.bladzijdes || 0,
      plaatjes: [],
      _opgeslagenId: id,
    };
    toonMijnBoekenSidebar(false);
    toonBoekResultaat(b.tekst);
  } catch (err) {
    alert("Kon boek niet openen.");
  }
}

async function verwijderOpgeslagenBoek(id, knop) {
  const u = huidigeBoekGebruiker();
  if (!u) return;
  if (!confirm("Dit boek verwijderen? Dit kan niet ongedaan worden gemaakt.")) return;
  try {
    await fetch(`${FIREBASE_URL}/boek-gebruikers/${u.sleutel}/boeken/${id}.json`, { method: "DELETE" });
    ladenMijnBoeken();
  } catch (err) {
    alert("Kon boek niet verwijderen.");
  }
}

function leidTitelAfUitTekst(tekst) {
  if (!tekst) return "Zonder titel";
  const m = tekst.match(/^#\s+(.+)$/m);
  if (m) return m[1].trim().slice(0, 80);
  const eerste = tekst.split(/\n/).find(r => r.trim());
  return (eerste || "Zonder titel").trim().slice(0, 80);
}

async function slaBoekOpInFirebase(tekst) {
  const u = huidigeBoekGebruiker();
  if (!u || !huidigBoek || !tekst) return;
  if (huidigBoek._opgeslagenId) return; // al eerder opgeslagen boek, niet nogmaals opslaan
  const g = huidigBoek.genre || {};
  const boek = {
    titel: leidTitelAfUitTekst(tekst),
    datum: Date.now(),
    genre_id: g.id || "",
    genre_naam: g.naam || "",
    genre_emoji: g.emoji || "📖",
    genre_kleur: g.kleur || "#a855f7",
    genre_leeftijd: g.leeftijd || "",
    leeftijd: huidigBoek.leeftijd || null,
    hoofdpersonen: huidigBoek.hoofdpersonen || "",
    bijpersonen: huidigBoek.bijpersonen || "",
    onderwerp: huidigBoek.onderwerp || "",
    bladzijdes: huidigBoek.bladzijdes || 0,
    tekst,
  };
  try {
    const res = await fetch(`${FIREBASE_URL}/boek-gebruikers/${u.sleutel}/boeken.json`, {
      method: "POST",
      body: JSON.stringify(boek),
    });
    const data = await res.json();
    if (data && data.name) huidigBoek._opgeslagenId = data.name;
  } catch (err) {
    // stilletjes falen — boek is al zichtbaar in viewer
  }
}

let huidigBoek = null; // { genre, hoofdpersonen, ... }

function kiesBoekGenre(id) {
  const g = BOEKEN_GENRES.find(x => x.id === id);
  if (!g) return;
  huidigBoek = { genre: g };
  toonMijnBoekenSidebar(false);
  toonBoekLeeftijd();
}

function suggestieLeeftijd(genreId) {
  if (genreId === "avontuur") return 10;
  if (genreId === "thriller") return 15;
  if (genreId === "roman") return 25;
  return 10; // leerzaam = alle leeftijden, standaard 10
}

function toonBoekLeeftijd() {
  const el = document.getElementById("boeken-genres");
  if (!el || !huidigBoek) return;
  const g = huidigBoek.genre;
  const opgeslagen = huidigBoek.leeftijd || suggestieLeeftijd(g.id);
  el.innerHTML = `
    <div class="boek-stap" style="--genre-kleur:${g.kleur}">
      <button class="boek-stap-terug" onclick="toonGenreKeuze()">← Ander genre</button>
      <div class="boek-stap-genre">
        <span class="boek-stap-emoji">${g.emoji}</span>
        <span class="boek-stap-naam">${escapeHTML(g.naam)}</span>
        <span class="boek-stap-leeftijd">${escapeHTML(g.leeftijd)}</span>
      </div>
      <h2 class="boek-stap-vraag">Voor welke leeftijd is het boek?</h2>
      <p class="boek-stap-hint">Vul de leeftijd in van degene voor wie het boek bedoeld is. Claude past daar het taalgebruik en de thema's op aan.</p>
      <input type="number" id="boek-leeftijd" class="boek-aantal-input" min="3" max="99" value="${opgeslagen}" />
      <p class="boek-stap-hint" style="margin-top:0.4rem; font-size:0.85rem; color:#9ca3af;">Het genre is bedoeld voor <b>${escapeHTML(g.leeftijd)}</b> — maar je mag ervan afwijken.</p>
      <button class="boek-volgende" style="--genre-kleur:${g.kleur}" onclick="slaLeeftijdOp()">Volgende →</button>
    </div>
  `;
  setTimeout(() => {
    const inp = document.getElementById("boek-leeftijd");
    if (inp) { inp.focus(); inp.select(); }
  }, 50);
}

function slaLeeftijdOp() {
  const inp = document.getElementById("boek-leeftijd");
  if (!inp) return;
  const n = parseInt(inp.value, 10);
  if (!n || n < 3 || n > 99) {
    inp.classList.add("fout");
    inp.focus();
    return;
  }
  inp.classList.remove("fout");
  huidigBoek.leeftijd = n;
  toonBoekHoofdpersonen();
}

function toonBoekHoofdpersonen() {
  const el = document.getElementById("boeken-genres");
  if (!el || !huidigBoek) return;
  const g = huidigBoek.genre;
  const opgeslagen = huidigBoek.hoofdpersonen || "";
  el.innerHTML = `
    <div class="boek-stap">
      <button class="boek-stap-terug" onclick="toonBoekLeeftijd()">← Terug</button>
      <div class="boek-stap-genre" style="--genre-kleur:${g.kleur}">
        <span class="boek-stap-emoji">${g.emoji}</span>
        <span class="boek-stap-naam">${escapeHTML(g.naam)}</span>
        <span class="boek-stap-leeftijd">${escapeHTML(g.leeftijd)}</span>
      </div>
      <h2 class="boek-stap-vraag">Wie zijn de hoofdpersonen?</h2>
      <p class="boek-stap-hint">Typ hun namen en bijv. hun leeftijd of karakter. Scheid meerdere personen met een komma of nieuwe regel.</p>
      <textarea id="boek-hoofdpersonen" class="boek-textarea" rows="5"
        placeholder="Bijv.&#10;Lotte (10, slim en nieuwsgierig)&#10;Max (12, broer van Lotte, dapper maar bang voor spinnen)&#10;Oma Riek (65, kent alle geheimen van het dorp)">${escapeHTML(opgeslagen)}</textarea>
      <button class="boek-volgende" style="--genre-kleur:${g.kleur}" onclick="slaHoofdpersonenOp()">Volgende →</button>
    </div>
  `;
  setTimeout(() => {
    const ta = document.getElementById("boek-hoofdpersonen");
    if (ta) ta.focus();
  }, 50);
}

function slaHoofdpersonenOp() {
  const ta = document.getElementById("boek-hoofdpersonen");
  if (!ta) return;
  const tekst = (ta.value || "").trim();
  if (!tekst) {
    ta.classList.add("fout");
    ta.focus();
    return;
  }
  ta.classList.remove("fout");
  huidigBoek.hoofdpersonen = tekst;
  toonBoekBijpersonen();
}

function toonBoekBijpersonen() {
  const el = document.getElementById("boeken-genres");
  if (!el || !huidigBoek) return;
  const g = huidigBoek.genre;
  const opgeslagen = huidigBoek.bijpersonen || "";
  el.innerHTML = `
    <div class="boek-stap">
      <button class="boek-stap-terug" onclick="toonBoekHoofdpersonen()">← Terug</button>
      <div class="boek-stap-genre" style="--genre-kleur:${g.kleur}">
        <span class="boek-stap-emoji">${g.emoji}</span>
        <span class="boek-stap-naam">${escapeHTML(g.naam)}</span>
        <span class="boek-stap-leeftijd">${escapeHTML(g.leeftijd)}</span>
      </div>
      <h2 class="boek-stap-vraag">En wie zijn de bijpersonen?</h2>
      <p class="boek-stap-hint">Dit zijn personages die een rol spelen, maar niet het hoofdverhaal dragen. Bijv. vrienden, familie, de slechterik, een huisdier. Scheid meerdere personen met een komma of nieuwe regel.</p>
      <textarea id="boek-bijpersonen" class="boek-textarea" rows="5"
        placeholder="Bijv.&#10;Meester Pieter (hun leraar, altijd nieuwsgierig)&#10;Bello (de hond van Max)&#10;De burgemeester (verbergt een geheim)">${escapeHTML(opgeslagen)}</textarea>
      <button class="boek-volgende" style="--genre-kleur:${g.kleur}" onclick="slaBijpersonenOp()">Volgende →</button>
    </div>
  `;
  setTimeout(() => {
    const ta = document.getElementById("boek-bijpersonen");
    if (ta) ta.focus();
  }, 50);
}

function slaBijpersonenOp() {
  const ta = document.getElementById("boek-bijpersonen");
  if (!ta) return;
  const tekst = (ta.value || "").trim();
  if (!tekst) {
    ta.classList.add("fout");
    ta.focus();
    return;
  }
  ta.classList.remove("fout");
  huidigBoek.bijpersonen = tekst;
  toonBoekOnderwerp();
}

function toonBoekOnderwerp() {
  const el = document.getElementById("boeken-genres");
  if (!el || !huidigBoek) return;
  const g = huidigBoek.genre;
  const opgeslagen = huidigBoek.onderwerp || "";
  const vraag = g.id === "leerzaam" ? "Wat moet er uitgelegd worden?" : "Waar gaat het verhaal over?";
  const hint  = g.id === "leerzaam"
    ? "Beschrijf het onderwerp dat je wilt leren. Hoe uitgebreider, hoe beter het boek wordt."
    : "Beschrijf kort de kern van het verhaal: wat gebeurt er, waar speelt het, wat is het probleem of de missie?";
  const placeholder = g.id === "leerzaam"
    ? "Bijv.&#10;Hoe wordt water gereinigd voordat het uit de kraan komt?&#10;Welke stappen zijn er en welke machines worden gebruikt?"
    : g.id === "avontuur"
    ? "Bijv.&#10;Lotte en Max vinden een oude schatkaart op zolder. De kaart leidt naar een eiland waar oma Riek vroeger vakantie vierde. Ze moeten langs drie raadsels voor ze de schat vinden."
    : g.id === "thriller"
    ? "Bijv.&#10;In een slaperig dorp verdwijnen 's nachts kinderen uit hun bed. Alleen de 15-jarige Sophie weet wie erachter zit, maar niemand gelooft haar."
    : "Bijv.&#10;Twee oud-klasgenoten komen elkaar twintig jaar na de middelbare school weer tegen. Beiden hebben een geheim dat ze liever niet oprakelen.";
  el.innerHTML = `
    <div class="boek-stap">
      <button class="boek-stap-terug" onclick="toonBoekBijpersonen()">← Terug</button>
      <div class="boek-stap-genre" style="--genre-kleur:${g.kleur}">
        <span class="boek-stap-emoji">${g.emoji}</span>
        <span class="boek-stap-naam">${escapeHTML(g.naam)}</span>
        <span class="boek-stap-leeftijd">${escapeHTML(g.leeftijd)}</span>
      </div>
      <h2 class="boek-stap-vraag">${escapeHTML(vraag)}</h2>
      <p class="boek-stap-hint">${escapeHTML(hint)}</p>
      <textarea id="boek-onderwerp" class="boek-textarea" rows="6" placeholder="${placeholder}">${escapeHTML(opgeslagen)}</textarea>
      <button class="boek-volgende" style="--genre-kleur:${g.kleur}" onclick="slaOnderwerpOp()">Volgende →</button>
    </div>
  `;
  setTimeout(() => {
    const ta = document.getElementById("boek-onderwerp");
    if (ta) ta.focus();
  }, 50);
}

function slaOnderwerpOp() {
  const ta = document.getElementById("boek-onderwerp");
  if (!ta) return;
  const tekst = (ta.value || "").trim();
  if (!tekst) {
    ta.classList.add("fout");
    ta.focus();
    return;
  }
  ta.classList.remove("fout");
  huidigBoek.onderwerp = tekst;
  toonBoekPlaatjes();
}

function toonBoekPlaatjes() {
  const el = document.getElementById("boeken-genres");
  if (!el || !huidigBoek) return;
  const g = huidigBoek.genre;
  huidigBoek.plaatjes = huidigBoek.plaatjes || [];
  el.innerHTML = `
    <div class="boek-stap">
      <button class="boek-stap-terug" onclick="toonBoekOnderwerp()">← Terug</button>
      <div class="boek-stap-genre" style="--genre-kleur:${g.kleur}">
        <span class="boek-stap-emoji">${g.emoji}</span>
        <span class="boek-stap-naam">${escapeHTML(g.naam)}</span>
        <span class="boek-stap-leeftijd">${escapeHTML(g.leeftijd)}</span>
      </div>
      <h2 class="boek-stap-vraag">Wil je plaatjes toevoegen? <span class="boek-optioneel">(optioneel)</span></h2>
      <p class="boek-stap-hint">Je kunt foto's of tekeningen uploaden ter inspiratie — bijv. hoe hoofdpersonen eruitzien, een plek, of iets dat in het verhaal voorkomt. Je kunt deze stap ook overslaan.</p>
      <label for="boek-plaatjes-input" class="boek-upload-vak" style="--genre-kleur:${g.kleur}">
        <div class="boek-upload-icoon">📷</div>
        <div class="boek-upload-tekst">
          <strong>Klik hier om plaatjes te kiezen</strong>
          <span>of sleep ze hierheen · meerdere mag</span>
        </div>
      </label>
      <input type="file" id="boek-plaatjes-input" accept="image/*" multiple hidden />
      <div class="boek-plaatjes-grid" id="boek-plaatjes-grid"></div>
      <button class="boek-volgende" style="--genre-kleur:${g.kleur}" onclick="slaPlaatjesOp()">Volgende →</button>
    </div>
  `;
  const input = document.getElementById("boek-plaatjes-input");
  input.addEventListener("change", onPlaatjesGekozen);
  const vak = el.querySelector(".boek-upload-vak");
  vak.addEventListener("dragover", e => { e.preventDefault(); vak.classList.add("drag"); });
  vak.addEventListener("dragleave", () => vak.classList.remove("drag"));
  vak.addEventListener("drop", e => {
    e.preventDefault();
    vak.classList.remove("drag");
    if (e.dataTransfer?.files) voegPlaatjesToe(e.dataTransfer.files);
  });
  renderBoekPlaatjes();
}

function onPlaatjesGekozen(e) {
  voegPlaatjesToe(e.target.files);
  e.target.value = ""; // zodat je dezelfde file opnieuw mag kiezen
}

function voegPlaatjesToe(fileList) {
  const files = Array.from(fileList).filter(f => f.type.startsWith("image/"));
  if (!files.length) return;
  let klaar = 0;
  files.forEach(f => {
    const reader = new FileReader();
    reader.onload = () => {
      huidigBoek.plaatjes.push({ naam: f.name, dataUrl: reader.result });
      klaar++;
      if (klaar === files.length) renderBoekPlaatjes();
    };
    reader.readAsDataURL(f);
  });
}

function renderBoekPlaatjes() {
  const grid = document.getElementById("boek-plaatjes-grid");
  if (!grid) return;
  const lijst = huidigBoek.plaatjes || [];
  if (!lijst.length) {
    grid.innerHTML = `<div class="boek-plaatjes-leeg">Nog geen plaatjes toegevoegd</div>`;
    return;
  }
  grid.innerHTML = lijst.map((p, i) => `
    <div class="boek-plaatje-tegel">
      <img src="${p.dataUrl}" alt="${escapeHTML(p.naam)}" />
      <button class="boek-plaatje-wis" onclick="verwijderPlaatje(${i})" title="Verwijder">×</button>
    </div>
  `).join('');
}

function verwijderPlaatje(i) {
  huidigBoek.plaatjes.splice(i, 1);
  renderBoekPlaatjes();
}

function slaPlaatjesOp() {
  // Plaatjes zijn optioneel — gewoon doorgaan
  toonBoekLengte();
}

function toonBoekLengte() {
  const el = document.getElementById("boeken-genres");
  if (!el || !huidigBoek) return;
  const g = huidigBoek.genre;
  const huidig = huidigBoek.bladzijdes || 10;
  el.innerHTML = `
    <div class="boek-stap" style="--genre-kleur:${g.kleur}">
      <button class="boek-stap-terug" onclick="toonBoekPlaatjes()">← Terug</button>
      <div class="boek-stap-genre">
        <span class="boek-stap-emoji">${g.emoji}</span>
        <span class="boek-stap-naam">${escapeHTML(g.naam)}</span>
        <span class="boek-stap-leeftijd">${escapeHTML(g.leeftijd)}</span>
      </div>
      <h2 class="boek-stap-vraag">Hoeveel bladzijdes?</h2>
      <p class="boek-stap-hint">Kies een voorbeeld-lengte of vul zelf een aantal in.</p>
      <div class="boek-presets">
        <button class="boek-preset" data-aantal="3"   onclick="kiesLengte(3)">3<small>heel kort</small></button>
        <button class="boek-preset" data-aantal="10"  onclick="kiesLengte(10)">10<small>kort verhaal</small></button>
        <button class="boek-preset" data-aantal="25"  onclick="kiesLengte(25)">25<small>novelle</small></button>
        <button class="boek-preset" data-aantal="50"  onclick="kiesLengte(50)">50<small>middel</small></button>
        <button class="boek-preset" data-aantal="100" onclick="kiesLengte(100)">100<small>lang</small></button>
        <button class="boek-preset" data-aantal="200" onclick="kiesLengte(200)">200<small>heel lang</small></button>
      </div>
      <div class="boek-eigen-aantal">
        <label for="boek-bladzijdes">Of typ zelf een aantal:</label>
        <input type="number" id="boek-bladzijdes" class="boek-aantal-input" min="1" max="500" value="${huidig}" />
        <span>bladzijdes</span>
      </div>
      <button class="boek-volgende" style="--genre-kleur:${g.kleur}" onclick="slaLengteOp()">Volgende →</button>
    </div>
  `;
  markeerActievePreset(huidig);
  const inp = document.getElementById("boek-bladzijdes");
  inp.addEventListener("input", () => {
    const n = parseInt(inp.value, 10) || 0;
    markeerActievePreset(n);
  });
}

function kiesLengte(n) {
  const inp = document.getElementById("boek-bladzijdes");
  if (inp) inp.value = n;
  markeerActievePreset(n);
}

function markeerActievePreset(n) {
  document.querySelectorAll(".boek-preset").forEach(b => {
    b.classList.toggle("actief", parseInt(b.dataset.aantal, 10) === n);
  });
}

function slaLengteOp() {
  const inp = document.getElementById("boek-bladzijdes");
  if (!inp) return;
  let n = parseInt(inp.value, 10);
  if (isNaN(n) || n < 1) {
    inp.classList.add("fout");
    inp.focus();
    return;
  }
  if (n > 500) n = 500;
  inp.classList.remove("fout");
  huidigBoek.bladzijdes = n;
  toonBoekSamenvatting();
}

function heeftGratisGebruikt() {
  return localStorage.getItem("boek-gratis-gebruikt") === "ja";
}

function markeerGratisGebruikt() {
  localStorage.setItem("boek-gratis-gebruikt", "ja");
}

// ── Prijsmodel ──────────────────────────────────────────────
const BOEK_CENT_PER_BLZ = 5;            // 5 cent per bladzijde
const BOEK_BETAAL_IBAN  = "";           // bijv. "NL91ABNA0417164300" — laat leeg tot ingesteld
const BOEK_BETAAL_NAAM  = "";           // bijv. "O. Zonderwijk"

function boekPrijsCent() {
  return (huidigBoek?.bladzijdes || 0) * BOEK_CENT_PER_BLZ;
}
function formatEuro(cent) {
  const euro = Math.floor(cent / 100);
  const c = (cent % 100).toString().padStart(2, "0");
  return `€${euro},${c}`;
}

function toonBoekSamenvatting() {
  const el = document.getElementById("boeken-genres");
  if (!el || !huidigBoek) return;
  const g = huidigBoek.genre;
  const aantalPlaatjes = (huidigBoek.plaatjes || []).length;
  const prijs = formatEuro(boekPrijsCent());
  el.innerHTML = `
    <div class="boek-stap" style="--genre-kleur:${g.kleur}">
      <button class="boek-stap-terug" onclick="toonBoekLengte()">← Terug</button>
      <div class="boek-stap-genre">
        <span class="boek-stap-emoji">${g.emoji}</span>
        <span class="boek-stap-naam">${escapeHTML(g.naam)}</span>
        <span class="boek-stap-leeftijd">${escapeHTML(g.leeftijd)}</span>
      </div>
      <h2 class="boek-stap-vraag">Klaar om te schrijven?</h2>
      <p class="boek-stap-hint">Controleer je keuzes. Klopt alles? Kies dan hoe je wil betalen.</p>
      <div class="boek-sam">
        <div class="boek-sam-rij">
          <div class="boek-sam-label">Leeftijd lezer</div>
          <div class="boek-sam-waarde"><b>${huidigBoek.leeftijd || "?"}</b> jaar</div>
        </div>
        <div class="boek-sam-rij">
          <div class="boek-sam-label">Hoofdpersonen</div>
          <div class="boek-sam-waarde">${escapeHTML(huidigBoek.hoofdpersonen).replace(/\n/g, '<br/>')}</div>
        </div>
        <div class="boek-sam-rij">
          <div class="boek-sam-label">Bijpersonen</div>
          <div class="boek-sam-waarde">${escapeHTML(huidigBoek.bijpersonen).replace(/\n/g, '<br/>')}</div>
        </div>
        <div class="boek-sam-rij">
          <div class="boek-sam-label">Onderwerp</div>
          <div class="boek-sam-waarde">${escapeHTML(huidigBoek.onderwerp).replace(/\n/g, '<br/>')}</div>
        </div>
        <div class="boek-sam-rij">
          <div class="boek-sam-label">Plaatjes</div>
          <div class="boek-sam-waarde">${aantalPlaatjes === 0 ? '<em>geen</em>' : aantalPlaatjes + ' plaatje' + (aantalPlaatjes === 1 ? '' : 's')}</div>
        </div>
        <div class="boek-sam-rij">
          <div class="boek-sam-label">Bladzijdes</div>
          <div class="boek-sam-waarde"><b>${huidigBoek.bladzijdes}</b></div>
        </div>
        <div class="boek-sam-rij boek-sam-prijs">
          <div class="boek-sam-label">Prijs</div>
          <div class="boek-sam-waarde"><b>${prijs}</b> <span class="boek-sam-rek">(${huidigBoek.bladzijdes} × €0,05)</span></div>
        </div>
      </div>
      <div class="boek-gen-balk boek-gen-balk-split">
        <button class="boek-cadeau-knop" onclick="toonCadeaucodeInvoer()">🎁 Cadeaucode</button>
        <button class="boek-genereer" style="--genre-kleur:${g.kleur}" onclick="toonBetaalScherm()">💳 Betalen ${prijs}</button>
      </div>
    </div>
  `;
}

// ── Cadeaucodes ─────────────────────────────────────────────
// Codes staan in Firebase onder /boek-cadeaucodes/<CODE>
// Vorm: { gebruikt_door: null|"naam", gebruikt_op: null|timestamp, omschrijving: "..." }
function toonCadeaucodeInvoer() {
  const el = document.getElementById("boeken-genres");
  if (!el || !huidigBoek) return;
  const g = huidigBoek.genre;
  el.innerHTML = `
    <div class="boek-stap" style="--genre-kleur:${g.kleur}">
      <button class="boek-stap-terug" onclick="toonBoekSamenvatting()">← Terug</button>
      <div class="boek-stap-genre">
        <span class="boek-stap-emoji">${g.emoji}</span>
        <span class="boek-stap-naam">${escapeHTML(g.naam)}</span>
      </div>
      <h2 class="boek-stap-vraag">🎁 Cadeaucode invoeren</h2>
      <p class="boek-stap-hint">Vul de code in van je cadeaubon. Als die geldig is wordt het boek gratis gegenereerd.</p>
      <input id="boek-cadeaucode" class="boek-aantal-input" placeholder="Bijv. BOEK-ABC123" maxlength="40" autocomplete="off" style="text-transform:uppercase;" />
      <div id="boek-cadeaucode-fout" class="boek-auth-fout hidden"></div>
      <button class="boek-volgende" style="--genre-kleur:${g.kleur}" onclick="controleerCadeaucode()">Verzilveren →</button>
    </div>
  `;
  setTimeout(() => {
    const inp = document.getElementById("boek-cadeaucode");
    if (inp) {
      inp.focus();
      inp.addEventListener("keydown", e => {
        if (e.key === "Enter") { e.preventDefault(); controleerCadeaucode(); }
      });
    }
  }, 50);
}

function cadeaucodeSleutel(code) {
  return (code || "").toUpperCase().trim().replace(/[^A-Z0-9_-]/g, "");
}

async function controleerCadeaucode() {
  const inp = document.getElementById("boek-cadeaucode");
  const fout = document.getElementById("boek-cadeaucode-fout");
  const sleutel = cadeaucodeSleutel(inp?.value || "");
  const toonFout = (tekst) => { if (fout) { fout.textContent = tekst; fout.classList.remove("hidden"); } };
  if (!sleutel) return toonFout("Vul een code in.");
  try {
    const res = await fetch(`${FIREBASE_URL}/boek-cadeaucodes/${sleutel}.json`);
    const data = await res.json();
    if (!data) return toonFout("Deze code bestaat niet.");
    if (data.gebruikt_door) return toonFout(`Deze code is al verzilverd${data.gebruikt_door !== true ? ' door ' + data.gebruikt_door : ''}.`);
    const u = huidigeBoekGebruiker();
    await fetch(`${FIREBASE_URL}/boek-cadeaucodes/${sleutel}.json`, {
      method: "PATCH",
      body: JSON.stringify({
        gebruikt_door: u?.naam || "onbekend",
        gebruikt_op: Date.now(),
        bladzijdes: huidigBoek.bladzijdes,
      }),
    });
    genereerBoek();
  } catch (err) {
    toonFout("Er ging iets mis — probeer het nog eens.");
  }
}

// ── Betaalscherm ────────────────────────────────────────────
function bouwEpcPayload() {
  // EPC-QR formaat (SEPA Credit Transfer)
  const bedragEuro = (boekPrijsCent() / 100).toFixed(2);
  return [
    "BCD",
    "002",
    "1",
    "SCT",
    "",                                  // BIC (optioneel)
    BOEK_BETAAL_NAAM,
    BOEK_BETAAL_IBAN.replace(/\s/g, ""),
    `EUR${bedragEuro}`,
    "",
    "",
    `AI Boek (${huidigBoek.bladzijdes} blz)`,
  ].join("\n");
}

function toonBetaalScherm() {
  const el = document.getElementById("boeken-genres");
  if (!el || !huidigBoek) return;
  const g = huidigBoek.genre;
  const prijs = formatEuro(boekPrijsCent());
  const heeftIban = BOEK_BETAAL_IBAN && BOEK_BETAAL_NAAM;

  let betaalHtml;
  if (heeftIban) {
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=10&data=${encodeURIComponent(bouwEpcPayload())}`;
    betaalHtml = `
      <div class="boek-betaal-vak">
        <img src="${qrUrl}" alt="iDEAL / SEPA QR" class="boek-betaal-qr" />
        <p class="boek-betaal-hint">Scan de QR met je bank-app of camera —<br/>bedrag en rekening worden automatisch ingevuld.</p>
        <p class="boek-betaal-hint boek-betaal-handmatig">
          Of maak zelf over:<br/>
          <b>${escapeHTML(BOEK_BETAAL_IBAN)}</b><br/>
          t.n.v. <b>${escapeHTML(BOEK_BETAAL_NAAM)}</b><br/>
          Bedrag: <b>${prijs}</b>
        </p>
      </div>
    `;
  } else {
    betaalHtml = `
      <div class="boek-betaal-vak boek-betaal-tbd">
        <p>⚠️ <b>Betaalgegevens zijn nog niet ingesteld.</b></p>
        <p>Vraag Olivier om <code>BOEK_BETAAL_IBAN</code> en <code>BOEK_BETAAL_NAAM</code> in <code>script.js</code> in te vullen.</p>
        <p style="margin-top:0.75rem;">Zolang je kan testen met "Ik heb betaald" hieronder — maar er wordt natuurlijk niets afgeschreven.</p>
      </div>
    `;
  }

  el.innerHTML = `
    <div class="boek-stap" style="--genre-kleur:${g.kleur}">
      <button class="boek-stap-terug" onclick="toonBoekSamenvatting()">← Terug</button>
      <div class="boek-stap-genre">
        <span class="boek-stap-emoji">${g.emoji}</span>
        <span class="boek-stap-naam">${escapeHTML(g.naam)}</span>
      </div>
      <h2 class="boek-stap-vraag">💳 Betaal ${prijs}</h2>
      <p class="boek-stap-hint">${huidigBoek.bladzijdes} bladzijdes × €0,05 = <b>${prijs}</b></p>
      ${betaalHtml}
      <button class="boek-genereer" style="--genre-kleur:${g.kleur}" onclick="genereerBoek()">✓ Ik heb betaald — Genereer boek</button>
    </div>
  `;
}

async function genereerBoek() {
  if (!huidigBoek) return;
  const el = document.getElementById("boeken-genres");
  const g = huidigBoek.genre;
  // Markeer gratis als gebruikt (alleen de eerste keer)
  const wasGratis = !heeftGratisGebruikt();
  if (wasGratis) markeerGratisGebruikt();

  // Toon laadanimatie
  el.innerHTML = `
    <div class="boek-stap" style="--genre-kleur:${g.kleur}">
      <div class="boek-laad">
        <div class="boek-laad-icoon">✍️</div>
        <h2>Je boek wordt geschreven...</h2>
        <div class="boek-laad-spinner"></div>
        <p class="boek-laad-stap" id="boek-laad-stap">Hoofdpersonen worden tot leven gewekt…</p>
      </div>
    </div>
  `;

  const stappen = [
    "Hoofdpersonen worden tot leven gewekt…",
    "De wereld wordt gebouwd…",
    "Hoofdstuk 1 wordt geschreven…",
    "Plot-wendingen worden bedacht…",
    "Dialogen worden gepolijst…",
    "Laatste controle en inkt droogt…",
  ];
  let i = 0;
  const stapEl = () => document.getElementById("boek-laad-stap");
  const stappenInterval = setInterval(() => {
    i = (i + 1) % stappen.length;
    const s = stapEl();
    if (s) s.textContent = stappen[i];
  }, 2500);

  // Als er geen Worker-URL is: toon eerlijke placeholder
  if (!BOEKEN_WORKER_URL) {
    setTimeout(() => {
      clearInterval(stappenInterval);
      toonBoekResultaatPlaceholder();
    }, 2500);
    return;
  }

  // Roep de Cloudflare Worker aan (die praat met Claude)
  try {
    const resp = await fetch(BOEKEN_WORKER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        genre: huidigBoek.genre,
        leeftijd: huidigBoek.leeftijd,
        hoofdpersonen: huidigBoek.hoofdpersonen,
        bijpersonen: huidigBoek.bijpersonen,
        onderwerp: huidigBoek.onderwerp,
        bladzijdes: huidigBoek.bladzijdes,
        plaatjes: huidigBoek.plaatjes || [],
      }),
    });
    clearInterval(stappenInterval);
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({ error: "Onbekende fout" }));
      toonBoekResultaatFout(err.error || `Status ${resp.status}`);
      return;
    }
    const data = await resp.json();
    const tekst = data.tekst || "";
    toonBoekResultaat(tekst);
    slaBoekOpInFirebase(tekst);
  } catch (err) {
    clearInterval(stappenInterval);
    toonBoekResultaatFout(`Verbinding met backend mislukt: ${err.message}`);
  }
}

function boekTekstNaarHtml(tekst, plaatjes) {
  // Simpele Markdown → HTML, met [PLAATJE N]-markers vervangen door <img>
  if (!tekst) return "";
  const regels = tekst.split(/\n/);
  let html = "";
  let inPar = false;
  const closePar = () => { if (inPar) { html += "</p>"; inPar = false; } };

  const plaatjeImg = (n) => {
    const idx = n - 1;
    if (!Array.isArray(plaatjes) || !plaatjes[idx] || !plaatjes[idx].dataUrl) return "";
    const alt = escapeHTML(plaatjes[idx].naam || `Plaatje ${n}`);
    return `<figure class="boek-figuur"><img src="${plaatjes[idx].dataUrl}" alt="${alt}" /></figure>`;
  };

  // Vervang [PLAATJE N] eerst als eigen "regel" — als 'ie alleen op een regel staat → als figuur boven/onder tekst
  for (const regel of regels) {
    const t = regel.trim();
    if (!t) { closePar(); continue; }

    // Hele regel is een plaatje-marker
    const soloPlaatje = t.match(/^\[PLAATJE\s*(\d+)\]$/i);
    if (soloPlaatje) {
      closePar();
      const img = plaatjeImg(parseInt(soloPlaatje[1], 10));
      if (img) html += img;
      continue;
    }

    const h1 = t.match(/^#\s+(.+)$/);
    const h2 = t.match(/^##\s+(.+)$/);
    const h3 = t.match(/^###\s+(.+)$/);
    if (h1) { closePar(); html += `<h2>${escapeHTML(h1[1])}</h2>`; continue; }
    if (h2) { closePar(); html += `<h3>${escapeHTML(h2[1])}</h3>`; continue; }
    if (h3) { closePar(); html += `<h4>${escapeHTML(h3[1])}</h4>`; continue; }
    if (!inPar) { html += "<p>"; inPar = true; }
    else html += " ";
    // Inline bold/italic + inline plaatje-markers in de tekst
    let line = escapeHTML(t)
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/\*(.+?)\*/g, "<i>$1</i>")
      .replace(/\[PLAATJE\s*(\d+)\]/gi, (_, n) => {
        const img = plaatjeImg(parseInt(n, 10));
        if (!img) return "";
        // sluit paragraaf, voeg figuur in, open nieuwe paragraaf
        closePar();
        return img + "<p>";
      });
    // Als de replace een closePar() deed moeten we 'inPar' resetten naar true
    if (line.includes("<p>")) inPar = true;
    html += line;
  }
  closePar();
  return html;
}

// ── Boek-paginering ───────────────────────────────────────
// Verdeelt de gegenereerde tekst in pagina's die je kan doorbladeren.
function tekstNaarBlokken(tekst, plaatjes) {
  const regels = (tekst || "").split(/\n/);
  const blokken = [];
  let parBuf = "";

  const plaatjeImg = (n) => {
    const idx = n - 1;
    if (!Array.isArray(plaatjes) || !plaatjes[idx] || !plaatjes[idx].dataUrl) return "";
    const alt = escapeHTML(plaatjes[idx].naam || `Plaatje ${n}`);
    return `<figure class="boek-figuur"><img src="${plaatjes[idx].dataUrl}" alt="${alt}" /></figure>`;
  };
  const inline = (t) => escapeHTML(t)
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/\*(.+?)\*/g, "<i>$1</i>");
  const flushPar = () => {
    const t = parBuf.trim();
    if (t) blokken.push({ type: "p", html: `<p>${inline(t)}</p>`, lengte: t.length });
    parBuf = "";
  };

  for (const regel of regels) {
    const t = regel.trim();
    if (!t) { flushPar(); continue; }
    const soloPlaatje = t.match(/^\[PLAATJE\s*(\d+)\]$/i);
    if (soloPlaatje) {
      flushPar();
      const img = plaatjeImg(parseInt(soloPlaatje[1], 10));
      if (img) blokken.push({ type: "img", html: img, lengte: 500 });
      continue;
    }
    const h1 = t.match(/^#\s+(.+)$/);
    const h2 = t.match(/^##\s+(.+)$/);
    const h3 = t.match(/^###\s+(.+)$/);
    if (h1) { flushPar(); blokken.push({ type: "titel", html: `<h1 class="boek-kaft-titel">${escapeHTML(h1[1])}</h1>`, text: h1[1] }); continue; }
    if (h2) { flushPar(); blokken.push({ type: "hoofdstuk", html: `<h2 class="boek-hoofdstuk-titel">${escapeHTML(h2[1])}</h2>`, text: h2[1] }); continue; }
    if (h3) { flushPar(); blokken.push({ type: "sub", html: `<h3>${escapeHTML(h3[1])}</h3>`, lengte: 100 }); continue; }
    parBuf += (parBuf ? " " : "") + t;
  }
  flushPar();
  return blokken;
}

function blokkenNaarPaginas(blokken) {
  const MAX = 850; // ongeveer wat op één boekpagina past
  const paginas = [];
  let huidigHtml = "";
  let huidigLen = 0;
  let huidigHoofdstuk = "";
  const flush = (opts = {}) => {
    if (huidigHtml.trim()) paginas.push({ html: huidigHtml, hoofdstuk: huidigHoofdstuk, ...opts });
    huidigHtml = "";
    huidigLen = 0;
  };
  for (const b of blokken) {
    if (b.type === "titel") {
      flush();
      paginas.push({ html: `<div class="boek-kaft-inhoud">${b.html}</div>`, hoofdstuk: "", isKaft: true });
      continue;
    }
    if (b.type === "hoofdstuk") {
      flush();
      huidigHoofdstuk = b.text;
      huidigHtml = b.html;
      huidigLen = 100;
      continue;
    }
    if (b.type === "img") {
      // Plaatje: eigen pagina als er al wat op staat
      if (huidigLen > 300) flush();
      huidigHtml += b.html;
      huidigLen += b.lengte;
      // na een plaatje liever nieuwe pagina starten
      if (huidigLen > 400) flush();
      continue;
    }
    // p of sub
    if (huidigLen + (b.lengte || 100) > MAX && huidigLen > 0) flush();
    huidigHtml += b.html;
    huidigLen += (b.lengte || 100);
  }
  flush();
  return paginas.length ? paginas : [{ html: "<p><em>Leeg boek</em></p>", hoofdstuk: "" }];
}

function toonBoekResultaat(tekst) {
  const el = document.getElementById("boeken-genres");
  if (!el || !huidigBoek) return;
  const g = huidigBoek.genre;
  huidigBoek.tekst = tekst;
  huidigBoek.paginas = blokkenNaarPaginas(tekstNaarBlokken(tekst, huidigBoek.plaatjes));
  huidigBoek.paginaIdx = 0;

  el.innerHTML = `
    <div class="boek-stap" style="--genre-kleur:${g.kleur}">
      <button class="boek-stap-terug" onclick="verlaatBoekViewer(); toonBoekSamenvatting();">← Terug naar samenvatting</button>
      <div class="boek-stap-genre">
        <span class="boek-stap-emoji">${g.emoji}</span>
        <span class="boek-stap-naam">${escapeHTML(g.naam)}</span>
        <span class="boek-stap-leeftijd">${escapeHTML(g.leeftijd)}</span>
      </div>

      <div class="boek-viewer">
        <button class="boek-blader-knop" id="boek-vorige" onclick="vorigePagina()" aria-label="Vorige pagina">‹</button>
        <div class="boek-boek">
          <div class="boek-pagina" id="boek-pagina">
            <div class="boek-pagina-hoofd" id="boek-pagina-hoofd"></div>
            <div class="boek-pagina-inhoud" id="boek-pagina-inhoud"></div>
            <div class="boek-pagina-voet">
              <span id="boek-pagina-teller"></span>
            </div>
          </div>
        </div>
        <button class="boek-blader-knop" id="boek-volgende" onclick="volgendePagina()" aria-label="Volgende pagina">›</button>
      </div>

      <div class="boek-gen-balk">
        <button class="boek-stap-terug" onclick="verlaatBoekViewer(); renderBoekenGenres();">Nieuw boek beginnen</button>
        <button class="boek-stap-terug" onclick="downloadBoek()">⬇ Download .txt</button>
      </div>
    </div>
  `;

  renderBoekPagina();
  // Toetsenbord-navigatie (links/rechts)
  document.removeEventListener("keydown", boekViewerToetsen);
  document.addEventListener("keydown", boekViewerToetsen);
}

function renderBoekPagina() {
  if (!huidigBoek || !huidigBoek.paginas) return;
  const p = huidigBoek.paginas[huidigBoek.paginaIdx];
  const totaal = huidigBoek.paginas.length;
  const idx = huidigBoek.paginaIdx;

  const pag = document.getElementById("boek-pagina");
  const inhoud = document.getElementById("boek-pagina-inhoud");
  const hoofd = document.getElementById("boek-pagina-hoofd");
  const teller = document.getElementById("boek-pagina-teller");
  const vorige = document.getElementById("boek-vorige");
  const volgende = document.getElementById("boek-volgende");

  if (!pag || !inhoud) return;
  pag.classList.toggle("is-kaft", !!p.isKaft);
  hoofd.textContent = (p.hoofdstuk && !p.isKaft) ? p.hoofdstuk : "";
  inhoud.innerHTML = p.html;
  teller.textContent = p.isKaft ? "" : `${idx} / ${totaal - 1}`;
  if (vorige) vorige.disabled = (idx === 0);
  if (volgende) volgende.disabled = (idx === totaal - 1);
  // kort "page-turn"-effect
  pag.classList.remove("flip");
  void pag.offsetWidth; // force reflow
  pag.classList.add("flip");
}

function volgendePagina() {
  if (!huidigBoek?.paginas) return;
  if (huidigBoek.paginaIdx < huidigBoek.paginas.length - 1) {
    huidigBoek.paginaIdx++;
    renderBoekPagina();
  }
}
function vorigePagina() {
  if (!huidigBoek?.paginas) return;
  if (huidigBoek.paginaIdx > 0) {
    huidigBoek.paginaIdx--;
    renderBoekPagina();
  }
}

function boekViewerToetsen(e) {
  if (!document.getElementById("boek-pagina")) return;
  if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); volgendePagina(); }
  if (e.key === "ArrowLeft")  { e.preventDefault(); vorigePagina(); }
}

function verlaatBoekViewer() {
  document.removeEventListener("keydown", boekViewerToetsen);
}

function downloadBoek() {
  if (!huidigBoek?.tekst) return;
  const blob = new Blob([huidigBoek.tekst], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${huidigBoek.genre.id}-boek.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

function toonBoekResultaatFout(melding) {
  const el = document.getElementById("boeken-genres");
  if (!el || !huidigBoek) return;
  const g = huidigBoek.genre;
  el.innerHTML = `
    <div class="boek-stap" style="--genre-kleur:${g.kleur}">
      <button class="boek-stap-terug" onclick="toonBoekSamenvatting()">← Terug</button>
      <div class="boek-stap-genre">
        <span class="boek-stap-emoji">${g.emoji}</span>
        <span class="boek-stap-naam">${escapeHTML(g.naam)}</span>
      </div>
      <h2 class="boek-stap-vraag">Oeps, dat ging mis</h2>
      <div class="boek-geen-ai">
        <strong>❌ Er ging iets mis</strong>
        <p>${escapeHTML(melding)}</p>
      </div>
      <div class="boek-gen-balk">
        <button class="boek-genereer" style="--genre-kleur:${g.kleur}" onclick="genereerBoek()">Opnieuw proberen</button>
      </div>
    </div>
  `;
}

function toonBoekResultaatPlaceholder() {
  const el = document.getElementById("boeken-genres");
  if (!el || !huidigBoek) return;
  const g = huidigBoek.genre;
  const voorbeeldTekst = `
    <p><em>[Dit is een voorbeeld. De backend-URL moet nog ingevuld worden in script.js.]</em></p>
    <h3>Hoofdstuk 1 — Het begin</h3>
    <p>Op een regenachtige dinsdag... ${escapeHTML((huidigBoek.hoofdpersonen||'').split('\n')[0] || 'de hoofdpersoon')} keek naar buiten.</p>
    <p>Het ${escapeHTML(g.naam.toLowerCase())}-verhaal gaat over: ${escapeHTML(huidigBoek.onderwerp)}.</p>
    <p>Er zijn ${huidigBoek.bladzijdes} bladzijdes om alles te vertellen. Dit was nog maar het begin...</p>
  `;
  el.innerHTML = `
    <div class="boek-stap" style="--genre-kleur:${g.kleur}">
      <button class="boek-stap-terug" onclick="toonBoekSamenvatting()">← Terug naar samenvatting</button>
      <div class="boek-stap-genre">
        <span class="boek-stap-emoji">${g.emoji}</span>
        <span class="boek-stap-naam">${escapeHTML(g.naam)}</span>
        <span class="boek-stap-leeftijd">${escapeHTML(g.leeftijd)}</span>
      </div>
      <h2 class="boek-stap-vraag">Je boek 📖</h2>
      <div class="boek-resultaat">${voorbeeldTekst}</div>
      <div class="boek-geen-ai">
        <strong>⚠️ Backend-URL nog niet ingevuld</strong>
        <p>De Cloudflare Worker is al gebouwd (zie cloudflare-worker/README.md). Zodra je 'm hebt gedeployed en de URL in script.js hebt gezet (<code>BOEKEN_WORKER_URL</code>), schrijft Claude echte boeken.</p>
      </div>
      <div class="boek-gen-balk">
        <button class="boek-stap-terug" onclick="renderBoekenGenres()">Nieuw boek beginnen</button>
      </div>
    </div>
  `;
}

// Render zodra DOM klaar is
if (document.readyState !== "loading") renderBoekenGenres();
else document.addEventListener("DOMContentLoaded", renderBoekenGenres);

// ── Spelletjes ────────────────────────────────────────────────

let huidigSpel = "penalty";

function kiesSpelletje(spel) {
  huidigSpel = spel;
  document.querySelectorAll(".spelletje-keuze-btn").forEach(b => {
    b.classList.toggle("actief", b.dataset.spel === spel);
  });
  stopSnake();
  if (spel === "penalty") renderPenalty();
  else if (spel === "snake") renderSnake();
}

// ── Penalty game ───────
let penaltyState = JSON.parse(localStorage.getItem("olliebet-penalty") || '{"goals":0,"saves":0,"pogingen":0}');

function slaPenaltyOp() {
  localStorage.setItem("olliebet-penalty", JSON.stringify(penaltyState));
}

function renderPenalty() {
  const el = document.getElementById("spelletje-inhoud");
  el.innerHTML = `
    <div class="penalty-game">
      <div class="penalty-score" id="penalty-score"></div>
      <div class="penalty-goal">
        <div class="penalty-net"></div>
        <div class="penalty-keeper" id="penalty-keeper">🧤</div>
        <div class="penalty-zones" id="penalty-zones">
          ${[0,1,2,3,4,5,6,7,8].map(i => `<div class="penalty-zone" data-zone="${i}"></div>`).join('')}
        </div>
        <div class="penalty-bal hidden" id="penalty-bal">⚽</div>
      </div>
      <div class="penalty-msg" id="penalty-msg">Klik in het doel om te schieten</div>
      <div class="penalty-acties">
        <button onclick="resetPenalty()" class="penalty-reset">Reset score</button>
      </div>
    </div>
  `;
  updatePenaltyScore();
  el.querySelectorAll(".penalty-zone").forEach(z => {
    z.addEventListener("click", () => schietPenalty(parseInt(z.dataset.zone, 10)));
  });
}

function updatePenaltyScore() {
  const el = document.getElementById("penalty-score");
  if (!el) return;
  const p = penaltyState;
  const perc = p.pogingen ? Math.round(100 * p.goals / p.pogingen) : 0;
  el.innerHTML = `⚽ <b>${p.goals}</b> goals · 🧤 <b>${p.saves}</b> saves · ${p.pogingen} pogingen (${perc}%)`;
}

let penaltyBezig = false;
function schietPenalty(zoneSpeler) {
  if (penaltyBezig) return;
  penaltyBezig = true;
  const zoneKeeper = Math.floor(Math.random() * 9);
  const keeperEl = document.getElementById("penalty-keeper");
  const balEl    = document.getElementById("penalty-bal");
  const msgEl    = document.getElementById("penalty-msg");
  const zonesEl  = document.getElementById("penalty-zones");
  const zoneSpEl = zonesEl.querySelector(`[data-zone="${zoneSpeler}"]`);
  const zoneKpEl = zonesEl.querySelector(`[data-zone="${zoneKeeper}"]`);

  // Bal animeren naar geschoten vak
  const goalRect = zonesEl.getBoundingClientRect();
  const spRect   = zoneSpEl.getBoundingClientRect();
  const kpRect   = zoneKpEl.getBoundingClientRect();
  balEl.classList.remove("hidden");
  balEl.style.left = `50%`;
  balEl.style.top  = `100%`;
  balEl.style.transform = `translate(-50%, -50%) scale(1)`;
  // Geef een tick zodat browser de start-state oppikt voordat we naar eind animeren
  requestAnimationFrame(() => {
    balEl.style.transition = "left 0.5s ease-out, top 0.5s ease-out, transform 0.5s ease-out";
    const x = ((spRect.left + spRect.width/2) - goalRect.left) / goalRect.width * 100;
    const y = ((spRect.top  + spRect.height/2) - goalRect.top)  / goalRect.height * 100;
    balEl.style.left = `${x}%`;
    balEl.style.top  = `${y}%`;
    balEl.style.transform = `translate(-50%, -50%) scale(0.6)`;
  });

  // Keeper duikt naar zijn vak
  const kx = ((kpRect.left + kpRect.width/2)  - goalRect.left) / goalRect.width * 100;
  const ky = ((kpRect.top  + kpRect.height/2) - goalRect.top)  / goalRect.height * 100;
  keeperEl.style.transition = "left 0.45s ease-out, top 0.45s ease-out";
  keeperEl.style.left = `${kx}%`;
  keeperEl.style.top  = `${ky}%`;

  setTimeout(() => {
    penaltyState.pogingen++;
    if (zoneKeeper === zoneSpeler) {
      penaltyState.saves++;
      msgEl.innerHTML = `🧤 <b>Gepakt!</b> De keeper koos hetzelfde vak.`;
      msgEl.className = "penalty-msg save";
    } else {
      penaltyState.goals++;
      msgEl.innerHTML = `⚽ <b>GOAL!</b> De keeper dook naar het verkeerde vak.`;
      msgEl.className = "penalty-msg goal";
    }
    slaPenaltyOp();
    updatePenaltyScore();
    // Reset na een tijdje
    setTimeout(() => {
      balEl.classList.add("hidden");
      balEl.style.transition = "none";
      keeperEl.style.transition = "left 0.4s ease-in-out, top 0.4s ease-in-out";
      keeperEl.style.left = "50%";
      keeperEl.style.top  = "85%";
      msgEl.className = "penalty-msg";
      msgEl.textContent = "Klik in het doel om te schieten";
      penaltyBezig = false;
    }, 1400);
  }, 500);
}

function resetPenalty() {
  if (!confirm("Score op 0 zetten?")) return;
  penaltyState = { goals: 0, saves: 0, pogingen: 0 };
  slaPenaltyOp();
  updatePenaltyScore();
}

// ── Snake game ───────
let snakeState = null;
let snakeLoop  = null;

function renderSnake() {
  const best = parseInt(localStorage.getItem("olliebet-snake-best") || "0", 10);
  const el = document.getElementById("spelletje-inhoud");
  el.innerHTML = `
    <div class="snake-game">
      <div class="snake-info">Score: <b id="snake-score">0</b> · Best: <b id="snake-best">${best}</b></div>
      <canvas id="snake-canvas" width="400" height="400" tabindex="0"></canvas>
      <div class="snake-hint">Pijltjes (of WASD) om te bewegen · swipen werkt op mobiel</div>
      <div class="penalty-acties">
        <button onclick="startSnake()">▶ Start / Restart</button>
      </div>
    </div>
  `;
  startSnake();
}

function startSnake() {
  stopSnake();
  const canvas = document.getElementById("snake-canvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const grid = 20;             // 20x20 cellen
  const cell = canvas.width / grid;
  snakeState = {
    canvas, ctx, grid, cell,
    snake: [{x: 10, y: 10}],
    dir:   {x: 1,  y: 0},
    nextDir: {x: 1, y: 0},
    food:  randomFood(grid, [{x:10,y:10}]),
    score: 0,
    dood:  false,
  };
  canvas.focus();
  tekenSnake();
  snakeLoop = setInterval(stapSnake, 120);

  // Toetsen
  const handler = (e) => {
    if (!snakeState) return;
    const map = {
      ArrowUp:    {x:0, y:-1}, w:{x:0, y:-1}, W:{x:0, y:-1},
      ArrowDown:  {x:0, y: 1}, s:{x:0, y: 1}, S:{x:0, y: 1},
      ArrowLeft:  {x:-1,y: 0}, a:{x:-1,y: 0}, A:{x:-1,y: 0},
      ArrowRight: {x: 1,y: 0}, d:{x: 1,y: 0}, D:{x: 1,y: 0},
    };
    const nd = map[e.key];
    if (!nd) return;
    // Niet 180° omkeren
    if (nd.x === -snakeState.dir.x && nd.y === -snakeState.dir.y) return;
    snakeState.nextDir = nd;
    e.preventDefault();
  };
  snakeState.keyHandler = handler;
  document.addEventListener("keydown", handler);

  // Touch swipes
  let tx=0, ty=0;
  const touchStart = (e) => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; };
  const touchEnd = (e) => {
    if (!snakeState) return;
    const dx = e.changedTouches[0].clientX - tx;
    const dy = e.changedTouches[0].clientY - ty;
    if (Math.abs(dx) < 20 && Math.abs(dy) < 20) return;
    let nd;
    if (Math.abs(dx) > Math.abs(dy)) nd = {x: dx>0?1:-1, y:0};
    else                              nd = {x:0, y: dy>0?1:-1};
    if (nd.x === -snakeState.dir.x && nd.y === -snakeState.dir.y) return;
    snakeState.nextDir = nd;
  };
  canvas.addEventListener("touchstart", touchStart, {passive:true});
  canvas.addEventListener("touchend", touchEnd, {passive:true});
  snakeState.touchStart = touchStart;
  snakeState.touchEnd = touchEnd;
}

function stopSnake() {
  if (snakeLoop) { clearInterval(snakeLoop); snakeLoop = null; }
  if (snakeState && snakeState.keyHandler) {
    document.removeEventListener("keydown", snakeState.keyHandler);
  }
  if (snakeState && snakeState.canvas) {
    snakeState.canvas.removeEventListener("touchstart", snakeState.touchStart);
    snakeState.canvas.removeEventListener("touchend",   snakeState.touchEnd);
  }
  snakeState = null;
}

function randomFood(grid, snake) {
  // Niet tegen de randen: blijf 1 cel weg van elke muur.
  while (true) {
    const f = {
      x: 1 + Math.floor(Math.random()*(grid-2)),
      y: 1 + Math.floor(Math.random()*(grid-2)),
    };
    if (!snake.some(s => s.x === f.x && s.y === f.y)) return f;
  }
}

function stapSnake() {
  const s = snakeState;
  if (!s || s.dood) return;
  s.dir = s.nextDir;
  const head = { x: s.snake[0].x + s.dir.x, y: s.snake[0].y + s.dir.y };
  // Muur?
  if (head.x < 0 || head.y < 0 || head.x >= s.grid || head.y >= s.grid) return gameOverSnake();
  // Zichzelf?
  if (s.snake.some(seg => seg.x === head.x && seg.y === head.y)) return gameOverSnake();
  s.snake.unshift(head);
  if (head.x === s.food.x && head.y === s.food.y) {
    s.score++;
    document.getElementById("snake-score").textContent = s.score;
    s.food = randomFood(s.grid, s.snake);
  } else {
    s.snake.pop();
  }
  tekenSnake();
}

function tekenSnake() {
  const s = snakeState;
  if (!s) return;
  const { ctx, canvas, cell } = s;
  ctx.fillStyle = "#0a1929";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // Voer
  ctx.fillStyle = "#e94560";
  ctx.beginPath();
  ctx.arc(s.food.x*cell + cell/2, s.food.y*cell + cell/2, cell/2 - 2, 0, Math.PI*2);
  ctx.fill();
  // Slang
  s.snake.forEach((seg, i) => {
    ctx.fillStyle = i === 0 ? "#7ee787" : "#4caf50";
    ctx.fillRect(seg.x*cell + 1, seg.y*cell + 1, cell - 2, cell - 2);
  });
}

function gameOverSnake() {
  const s = snakeState;
  if (!s) return;
  s.dood = true;
  const best = parseInt(localStorage.getItem("olliebet-snake-best") || "0", 10);
  if (s.score > best) {
    localStorage.setItem("olliebet-snake-best", String(s.score));
    document.getElementById("snake-best").textContent = s.score;
  }
  const { ctx, canvas } = s;
  ctx.fillStyle = "rgba(0,0,0,0.65)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#fff";
  ctx.font = "bold 32px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("Game Over", canvas.width/2, canvas.height/2 - 10);
  ctx.font = "20px sans-serif";
  ctx.fillText(`Score: ${s.score}`, canvas.width/2, canvas.height/2 + 24);
  if (snakeLoop) { clearInterval(snakeLoop); snakeLoop = null; }
}

// ═════════════════════════════════════════════════════════════════
// 🍞 BAKKEN — eigen recepten laten maken door AI
// ═════════════════════════════════════════════════════════════════

const BAKKEN_WORKER_URL = BOEKEN_WORKER_URL; // zelfde Worker, ander 'type'

let huidigBakken = null; // { zoek, keuze }

function toonBakkenSchermNaInloggen() {
  const auth   = document.getElementById("bakken-auth");
  const inhoud = document.getElementById("bakken-inhoud");
  const sub    = document.getElementById("bakken-sub");
  const userBalk = document.getElementById("bakken-user");
  const userNaam = document.getElementById("bakken-user-naam");
  if (!auth || !inhoud) return;

  const u = huidigeBoekGebruiker();
  if (u) {
    auth.classList.add("hidden");
    inhoud.classList.remove("hidden");
    if (sub) sub.textContent = `Lekker bakken, ${u.naam}!`;
    if (userBalk && userNaam) { userNaam.textContent = `👤 ${u.naam}`; userBalk.classList.remove("hidden"); }
    huidigBakken = null;
    renderBakkenWelkom();
    if (hulpOpenRecept) { const id = hulpOpenRecept; hulpOpenRecept = null; kiesSuggestie(id); }
  } else {
    auth.classList.remove("hidden");
    inhoud.classList.add("hidden");
    if (sub) sub.textContent = "Log in om een recept te maken";
    if (userBalk) userBalk.classList.add("hidden");
    renderBakkenAuth("login");
  }
}

function renderBakkenAuth(modus) {
  const el = document.getElementById("bakken-auth");
  if (!el) return;
  const fout = `<div class="boek-auth-fout hidden" id="bakken-auth-fout"></div>`;
  if (modus === "register") {
    el.innerHTML = `
      <div class="boek-auth-kaart">
        <h2>Account aanmaken</h2>
        <input type="text" id="bakken-auth-naam" class="boek-auth-input" placeholder="Gebruikersnaam" maxlength="20" autocomplete="username" />
        <input type="password" id="bakken-auth-ww" class="boek-auth-input" placeholder="Wachtwoord (min. 4 tekens)" autocomplete="new-password" />
        <input type="password" id="bakken-auth-ww2" class="boek-auth-input" placeholder="Wachtwoord nog eens" autocomplete="new-password" />
        ${fout}
        <button class="boek-auth-knop" onclick="doeBakkenRegister()">Account aanmaken</button>
        <p class="boek-auth-wissel">Heb je al een account? <a href="#" onclick="renderBakkenAuth('login'); return false;">Log in</a></p>
      </div>
    `;
  } else {
    el.innerHTML = `
      <div class="boek-auth-kaart">
        <h2>Inloggen</h2>
        <input type="text" id="bakken-auth-naam" class="boek-auth-input" placeholder="Gebruikersnaam" maxlength="20" autocomplete="username" />
        <input type="password" id="bakken-auth-ww" class="boek-auth-input" placeholder="Wachtwoord" autocomplete="current-password" />
        ${fout}
        <button class="boek-auth-knop" onclick="doeBakkenLogin()">Inloggen</button>
        <p class="boek-auth-wissel">Nog geen account? <a href="#" onclick="renderBakkenAuth('register'); return false;">Maak een account aan</a></p>
      </div>
    `;
  }
}

function bakkenAuthFout(msg) {
  const el = document.getElementById("bakken-auth-fout");
  if (el) { el.textContent = msg; el.classList.remove("hidden"); }
}

async function doeBakkenRegister() {
  const naam = (document.getElementById("bakken-auth-naam")?.value || "").trim();
  const ww   = document.getElementById("bakken-auth-ww")?.value || "";
  const ww2  = document.getElementById("bakken-auth-ww2")?.value || "";
  if (naam.length < 2) return bakkenAuthFout("Vul een gebruikersnaam in (min. 2 tekens).");
  if (ww.length < 4)   return bakkenAuthFout("Wachtwoord moet minimaal 4 tekens zijn.");
  if (ww !== ww2)      return bakkenAuthFout("De wachtwoorden komen niet overeen.");
  const sleutel = boekNaamSleutel(naam);
  if (!sleutel) return bakkenAuthFout("Ongeldige gebruikersnaam — gebruik letters/cijfers.");
  try {
    const res = await fetch(`${FIREBASE_URL}/boek-gebruikers/${sleutel}.json`);
    const bestaand = await res.json();
    if (bestaand) return bakkenAuthFout("Deze gebruikersnaam bestaat al — kies een andere of log in.");
    const hash = await hashWachtwoord(ww);
    await fetch(`${FIREBASE_URL}/boek-gebruikers/${sleutel}.json`, {
      method: "PUT",
      body: JSON.stringify({ naam, hash, aangemaakt: Date.now() })
    });
    slaBoekGebruikerOp({ naam, sleutel });
    toonBakkenSchermNaInloggen();
  } catch (e) {
    bakkenAuthFout("Er ging iets mis — probeer het nog eens.");
  }
}

async function doeBakkenLogin() {
  const naam = (document.getElementById("bakken-auth-naam")?.value || "").trim();
  const ww   = document.getElementById("bakken-auth-ww")?.value || "";
  if (!naam || !ww) return bakkenAuthFout("Vul gebruikersnaam en wachtwoord in.");
  const sleutel = boekNaamSleutel(naam);
  if (!sleutel) return bakkenAuthFout("Ongeldige gebruikersnaam.");
  try {
    const res = await fetch(`${FIREBASE_URL}/boek-gebruikers/${sleutel}.json`);
    const data = await res.json();
    if (!data || !data.hash) return bakkenAuthFout("Gebruikersnaam of wachtwoord klopt niet.");
    const hash = await hashWachtwoord(ww);
    if (hash !== data.hash) return bakkenAuthFout("Gebruikersnaam of wachtwoord klopt niet.");
    slaBoekGebruikerOp({ naam: data.naam || naam, sleutel });
    toonBakkenSchermNaInloggen();
  } catch (e) {
    bakkenAuthFout("Er ging iets mis — probeer het nog eens.");
  }
}

function renderBakkenWelkom() {
  const el = document.getElementById("bakken-inhoud");
  if (!el) return;
  huidigBakken = { zoek: "", keuze: null };
  el.innerHTML = `
    <div class="bakken-welkom-kop">
      <h2 class="bakken-welkom-titel">Wat wil je vandaag gaan bakken?</h2>
      <p class="bakken-welkom-sub">Typ bijvoorbeeld "cake", "appeltaart" of "pizza"</p>
    </div>
    <div class="bakken-zoek-wrap">
      <input class="bakken-zoek-input" id="bakken-zoek-input" placeholder="🔍 Zoek een recept..." maxlength="80" oninput="doeZoekSuggesties()" onkeydown="if(event.key==='Enter')doeZoekSuggesties()" />
    </div>
    <div id="bakken-zoek-resultaten"></div>

    <div class="boeken-mijn" id="bakken-mijn" style="margin-top:2.5rem;">
      <h3 class="boeken-mijn-titel">📒 Mijn recepten <span class="boeken-mijn-aantal" id="bakken-mijn-aantal"></span></h3>
      <div class="boeken-mijn-lijst" id="bakken-mijn-lijst">
        <p class="boeken-mijn-leeg">Laden...</p>
      </div>
    </div>

    <p class="bakken-over-link">
      <a href="#" onclick="toonBakkenOverOns(); return false;">Over Bakken →</a>
    </p>
  `;
  setTimeout(() => document.getElementById("bakken-zoek-input")?.focus(), 50);
  toonAlleRecepten();
  ladenMijnRecepten();
}

function toonAlleRecepten() {
  const resEl = document.getElementById("bakken-zoek-resultaten");
  if (!resEl) return;
  const bib = window.BAKKEN_BIBLIOTHEEK || [];
  toonSuggesties(bib, "");
}

function doeZoekSuggesties() {
  const inp = document.getElementById("bakken-zoek-input");
  const resEl = document.getElementById("bakken-zoek-resultaten");
  if (!inp || !resEl) return;
  const zoek = inp.value.trim().toLowerCase();
  huidigBakken = huidigBakken || {};
  huidigBakken.zoek = zoek;

  const bib = window.BAKKEN_BIBLIOTHEEK || [];
  let treffers;
  if (!zoek) {
    treffers = bib.slice();
  } else {
    treffers = bib.filter(r => {
      const hay = [r.naam, r.categorie, r.beschrijving, ...(r.tags || [])].join(" ").toLowerCase();
      return hay.includes(zoek);
    });
  }

  if (!treffers.length) {
    resEl.innerHTML = `
      <div style="text-align:center;margin-top:1.5rem;color:#fde4b0;text-shadow:0 1px 4px rgba(0,0,0,0.85);">
        <p style="font-size:1.1rem;">Nog geen recept voor "${escHtml(zoek)}" 😕</p>
        <p style="margin-top:0.5rem;">Probeer bijvoorbeeld:</p>
        <div class="bakken-knop-rij" style="justify-content:center;margin-top:0.8rem;">
          ${["cake","brood","koekjes","taart","pizza","muffins","pannenkoek","appel","chocolade"].map(t => `<button class="bakken-knop" onclick="document.getElementById('bakken-zoek-input').value='${t}'; doeZoekSuggesties();">${t}</button>`).join('')}
        </div>
      </div>
    `;
    return;
  }

  toonSuggesties(treffers, zoek);
}

function escHtml(t) {
  return String(t).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}

function toonSuggesties(treffers, zoek) {
  const resEl = document.getElementById("bakken-zoek-resultaten");
  if (!resEl) return;
  const kop = zoek
    ? `Resultaten voor "${escHtml(zoek)}" (${treffers.length})`
    : `Alle recepten (${treffers.length})`;
  resEl.innerHTML = `
    <h3 style="color:#fdf4e0;margin-top:1.5rem;text-shadow:0 1px 4px rgba(0,0,0,0.85);">${kop}</h3>
    <div class="bakken-soort-grid">
      ${treffers.map(r => `
        <button class="bakken-soort-kaart" onclick="kiesSuggestie('${r.id}')">
          <span class="bakken-soort-emoji">${r.emoji || "🍰"}</span>
          <div style="font-weight:600;">${escHtml(r.naam)}</div>
          ${r.beschrijving ? `<div style="font-size:0.8rem;opacity:0.85;margin-top:4px;">${escHtml(r.beschrijving)}</div>` : ''}
        </button>
      `).join('')}
    </div>
  `;
}

function kiesSuggestie(id) {
  const bib = window.BAKKEN_BIBLIOTHEEK || [];
  const r = bib.find(x => x.id === id);
  if (!r) return;
  huidigBakken = huidigBakken || {};
  huidigBakken.keuze = r;
  toonRecept(r.markdown, { soort: { naam: r.naam } });
}

function toonRecept(markdown, meta) {
  const el = document.getElementById("bakken-inhoud");
  if (!el) return;
  const html = receptNaarHtml(markdown);
  el.innerHTML = `
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:1rem;">
      <button class="boek-stap-terug" onclick="renderBakkenWelkom()">← Terug</button>
      <button class="boek-primair-knop" onclick="slaReceptOp(${JSON.stringify(markdown).replace(/"/g, '&quot;')}, '${meta.soort.naam}')">💾 Bewaar</button>
      <button class="boek-secundair-knop" onclick="printRecept()">🖨️ Print</button>
    </div>
    <div class="bakken-recept" id="bakken-recept-blad">${html}</div>
  `;
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function receptNaarHtml(md) {
  if (!md) return "";
  const regels = md.split('\n');
  let html = "";
  let inList = false;
  let listType = null;
  const closeList = () => { if (inList) { html += `</${listType}>`; inList = false; listType = null; } };
  for (const r of regels) {
    const s = r.trim();
    if (!s) { closeList(); continue; }
    if (s.startsWith("# ")) { closeList(); html += `<h1 class="bakken-titel">${esc(s.slice(2))}</h1>`; continue; }
    if (s.startsWith("## ")) { closeList(); html += `<h2 class="bakken-hoofdstuk">${esc(s.slice(3))}</h2>`; continue; }
    if (s.startsWith("### ")) { closeList(); html += `<h3 style="color:#7c2d12;">${esc(s.slice(4))}</h3>`; continue; }
    if (/^[-*] /.test(s)) {
      if (listType !== "ul") { closeList(); html += "<ul>"; inList = true; listType = "ul"; }
      html += `<li>${inline(s.replace(/^[-*] /, ""))}</li>`;
      continue;
    }
    if (/^\d+\.\s/.test(s)) {
      if (listType !== "ol") { closeList(); html += "<ol>"; inList = true; listType = "ol"; }
      html += `<li>${inline(s.replace(/^\d+\.\s/, ""))}</li>`;
      continue;
    }
    closeList();
    html += `<p>${inline(s)}</p>`;
  }
  closeList();
  return html;

  function esc(t) { return t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }
  function inline(t) {
    return esc(t)
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/\*([^*]+)\*/g, "<i>$1</i>");
  }
}

function printRecept() {
  const blad = document.getElementById("bakken-recept-blad");
  if (!blad) return;
  const w = window.open("", "_blank", "width=800,height=1000");
  if (!w) return;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Recept</title>
    <style>body{font-family:Georgia,serif;max-width:720px;margin:2rem auto;padding:0 1rem;line-height:1.6;color:#222;}
    h1{color:#7c2d12;border-bottom:2px solid #b45309;padding-bottom:0.4rem;}
    h2{color:#7c2d12;border-bottom:1px dashed #c08a3e;padding-bottom:0.3rem;margin-top:1.6rem;}
    ul,ol{padding-left:1.4rem;} li{margin:0.3rem 0;}</style></head><body>${blad.innerHTML}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

async function slaReceptOp(markdown, soortNaam) {
  const sleutel = (huidigeBoekGebruiker()?.sleutel);
  if (!sleutel) return alert("Log eerst in om op te slaan.");
  const titelMatch = /^#\s+(.+)$/m.exec(markdown);
  const titel = titelMatch ? titelMatch[1].trim() : `${soortNaam} recept`;
  try {
    await fetch(`${FIREBASE_URL}/boek-gebruikers/${sleutel}/recepten.json`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ titel, soort: soortNaam, markdown, opgeslagen: Date.now() })
    });
    alert("Recept opgeslagen!");
  } catch (e) {
    alert("Opslaan ging mis.");
  }
}

async function ladenMijnRecepten() {
  const sleutel = (huidigeBoekGebruiker()?.sleutel);
  const lijst = document.getElementById("bakken-mijn-lijst");
  const aantal = document.getElementById("bakken-mijn-aantal");
  if (!sleutel || !lijst) return;
  try {
    const data = await fetch(`${FIREBASE_URL}/boek-gebruikers/${sleutel}/recepten.json`).then(r => r.json());
    if (!data) { lijst.innerHTML = `<p class="boeken-mijn-leeg">Nog geen opgeslagen recepten.</p>`; if (aantal) aantal.textContent = ""; return; }
    const items = Object.entries(data).map(([k,v]) => ({ id: k, ...v })).sort((a,b) => (b.opgeslagen||0) - (a.opgeslagen||0));
    if (aantal) aantal.textContent = `(${items.length})`;
    lijst.innerHTML = items.map(it => `
      <div class="boeken-mijn-item">
        <div style="flex:1;min-width:0;cursor:pointer;" onclick="openOpgeslagenRecept('${it.id}')">
          <div class="boeken-mijn-item-titel">${(it.titel || 'Recept').replace(/</g,'&lt;')}</div>
          <div class="boeken-mijn-item-sub">${it.soort || ''}</div>
        </div>
        <button class="boeken-mijn-item-x" onclick="verwijderOpgeslagenRecept('${it.id}')" title="Verwijder">×</button>
      </div>
    `).join('');
  } catch (e) {
    lijst.innerHTML = `<p class="boeken-mijn-leeg">Laden ging mis.</p>`;
  }
}

async function openOpgeslagenRecept(id) {
  const sleutel = (huidigeBoekGebruiker()?.sleutel);
  if (!sleutel) return;
  try {
    const data = await fetch(`${FIREBASE_URL}/boek-gebruikers/${sleutel}/recepten/${id}.json`).then(r => r.json());
    if (!data) return;
    toonRecept(data.markdown || "", { soort: { naam: data.soort || "" } });
  } catch (e) {}
}

async function verwijderOpgeslagenRecept(id) {
  const sleutel = (huidigeBoekGebruiker()?.sleutel);
  if (!sleutel) return;
  if (!confirm("Dit recept verwijderen?")) return;
  try {
    await fetch(`${FIREBASE_URL}/boek-gebruikers/${sleutel}/recepten/${id}.json`, { method: "DELETE" });
    ladenMijnRecepten();
  } catch (e) {}
}

function toonBakkenOverOns() {
  const el = document.getElementById("bakken-inhoud");
  if (!el) return;
  el.innerHTML = `
    <button class="boek-stap-terug" onclick="renderBakkenWelkom()">← Terug</button>
    <div class="over-hero">
      <div class="over-hero-emoji">🍞</div>
      <h2 class="over-hero-titel">Bakken</h2>
      <p class="over-hero-sub">Jouw eigen recepten, in een paar klikken.</p>
    </div>

    <section class="over-sect">
      <h3 class="over-sect-titel">Zo werkt het</h3>
      <div class="over-grid">
        <div class="over-kaart"><div class="over-kaart-nr">1</div><b>Kies wat je bakt</b><p>Van brood tot taart tot pizza.</p></div>
        <div class="over-kaart"><div class="over-kaart-nr">2</div><b>Stel je wens in</b><p>Tijd, moeilijkheid, smaak of ingrediënten die je al hebt.</p></div>
        <div class="over-kaart"><div class="over-kaart-nr">3</div><b>Krijg je recept</b><p>Met ingrediëntenlijst en stap-voor-stap uitleg. Printen kan ook.</p></div>
        <div class="over-kaart"><div class="over-kaart-nr">4</div><b>Bewaar je favorieten</b><p>Opgeslagen recepten staan voor je klaar in "Mijn recepten".</p></div>
      </div>
    </section>

    <section class="over-sect">
      <h3 class="over-sect-titel">Prijs</h3>
      <div class="over-prijs">Voorlopig gratis tijdens de testperiode.</div>
    </section>

    <footer class="over-voet">
      <div class="over-voet-emoji">👋</div>
      <p><b>Olliebet</b> — hobbyproject van Olivier.</p>
    </footer>
  `;
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ═════════════════════════════════════════════════════════════════

(function initCodeGate() {
  const gate = document.getElementById("code-gate");
  if (!gate) return;
  if (sessionStorage.getItem("olliebet-toegang") === "ja") {
    gate.classList.add("hidden");
    toonChatbot();
    const app = sessionStorage.getItem("olliebet-app");
    if (app === "voetbal" || app === "boeken" || app === "bakken") {
      kiesApp(app);
    } else {
      toonAppKeuze();
    }
    return;
  }
  const input = document.getElementById("code-input");
  input.focus();
  input.addEventListener("keydown", e => {
    if (e.key === "Enter") controleerCode();
  });
})();

// ═════════════════════════════════════════════════════════════════
// 🤖 RECEPTENHULP — zwevend robotje rechtsonder
// Zoekt alleen in BAKKEN_BIBLIOTHEEK: geen AI, geen key, geen kosten.
// ═════════════════════════════════════════════════════════════════

let hulpBegroet = false;
var hulpOpenRecept = null; // recept dat na het inloggen open moet

const HULP_SNELKNOPPEN = ["Verras me", "Maak een menu", "Menu uit een land", "Iets snels", "Iets met chocolade", "Vertel een grapje"];

// Zelf aanpassen mag! Zet elk grapje tussen aanhalingstekens, met een komma erachter.
const HULP_GRAPJES = [
  "Wat zegt een brood tegen een ander brood? Jij ziet er goed gerezen uit!",
  "Waarom ging het koekje naar de dokter? Het voelde zich kruimelig.",
  "Welke taart is altijd te laat? De slak-room-taart!",
  "Waarom is de pizza zo populair? Hij heeft voor iedereen een punt.",
];

const HULP_CATEGORIEEN = {
  voorgerecht: "voorgerecht", voorgerechten: "voorgerecht", voorgerechtje: "voorgerecht",
  hoofdgerecht: "hoofdgerecht", hoofdgerechten: "hoofdgerecht", avondeten: "hoofdgerecht",
  toetje: "dessert", toetjes: "dessert", nagerecht: "dessert", nagerechten: "dessert", dessert: "dessert", desserts: "dessert",
  koekje: "koekjes", koekjes: "koekjes", koek: "koekjes",
  taart: "taart", taarten: "taart", taartje: "taart", cake: "cake", cakes: "cake", cakeje: "cake",
  brood: "brood", broden: "brood", broodje: "brood", broodjes: "brood",
  muffin: "muffins", muffins: "muffins", cupcake: "muffins", cupcakes: "muffins",
  pizza: "pizza", pizzas: "pizza", pasta: "pasta", pastas: "pasta", kerst: "kerst", kerstmis: "kerst",
  pannenkoek: "pannenkoeken", pannenkoeken: "pannenkoeken", pannekoek: "pannenkoeken", pannekoeken: "pannenkoeken",
};

const HULP_SYNONIEMEN = {
  chocola: ["choco"], chocolade: ["choco"], choco: ["choco"],
  vis: ["vis", "zalm", "tonijn", "kabeljauw", "garnalen", "makreel", "rivierkreeft"],
  noten: ["noten", "noot", "amandel", "pecan", "pistache", "pinda", "marsepein", "spijs"],
  aardbeien: ["aardbei"], appels: ["appel"], bananen: ["banaan", "bananen"], banaan: ["banaan", "bananen"],
  citroenen: ["citroen"], tomaten: ["tomaat", "tomaten"], tomaat: ["tomaat", "tomaten"],
  eieren: ["ei", "eieren", "eidooier", "eiwit"], ei: ["ei", "eieren", "eidooier", "eiwit"],
  soepen: ["soep"], salades: ["salade"], frambozen: ["framboos", "frambozen"],
};

const HULP_VULWOORDEN = new Set(("ik wil graag heb zin in iets wat een de het met van voor en of er is zijn kan kun je jij mij me mijn " +
  "geef zoek laat zien recept recepten recepte lekker lekkers lekkere maken bakken koken eten om te dat die uit op aan bij als " +
  "nog ook wel maar vandaag vanavond heel erg leuk leuke weet hebt welke hoe maak alsjeblieft aub gerecht gerechten").split(" "));

function hulpNormaal(t) {
  return String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

function hulpBib() { return window.BAKKEN_BIBLIOTHEEK || []; }

// Korte woorden moeten precies kloppen ("ei" zit anders ook in "klein").
function hulpBevat(woorden, term) {
  return woorden.some(w => w === term || (term.length >= 4 && w.includes(term)) || (term.length === 3 && w.startsWith(term)));
}

function hulpIngredienten(r) {
  const m = r.markdown.match(/## Ingrediënten\n([\s\S]*?)\n## /);
  return hulpNormaal(m ? m[1] : "").split(" ");
}

function hulpMinuten(r) {
  const tijd = (r.markdown.match(/\*\*Tijd:\*\* ([^·]*)/) || [])[1] || "";
  if (/dag|nacht|\+|met |-/.test(tijd)) return Infinity;
  const uur = tijd.match(/(\d+)\s*u/), min = tijd.match(/(\d+)\s*min/);
  if (!uur && !min) return Infinity;
  return (uur ? +uur[1] * 60 : 0) + (min ? +min[1] : 0);
}

function hulpKies(lijst, aantal) {
  const over = lijst.slice(), uit = [];
  while (over.length && uit.length < aantal) uit.push(over.splice(Math.floor(Math.random() * over.length), 1)[0]);
  return uit;
}

function hulpZoek(vraag) {
  const alles = hulpNormaal(vraag).split(" ").filter(Boolean);
  const wel = [], niet = [];
  let snel = false, categorie = null, zonder = false;
  for (const w of alles) {
    if (w === "zonder" || w === "geen") { zonder = true; continue; }
    if (/^snel/.test(w) || w === "vlug") { snel = true; continue; }
    if (HULP_VULWOORDEN.has(w)) { if (w === "met") zonder = false; continue; }
    if (!zonder && !categorie && HULP_CATEGORIEEN[w]) { categorie = HULP_CATEGORIEEN[w]; continue; }
    (zonder ? niet : wel).push(HULP_SYNONIEMEN[w] || [w]);
  }
  if (!wel.length && !niet.length && !snel && !categorie) return null;

  const treffers = [];
  for (const r of hulpBib()) {
    const naam = hulpNormaal(r.naam).split(" ");
    const info = hulpNormaal([r.categorie, r.beschrijving, ...(r.tags || [])].join(" ")).split(" ");
    const ing = hulpIngredienten(r);
    if (categorie && r.categorie !== categorie && !hulpBevat(info, categorie) && !hulpBevat(naam, categorie)) continue;
    if (snel && hulpMinuten(r) > 30) continue;
    if (niet.some(ts => ts.some(t => hulpBevat(naam, t) || hulpBevat(info, t) || hulpBevat(ing, t)))) continue;
    let punten = categorie && r.categorie === categorie ? 2 : 0;
    const past = wel.every(ts => {
      const p = ts.some(t => hulpBevat(naam, t)) ? 10 : ts.some(t => hulpBevat(info, t)) ? 5 : ts.some(t => hulpBevat(ing, t)) ? 1 : 0;
      punten += p;
      return p > 0;
    });
    if (past) treffers.push({ r, punten });
  }
  treffers.sort((a, b) => b.punten - a.punten);
  return { recepten: treffers.map(t => t.r), zonder: niet.length > 0 };
}

// Menu uit één land: per gang een paar recepten (id's uit data/bakken-recepten.js).
const HULP_LANDEN = {
  "Italië": { vlag: "🇮🇹", woorden: /\bital/, voor: ["burrata-tomaat", "bruschetta-tomaat", "caprese", "minestrone"],
    hoofd: ["groentelasagne", "champignonrisotto", "cannelloni-spinazie-ricotta", "pasta-pesto", "linzenbolognese"], na: ["tiramisu", "panna-cotta", "cannoli"] },
  "Frankrijk": { vlag: "🇫🇷", woorden: /\b(frankrijk|frans)/, voor: ["franse-uiensoep", "olijventapenade"],
    hoofd: ["ratatouille", "aardappelgratin"], na: ["creme-brulee", "chocolade-mousse", "ile-flottante", "clafoutis", "tarte-tatin"] },
  "Spanje": { vlag: "🇪🇸", woorden: /\bspa(nje|ans)/, voor: ["gazpacho", "knoflookgarnalen"],
    hoofd: ["paella-garnalen", "spaanse-tortilla"], na: ["churros"] },
  "Griekenland": { vlag: "🇬🇷", woorden: /\bgriek/, voor: ["tzatziki", "griekse-salade"],
    hoofd: ["moussaka-linzen", "spanakopita"], na: ["baklava"] },
  "Nederland": { vlag: "🇳🇱", woorden: /\b(nederland|holland)/, voor: ["mosterdsoep"],
    hoofd: ["hutspot", "boerenkoolstamppot", "andijviestamppot", "zuurkoolschotel", "kabeljauw-mosterdsaus"], na: ["poffertjes", "appeltaart", "wentelteefjes"] },
  "Engeland": { vlag: "🇬🇧", woorden: /\b(engels|engeland|brits)/, voor: ["makreelpate"],
    hoofd: ["fish-and-chips-oven", "vispastei-aardappel"], na: ["eton-mess", "appel-crumble", "broodpudding"] },
  "Mexico": { vlag: "🇲🇽", woorden: /\bmexic/, voor: ["guacamole"],
    hoofd: ["vistacos", "quesadillas-bonen", "burrito-bowl"], na: ["tres-leches"] },
  "Indonesië": { vlag: "🇮🇩", woorden: /\bindones/, voor: ["loempiaatjes-oven"],
    hoofd: ["groente-nasi", "groentebami"], na: ["pisang-goreng-oven"] },
  "India": { vlag: "🇮🇳", woorden: /\bindia/, voor: ["samosas-oven"],
    hoofd: ["kikkererwtencurry"], na: ["mangolassi"] },
};

function hulpLandMenu(land) {
  const l = HULP_LANDEN[land];
  const gang = ids => hulpKies(hulpBib().filter(r => ids.includes(r.id)), 1);
  return { tekst: `${l.vlag} Jouw menu uit ${land}: een voorgerecht, een hoofdgerecht en een toetje.`,
    recepten: [...gang(l.voor), ...gang(l.hoofd), ...gang(l.na)], keuzes: [`Nog een menu uit ${land}`, "Menu uit een ander land"] };
}

function hulpAntwoord(vraag) {
  const v = hulpNormaal(vraag);
  if (/allergi|gluten|lactose/.test(v)) {
    return { tekst: "Op allergieën kan ik niet veilig zoeken. Lees altijd zelf alle ingrediënten en de verpakking, en vraag het bij twijfel aan iemand die het zeker weet." };
  }
  if (/grap|mop/.test(v)) return { tekst: hulpKies(HULP_GRAPJES, 1)[0] };
  if (/verras|random|willekeurig|weet (ik )?niet/.test(v)) {
    return { tekst: "Wat dacht je van deze?", recepten: hulpKies(hulpBib(), 1) };
  }
  const land = Object.keys(HULP_LANDEN).find(l => HULP_LANDEN[l].woorden.test(v));
  const wilMenu = /menu|driegangen|gangen/.test(v);
  if (land && (wilMenu || v.split(" ").includes(hulpNormaal(land)))) return hulpLandMenu(land);
  if (/\bland(en)?\b/.test(v)) {
    return { tekst: "Uit welk land wil je een menu?", keuzes: Object.keys(HULP_LANDEN).map(l => `${HULP_LANDEN[l].vlag} ${l}`) };
  }
  if (wilMenu) {
    const gang = c => hulpKies(hulpBib().filter(r => r.categorie === c), 1);
    return { tekst: "Jouw menu: een voorgerecht, een hoofdgerecht en een toetje. Eet smakelijk!",
      recepten: [...gang("voorgerecht"), ...gang("hoofdgerecht"), ...gang("dessert")] };
  }
  if (/^(hoi|hallo|hey|hai|hee|goede\w*)( |$)/.test(v) && v.split(" ").length <= 2) return { tekst: "Hoi! Waar heb je zin in?" };
  if (/dank|bedankt|thanks/.test(v)) return { tekst: "Graag gedaan! Veel plezier in de keuken. 👩‍🍳" };
  if (/^help$|wat kun je|wat kan je|wie ben je/.test(v)) {
    return { tekst: "Ik ben een robotje dat zoekt in alle recepten van Olliebet. Typ bijvoorbeeld \"soep met tomaat\", \"snel toetje\", \"menu uit Italië\" of \"koekjes zonder noten\"." };
  }
  const uitslag = hulpZoek(vraag);
  if (!uitslag) return { tekst: "Dat snap ik niet helemaal. Noem een ingrediënt of gerecht, zoals \"iets met zalm\"." };
  const n = uitslag.recepten.length;
  if (!n) return { tekst: "Daar heb ik geen recept voor gevonden. Probeer eens één woord, zoals \"appel\" of \"pasta\"." };
  let tekst = n === 1 ? "Ik heb er één gevonden:" : `Ik heb er ${n} gevonden:`;
  if (uitslag.zonder) tekst += " (Heb je een allergie? Controleer dan altijd zelf de ingrediënten.)";
  return { tekst, recepten: uitslag.recepten };
}

function hulpOpen(id) {
  hulpOpenRecept = id;
  chatbotToggle();
  kiesApp("bakken"); // opent het recept meteen, of zodra je bent ingelogd
}

function hulpToonRecepten(recepten) {
  const lijst = document.getElementById("chatbot-berichten");
  if (!lijst || !recepten || !recepten.length) return;
  const vak = document.createElement("div");
  vak.className = "hulp-recepten";
  lijst.appendChild(vak);
  let getoond = 0;
  const toonMeer = () => {
    vak.querySelector(".hulp-meer")?.remove();
    for (const r of recepten.slice(getoond, getoond + 5)) {
      const knop = document.createElement("button");
      knop.className = "hulp-recept";
      knop.textContent = `${r.emoji || "🍰"} ${r.naam}`;
      knop.onclick = () => hulpOpen(r.id);
      vak.appendChild(knop);
    }
    getoond += 5;
    if (getoond < recepten.length) {
      const meer = document.createElement("button");
      meer.className = "hulp-meer";
      meer.textContent = `Toon meer (nog ${recepten.length - getoond})`;
      meer.onclick = toonMeer;
      vak.appendChild(meer);
    }
  };
  toonMeer();
}

function hulpToonKeuzes(keuzes) {
  const lijst = document.getElementById("chatbot-berichten");
  if (!lijst || !keuzes || !keuzes.length) return;
  const vak = document.createElement("div");
  vak.className = "hulp-snel hulp-keuzes";
  for (const k of keuzes) {
    const knop = document.createElement("button");
    knop.textContent = k;
    knop.onclick = () => hulpVraag(k);
    vak.appendChild(knop);
  }
  lijst.appendChild(vak);
}

function chatbotToggle() {
  const wrap = document.getElementById("chatbot");
  const paneel = document.getElementById("chatbot-paneel");
  if (!wrap || !paneel) return;
  const open = !paneel.classList.contains("hidden");
  paneel.classList.toggle("hidden", open);
  wrap.classList.toggle("open", !open);
  if (open) return;
  if (!hulpBegroet) {
    hulpBegroet = true;
    chatbotRenderBericht("bot", `Hoi! Ik ben de receptenhulp. Ik ken ${hulpBib().length} recepten. Waar heb je zin in?`);
    const rij = document.getElementById("hulp-snel");
    for (const t of HULP_SNELKNOPPEN) {
      const knop = document.createElement("button");
      knop.textContent = t;
      knop.onclick = () => hulpVraag(t);
      rij?.appendChild(knop);
    }
  }
  setTimeout(() => document.getElementById("chatbot-input")?.focus(), 100);
}

function chatbotRenderBericht(rol, tekst) {
  const lijst = document.getElementById("chatbot-berichten");
  if (!lijst) return null;
  const el = document.createElement("div");
  el.className = `chatbot-bericht ${rol === "user" ? "gebruiker" : "bot"}`;
  el.textContent = tekst;
  lijst.appendChild(el);
  return el;
}

function hulpVraag(vraag) {
  const eigen = chatbotRenderBericht("user", vraag);
  const a = hulpAntwoord(vraag);
  chatbotRenderBericht("bot", a.tekst);
  hulpToonRecepten(a.recepten);
  hulpToonKeuzes(a.keuzes);
  const lijst = document.getElementById("chatbot-berichten");
  if (lijst && eigen) lijst.scrollTop = eigen.offsetTop - lijst.offsetTop - 10;
}

function chatbotStuur() {
  const inp = document.getElementById("chatbot-input");
  const vraag = inp ? inp.value.trim() : "";
  if (!vraag) return;
  inp.value = "";
  hulpVraag(vraag);
  inp.focus();
}
