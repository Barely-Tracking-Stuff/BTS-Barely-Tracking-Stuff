/* Barely Tracking Stuff — local-only time tracker for BTS staff.
 * All data lives in this browser's IndexedDB on the user's PC. Optional mirror
 * to a folder they pick (e.g. OneDrive) via the File System Access API.
 * No server, no login, no telemetry.
 */
"use strict";

const APP_VERSION = "1.17.1";

/* ================= Helpers ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = (n) => String(n).padStart(2, "0");
const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => dateStr(new Date());
const parseDate = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return dateStr(d); };
const toMin = (t) => { if (!t) return 0; const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const fromMin = (m) => { m = Math.max(0, Math.min(1439, Math.round(m))); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fmtDay = (s) => { const d = parseDate(s); return `${DAYS[d.getDay()]} ${pad(d.getDate())} ${MONTHS[d.getMonth()]}`; };
const fmtDayLong = (s) => `${fmtDay(s)} ${parseDate(s).getFullYear()}`;
const fmtAU = (s) => { const d = parseDate(s); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
const weekStart = (s) => { const d = parseDate(s); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); return dateStr(d); };
const h2 = (n) => (Math.round((n || 0) * 100) / 100).toFixed(2);
const fmtDur = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`; };
const titleCase = (s) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\bBts\b/g, "BTS").replace(/\bWo\b/g, "WO").replace(/\bIpm\b/g, "IPM").replace(/\bNata\b/g, "NATA").replace(/\bHtm\b/g, "HTM").replace(/\bIct\b/g, "ICT").replace(/\bAs(\d)/g, "AS$1");
const isDigits = (s) => /^\d+$/.test(String(s ?? "").trim());

/* ================= Icons ================= */
const ICONS = {
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  download: '<path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14"/>',
  upload: '<path d="M12 16V5m0 0-4 4m4-4 4 4M5 20h14"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  float: '<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="12" width="7" height="5" rx="1" fill="currentColor"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  chevL: '<path d="m15 6-6 6 6 6"/>',
  chevR: '<path d="m9 6 6 6-6 6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10h14V9M10 13h4"/>',
  dup: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  outlook: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14.9-4M4 13a8 8 0 0 0 14.9 4"/><path d="M4 3v4h4M20 21v-4h-4"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17v.5"/>',
  chevD: '<path d="m6 9 6 6 6-6"/>',
  star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z"/>',
  kbd: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  home: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
};
const ic = (n, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ""}</svg>`;

/* ================= Themes ================= */
const THEMES = [
  { id: "apple-classic", name: "Apple Classic", dark: false, pair: "obsidian-pro", chips: ["#F9F9FB", "#0058BC", "#FE9400"] },
  { id: "clinical-mint", name: "Clinical Mint", dark: false, pair: "midnight-teal", chips: ["#F3FAF8", "#0D9488", "#F59E0B"] },
  { id: "warm-sand", name: "Warm Sand", dark: false, pair: "graphite-violet", chips: ["#FAF8F5", "#B45309", "#64748B"] },
  { id: "nordic-slate", name: "Nordic Slate", dark: false, pair: "oled-crimson", chips: ["#F4F7FA", "#2563EB", "#F59E0B"] },
  { id: "obsidian-pro", name: "Obsidian Pro", dark: true, pair: "apple-classic", chips: ["#111415", "#4B9DFF", "#FF9F0A"] },
  { id: "midnight-teal", name: "Midnight Teal", dark: true, pair: "clinical-mint", chips: ["#0B1416", "#2DD4BF", "#FBBF24"] },
  { id: "graphite-violet", name: "Graphite Violet", dark: true, pair: "warm-sand", chips: ["#18181B", "#818CF8", "#F472B6"] },
  { id: "oled-crimson", name: "OLED Crimson", dark: true, pair: "nordic-slate", chips: ["#000000", "#FB7185", "#38BDF8"] },
];
const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];

/* ================= State & storage ================= */
const DEFAULT_SETTINGS = {
  name: "", empCode: "",
  dayStart: "08:00", dayEnd: "16:30",
  goal: 8, billedTarget: 6, nonBilledTarget: 2,
  roundTo: 0, defaultRate: 1, defaultBillable: true,
  showOffHours: false, saveHistory: true, autoBackup: true,
  theme: "apple-classic", outlook: "on", onboarded: false,
  startWithWindows: false, aimsUrl: "", pasteHeader: false, taskView: "list", olImport: true, olImportIds: [], tourDone: false, calColor: "project", leave: {}, popOnStart: false, lastVersion: "",
};
// Starting projects come from starting-projects.js (empty by default). Users can edit, add or import their own.
const SEED_PROJECTS = Array.isArray(window.BTS_STARTING_PROJECTS) ? window.BTS_STARTING_PROJECTS : [];

const S = {
  settings: { ...DEFAULT_SETTINGS },
  projects: [],
  codes: {}, // code -> enabled
  entries: [],
  tasks: [],
  timer: { running: false, start: null, action: "", projectId: "", response: "", billable: true, taskId: null },
  exports: [],
};
let folderHandle = null; // FileSystemDirectoryHandle (OneDrive etc.)

const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open("bts-tracker", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  get(k) {
    return new Promise((res, rej) => {
      const t = this.db.transaction("kv").objectStore("kv").get(k);
      t.onsuccess = () => res(t.result);
      t.onerror = () => rej(t.error);
    });
  },
  set(k, v) {
    return new Promise((res, rej) => {
      const tx = this.db.transaction("kv", "readwrite");
      tx.objectStore("kv").put(v, k);
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  },
};
const KEYS = ["settings", "projects", "codes", "entries", "tasks", "timer", "exports"];
const dirty = new Set();
let saveTimer = null;
function save(...keys) {
  keys.forEach((k) => dirty.add(k));
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 250);
}
async function flush() {
  const keys = [...dirty];
  dirty.clear();
  for (const k of keys) await DB.set(k, S[k]);
  if (keys.some((k) => k !== "timer")) scheduleAutoBackup();
}
async function loadState() {
  await DB.open();
  for (const k of KEYS) {
    const v = await DB.get(k);
    if (v !== undefined) S[k] = v;
  }
  S.settings = { ...DEFAULT_SETTINGS, ...S.settings };
  if (!S.projects.length && !(await DB.get("seeded"))) {
    S.projects = [];
    SEED_PROJECTS.forEach(([name, wo]) => S.projects.push({ id: uid(), wo: cleanWO(wo), name, site: "", defaultResponse: "", defaultBillable: true, archived: false, color: nextProjectColour() }));
    await DB.set("seeded", true);
    save("projects");
  }
  S.projects.forEach((p) => { if (p.wo != null) p.wo = cleanWO(p.wo); }); // tidy work orders saved with spaces
  ensureProjectColours();
  if (!Object.keys(S.codes).length) resetCodes(false);
  S.tasks.forEach((t) => normTask(t)); // older tasks get priority/stage fields
  folderHandle = (await DB.get("folderHandle")) || null;
}
function resetCodes(doSave = true) {
  S.codes = {};
  for (const c of window.EA_CODES) S.codes[c.code] = window.EA_DEFAULT_ENABLED.includes(c.code);
  if (doSave) save("codes");
}

/* ================= Derived ================= */
const proj = (id) => S.projects.find((p) => p.id === id);
const codeInfo = (c) => window.EA_CODES.find((x) => x.code === c);
const codeLabel = (c) => { const i = codeInfo(c); return i ? `${c} ${titleCase(i.name)}` : c; };
const enabledCodes = () => window.EA_CODES.filter((c) => S.codes[c.code]);
function roundH(h) {
  const r = Number(S.settings.roundTo) || 0;
  return r ? Math.round(h / r) * r : h;
}
const rawHours = (e) => Math.max(0, toMin(e.end) - toMin(e.start)) / 60;
const hours = (e) => Math.round(roundH(rawHours(e)) * 100) / 100;
const entriesOn = (d) => S.entries.filter((e) => e.date === d).sort((a, b) => toMin(a.start) - toMin(b.start));
const entriesBetween = (from, to) => S.entries.filter((e) => e.date >= from && e.date <= to).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
function totals(list) {
  let t = 0, b = 0;
  for (const e of list) { const h = hours(e); t += h; if (e.billable) b += h; }
  return { total: t, billed: b, non: t - b };
}
/* Project colours: 8 colour-blind checked slots (light and dark steps live in index.html as --p1..--p8).
 * Stored as a slot number so they follow the theme. 0 = grey. */
/* ECRI-AIMS takes a maximum of 500 characters in the labour line (Action) */
const ACTION_MAX = 500;
const clipAction = (s) => String(s ?? "").slice(0, ACTION_MAX);
const PCOLOURS = [
  { n: 1, name: "Blue" }, { n: 2, name: "Orange" }, { n: 3, name: "Aqua" }, { n: 4, name: "Yellow" },
  { n: 5, name: "Pink" }, { n: 6, name: "Green" }, { n: 7, name: "Violet" }, { n: 8, name: "Red" }, { n: 0, name: "Grey" },
];
function ensureProjectColours() {
  const missing = S.projects.filter((p) => p.color == null);
  if (!missing.length) return;
  missing.forEach((p) => (p.color = nextProjectColour()));
  save("projects");
}
function nextProjectColour() {
  // least-used colour among active projects, in fixed slot order on a tie
  const used = {};
  S.projects.filter((p) => !p.archived && p.color).forEach((p) => (used[p.color] = (used[p.color] || 0) + 1));
  let best = 1;
  for (let n = 1; n <= 8; n++) if ((used[n] || 0) < (used[best] || 0)) best = n;
  return best;
}
const pcol = (p) => (p && p.color ? `var(--p${p.color})` : "var(--p0)");
const entryCol = (e) => pcol(proj(e.projectId));
const projDot = (p, extra = "") => `<span class="dot" style="background:${pcol(p)}${extra}"></span>`;
const projChip = (p) => (p ? `<span class="pill pchip" style="--pc:${pcol(p)}">${projDot(p)}${esc(p.name)}</span>` : "");
const projLabel = (p) => (p ? `${p.name} (${p.wo})` : "No project");
// Work orders never contain spaces, so strip any that get typed or pasted in
const cleanWO = (s) => String(s ?? "").replace(/\s+/g, "");
const entryWO = (e) => cleanWO(proj(e.projectId)?.wo ?? e.wo ?? "");
const entryProjName = (e) => proj(e.projectId)?.name ?? e.projectName ?? "";
const isWorkday = (d) => { const w = parseDate(d).getDay(); return w !== 0 && w !== 6; };

/* ================= Toast & modal ================= */
let toastT = null;
function toast(msg, action, ms) {
  const el = $("#toast");
  el.innerHTML = esc(msg) + (action ? ` &nbsp;<button class="btn sm" id="toast-act" style="height:24px">${esc(action.label)}</button>` : "");
  el.classList.add("show");
  if (action) $("#toast-act").onclick = () => { el.classList.remove("show"); action.fn(); };
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove("show"), ms || (action ? 6000 : 2600));
}
function openModal(html, { wide = false, onMount, dismissable = true } = {}) {
  const root = $("#modal-root");
  root.innerHTML = `<div class="scrim" data-scrim><div class="modal ${wide ? "wide" : ""}" role="dialog" aria-modal="true">${html}</div></div>`;
  const scrim = root.firstElementChild;
  if (dismissable) {
    scrim.addEventListener("mousedown", (e) => { if (e.target === scrim) closeModal(); });
  }
  onMount && onMount(scrim.firstElementChild);
  const f = scrim.querySelector("[autofocus]") || scrim.querySelector("input,select,textarea,button");
  f && f.focus();
  return scrim.firstElementChild;
}
function closeModal() { $("#modal-root").innerHTML = ""; }
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("#modal-root").innerHTML && !$("[data-locked]")) closeModal(); });
function confirmBox(title, body, okLabel = "Confirm", danger = false) {
  return new Promise((res) => {
    openModal(`<div class="modal-head"><h2>${esc(title)}</h2></div><div class="modal-body"><p style="margin:0">${body}</p></div>
      <div class="modal-foot"><div class="spacer"></div><button class="btn" data-x="no">Cancel</button><button class="btn ${danger ? "danger" : "primary"}" data-x="yes">${esc(okLabel)}</button></div>`, {
      onMount: (m) => {
        m.querySelector('[data-x="no"]').onclick = () => { closeModal(); res(false); };
        m.querySelector('[data-x="yes"]').onclick = () => { closeModal(); res(true); };
      },
    });
  });
}

/* ================= Select builders ================= */
function projectOptions(selected, { includeArchived = false, blank = "Pick a project" } = {}) {
  const list = S.projects.filter((p) => includeArchived || !p.archived || p.id === selected);
  return `<option value="">${esc(blank)}</option>` + list.map((p) => `<option value="${p.id}" ${p.id === selected ? "selected" : ""}>${esc(projLabel(p))}</option>`).join("");
}
function codeOptions(selected, { blank = "Pick a code", short = false } = {}) {
  const list = enabledCodes();
  if (selected && !S.codes[selected] && codeInfo(selected)) list.push(codeInfo(selected));
  return `<option value="">${esc(blank)}</option>` + list.map((c) => `<option value="${c.code}" ${c.code === selected ? "selected" : ""}>${esc(short ? c.code + "  " + titleCase(c.name) : codeLabel(c.code))}</option>`).join("");
}
const toggleHTML = (on, attrs = "") => `<button type="button" class="toggle" role="switch" aria-checked="${on ? "true" : "false"}" ${attrs}></button>`;
