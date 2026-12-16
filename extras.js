/* Forgotten timer check, undo, project picker, overlaps, copy to days, bulk edit, leave days and keyboard shortcuts.
 * Depends on app.js and ui.js. Its actions are merged into ACT in io.js. */
"use strict";

const EXTRA_ACT = {};

/* ================= Undo ================= */
// Takes a copy of the listed data, runs the change, then offers Undo for 10 seconds.
function withUndo(msg, keys, fn) {
  const snap = keys.map((k) => [k, JSON.stringify(S[k])]);
  fn();
  save(...keys);
  refresh();
  toast(typeof msg === "function" ? msg() : msg, { label: "Undo", fn: () => { snap.forEach(([k, v]) => (S[k] = JSON.parse(v))); save(...keys); refresh(); toast("Put back"); } }, 10000);
}

/* ================= Forgotten timer ================= */
const TIMER_LONG_H = 4;
let timerAskOpen = false, lastTimerCheck = 0;
function timerDayEndMs() {
  const d = new Date(S.timer.start), m = toMin(S.settings.dayEnd);
  d.setHours(Math.floor(m / 60), m % 60, 0, 0);
  return d.getTime();
}
function checkForgottenTimer(force = false) {
  const t = S.timer;
  if (!t.running || timerAskOpen) return;
  if (!force && Date.now() - lastTimerCheck < 30000) return;
  lastTimerCheck = Date.now();
  if (t.snoozeUntil && Date.now() < t.snoozeUntil) return;
  const endMs = timerDayEndMs();
  const longRun = Date.now() - t.start > TIMER_LONG_H * 3600000;
  const pastEnd = endMs > t.start && Date.now() > endMs + 30 * 60000;
  const nextDay = dateStr(new Date()) !== dateStr(new Date(t.start));
  if (!(longRun || pastEnd || nextDay)) return;
  if ($("#modal-root").innerHTML) return; // try again once the open window is closed
  openTimerCheck();
}
function openTimerCheck() {
  const t = S.timer;
  const sd = new Date(t.start);
  const startHM = fromMin(sd.getHours() * 60 + sd.getMinutes());
  const endMs = timerDayEndMs();
  const canStopAtEnd = endMs > t.start + 60000 && Date.now() > endMs;
  const sameDay = dateStr(new Date()) === dateStr(sd);
  const p = proj(t.projectId);
  timerAskOpen = true;
  const oldTitle = document.title;
  document.title = "Timer still running - Barely Tracking Stuff";
  const done = () => { timerAskOpen = false; document.title = oldTitle; closeModal(); };
  openModal(`<div data-locked><div class="modal-head"><h2>Is Your Timer Still Going?</h2></div>
    <div class="modal-body stack" style="gap:12px">
      <p style="margin:0">You started it at <b class="num">${startHM}</b>${sameDay ? "" : ` on <b>${fmtDay(dateStr(sd))}</b>`} and it has been running for <b class="num">${fmtDur(timerElapsed()).slice(0, 5)}</b> hours.</p>
      <div class="small muted">${esc(t.action || "No details")}${p ? ` · ${esc(p.name)}` : ""}</div>
      ${canStopAtEnd ? `<button class="btn primary" data-x="end" style="align-self:flex-start">${ic("stop", "sm")}Stop at ${S.settings.dayEnd}, my finish time</button>` : ""}
      <div class="row wrap" style="gap:8px"><span class="small" style="font-weight:600;color:var(--text2)">Or stop it at</span>
        <input class="input" type="time" data-x="at" value="${canStopAtEnd ? S.settings.dayEnd : fromMin(Math.min(1439, sd.getHours() * 60 + sd.getMinutes() + 60))}" style="width:130px">
        <button class="btn" data-x="stop-at">Stop</button></div>
      <div class="small muted">The time is logged against ${sameDay ? "today" : fmtDay(dateStr(sd))}.</div>
    </div>
    <div class="modal-foot"><button class="btn ghost danger" data-x="discard">Throw It Away</button><span class="spacer"></span>
      <button class="btn" data-x="keep">Keep Going</button><button class="btn ${canStopAtEnd ? "" : "primary"}" data-x="now">Stop Now</button></div></div>`, {
    dismissable: false,
    onMount: (m) => {
      m.addEventListener("click", (ev) => {
        const x = ev.target.closest("[data-x]")?.dataset.x;
        if (!x || x === "at") return;
        if (x === "keep") { S.timer.snoozeUntil = Date.now() + 2 * 3600000; save("timer"); done(); toast("OK, I will check again in 2 hours"); return; }
        if (x === "discard") { done(); discardTimer(); return; }
        if (x === "now") { done(); stopTimer(); return; }
        let at = endMs;
        if (x === "stop-at") {
          const v = m.querySelector('[data-x="at"]').value;
          if (!v) return toast("Please pick a time");
          const d = new Date(t.start); const mm = toMin(v); d.setHours(Math.floor(mm / 60), mm % 60, 0, 0);
          at = d.getTime();
          if (at <= t.start + 60000) return toast(`Please pick a time after ${startHM}`);
          if (at > Date.now()) return toast("That time has not happened yet");
        }
        done(); stopTimer({ at });
      });
    },
  });
}

/* ================= Leave days ================= */
const LEAVE_TYPES = ["Leave", "Public holiday", "RDO / ADO", "Other"];
// Queensland public holidays on weekdays, from qld.gov.au. The Ekka holiday is for the Brisbane area only.
const QLD_HOLIDAYS = {
  "2026-01-01": "New Year's Day", "2026-01-26": "Australia Day", "2026-04-03": "Good Friday", "2026-04-06": "Easter Monday",
  "2026-05-04": "Labour Day", "2026-08-12": "Ekka (Brisbane only)", "2026-10-05": "King's Birthday", "2026-12-25": "Christmas Day", "2026-12-28": "Boxing Day (extra day)",
  "2027-01-01": "New Year's Day", "2027-01-26": "Australia Day", "2027-03-26": "Good Friday", "2027-03-29": "Easter Monday", "2027-04-26": "Anzac Day (moved)",
  "2027-05-03": "Labour Day", "2027-08-11": "Ekka (Brisbane only)", "2027-10-04": "King's Birthday", "2027-12-27": "Christmas Day (extra day)", "2027-12-28": "Boxing Day (extra day)",
};
const leaveMap = () => (S.settings.leave ||= {});
const leaveOn = (d) => leaveMap()[d] || "";
const goalDay = (d) => isWorkday(d) && !leaveOn(d);
const dayGoal = (d) => (leaveOn(d) ? 0 : Number(S.settings.goal) || 0);

function openLeaveDay(date) {
  const cur = leaveOn(date);
  openModal(`<div class="modal-head"><h2>${fmtDayLong(date)}</h2><span class="spacer"></span><button class="icon-btn" data-x="close">${ic("x")}</button></div>
    <div class="modal-body stack" style="gap:10px"><p style="margin:0">Days marked as leave do not count towards your goals and do not show gaps.</p>
      <div class="row wrap" style="gap:8px">${LEAVE_TYPES.map((t) => `<button class="btn ${cur === t || (t === "Public holiday" && cur && !LEAVE_TYPES.includes(cur)) ? "primary" : ""}" data-x="set" data-v="${t}">${t}</button>`).join("")}</div>
      ${cur ? `<div class="small muted">Currently: ${esc(cur)}</div>` : ""}</div>
    <div class="modal-foot">${cur ? `<button class="btn ghost danger" data-x="clear">Not on Leave</button>` : ""}<span class="spacer"></span><button class="btn" data-x="close">Cancel</button></div>`, {
    onMount: (m) => m.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-x]"); if (!b) return;
      if (b.dataset.x === "close") return closeModal();
      if (b.dataset.x === "set") leaveMap()[date] = b.dataset.v;
      if (b.dataset.x === "clear") delete leaveMap()[date];
      save("settings"); closeModal(); refresh();
    }),
  });
}
function leaveSettingsHTML() {
  const t = todayStr();
  const all = Object.entries(leaveMap()).sort(([a], [b]) => a.localeCompare(b));
  const upcoming = all.filter(([d]) => d >= t);
  const past = all.length - upcoming.length;
  const hasQld = Object.keys(QLD_HOLIDAYS).filter((d) => d >= t).every((d) => leaveMap()[d]);
  return `<section class="card card-pad stack" style="gap:12px">
    <div class="row"><h2>Leave and Public Holidays</h2><span class="tip" title="Days marked here do not count towards your daily or weekly goal, and do not show gaps to fill. You can also click a day on the calendar to mark it.">${ic("info", "sm")}</span></div>
    <div class="leave-add">
      <label class="field">From<input class="input" type="date" data-leave="from" value="${t}"></label>
      <label class="field">To<input class="input" type="date" data-leave="to" value="${t}"></label>
      <label class="field">Type<select class="input" data-leave="type">${LEAVE_TYPES.map((x) => `<option>${x}</option>`).join("")}</select></label>
      <button class="btn" data-act="leave-add">${ic("plus", "sm")}Add</button>
    </div>
    ${hasQld ? "" : `<button class="btn sm" style="align-self:flex-start" data-act="leave-qld" title="Adds the Queensland public holidays that fall on weekdays, including the Brisbane Ekka holiday">${ic("cal", "sm")}Add Queensland Public Holidays</button>`}
    ${upcoming.length ? `<div class="leave-list">${upcoming.slice(0, 40).map(([d, v]) => `<div class="leave-item"><span class="num">${fmtDay(d)}${d.slice(0, 4) !== t.slice(0, 4) ? ` ${d.slice(0, 4)}` : ""}</span><span class="ellipsis">${esc(v)}</span>
        <button class="icon-btn" data-act="leave-del" data-date="${d}" title="Remove">${ic("x", "sm")}</button></div>`).join("")}</div>`
      : `<div class="small muted">No leave coming up.</div>`}
    ${past ? `<div class="small muted">${past} past ${past === 1 ? "day is" : "days are"} kept so your old weeks still add up.</div>` : ""}
  </section>`;
}
Object.assign(EXTRA_ACT, {
  "leave-day": (el) => openLeaveDay(el.dataset.date),
  "leave-del": (el) => withUndo("Leave day removed", ["settings"], () => { delete leaveMap()[el.dataset.date]; }),
  "leave-add": () => {
    const v = (k) => $(`[data-leave="${k}"]`).value;
    let from = v("from"), to = v("to") || from;
    const type = v("type");
    if (!from) return toast("Please pick a date");
    if (to < from) [from, to] = [to, from];
    let n = 0;
    for (let d = from; d <= to && n < 400; d = addDays(d, 1)) if (isWorkday(d) || from === to) { leaveMap()[d] = type; n++; }
    save("settings"); refresh(); toast(n ? `${n} ${n === 1 ? "day" : "days"} marked as ${type.toLowerCase()}` : "Those dates are all weekends");
  },
  "leave-qld": () => withUndo("Queensland public holidays added", ["settings"], () => {
    for (const [d, name] of Object.entries(QLD_HOLIDAYS)) if (!leaveMap()[d]) leaveMap()[d] = name;
  }),
});

/* ================= Overlaps ================= */
// Returns a Map of entry id -> the first entry it overlaps on the same day
function overlapMap(list) {
  const out = new Map(), byDate = {};
  list.forEach((e) => (byDate[e.date] ||= []).push(e));
  for (const d in byDate) {
    const arr = byDate[d].sort((a, b) => toMin(a.start) - toMin(b.start));
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      const a = arr[i], b = arr[j];
      if (toMin(b.start) >= toMin(a.end)) continue;
      if (toMin(a.start) < toMin(b.end)) { if (!out.has(a.id)) out.set(a.id, b); if (!out.has(b.id)) out.set(b.id, a); }
    }
  }
  return out;
}
function overlapWarnings(list) {
  const dates = new Set(list.map((e) => e.date));
  const om = overlapMap(S.entries.filter((e) => dates.has(e.date)));
  const seen = new Set(), out = [];
  for (const e of list) {
    const o = om.get(e.id);
    if (!o || seen.has(e.id)) continue;
    seen.add(e.id); seen.add(o.id);
    out.push({ msg: `${fmtDay(e.date)} ${e.start}-${e.end} overlaps ${o.start}-${o.end}${entryProjName(o) ? ` ${entryProjName(o)}` : ""}`, id: e.id });
  }
  return out;
}

/* ================= Copy to other days ================= */
const lastLoggedDayBefore = (d) => S.entries.reduce((best, e) => (e.date < d && e.date > best ? e.date : best), "");
function copyTargets(fromDate) {
  const st = S.settings, t = todayStr();
  const ws = weekStart(t < fromDate ? fromDate : t);
  const n = st.showOffHours ? 7 : 5;
  const out = [];
  for (let w = 0; w < 2; w++) for (let i = 0; i < n; i++) out.push(addDays(ws, w * 7 + i));
  return out;
}
function openCopyEntries(entries, { title = "Copy to Other Days", target } = {}) {
  if (!entries.length) return;
  const src = entries[0].date;
  const sel = new Set(entries.map((e) => e.id));
  const days = new Set();
  const t = todayStr();
  if (target) days.add(target);
  else { let d = addDays(src, 1); while (!goalDay(d) && d < addDays(src, 14)) d = addDays(d, 1); days.add(src < t && !entriesOn(t).length ? t : d); }
  let extra = [];
  const render = () => {
    const opts = [...new Set([...copyTargets(src), ...extra])].sort();
    const n = sel.size, m = days.size;
    return `<div class="modal-head"><h2>${esc(title)}</h2><span class="spacer"></span><button class="icon-btn" data-x="close">${ic("x")}</button></div>
    <div class="modal-body stack" style="gap:14px">
      ${entries.length > 1 ? `<div class="stack" style="gap:2px"><div class="row"><b class="small">Time to copy</b><span class="spacer"></span><button class="btn sm ghost" data-x="all">${n === entries.length ? "Untick all" : "Tick all"}</button></div>
        <div class="copy-list">${entries.map((e) => `<label class="copy-row"><input type="checkbox" data-x="e" data-id="${e.id}" ${sel.has(e.id) ? "checked" : ""}>
          <span class="pbar" style="--pc:${entryCol(e)}"></span><span class="num">${e.start}-${e.end}</span><span class="ellipsis" style="flex:1">${esc(e.action || entryProjName(e) || "No details")}</span><span class="small muted ellipsis">${esc(entryProjName(e))}</span></label>`).join("")}</div></div>`
        : `<div class="copy-row" style="cursor:default"><span class="pbar" style="--pc:${entryCol(entries[0])}"></span><span class="num">${entries[0].start}-${entries[0].end}</span><span class="ellipsis" style="flex:1">${esc(entries[0].action || entryProjName(entries[0]) || "No details")}</span></div>`}
      <div class="stack" style="gap:8px"><b class="small">Copy to</b>
        <div class="day-chips" style="grid-template-columns:repeat(${S.settings.showOffHours ? 7 : 5},minmax(0,1fr))">${opts.map((d) => {
          const lv = leaveOn(d), has = entriesOn(d).length;
          return `<button class="day-chip ${days.has(d) ? "on" : ""} ${d === t ? "today" : ""}" data-x="d" data-d="${d}" title="${esc(lv ? `${lv}` : has ? `${h2(totals(entriesOn(d)).total)} h already logged` : "Nothing logged yet")}">
            <span>${DAYS[parseDate(d).getDay()].slice(0, 3)}</span><b class="num">${parseDate(d).getDate()}</b>${lv ? '<i class="lv">Leave</i>' : has ? '<i class="has"></i>' : ""}</button>`;
        }).join("")}</div>
        <label class="row small" style="gap:8px">Another date <input class="input" type="date" data-x="other" style="width:160px"></label></div>
    </div>
    <div class="modal-foot"><span class="small muted">${n} ${n === 1 ? "entry" : "entries"} to ${m} ${m === 1 ? "day" : "days"}</span><span class="spacer"></span>
      <button class="btn" data-x="close">Cancel</button><button class="btn primary" data-x="go" ${n && m ? "" : "disabled"}>${ic("copy", "sm")}Copy</button></div>`;
  };
  const m = openModal(render(), {});
  const rerender = () => { m.innerHTML = render(); };
  m.addEventListener("change", (ev) => {
    const x = ev.target.dataset.x;
    if (x === "e") { ev.target.checked ? sel.add(ev.target.dataset.id) : sel.delete(ev.target.dataset.id); rerender(); }
    if (x === "other" && ev.target.value) { extra.push(ev.target.value); days.add(ev.target.value); rerender(); }
  });
  m.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-x]"); if (!b) return;
    const x = b.dataset.x;
    if (x === "close") closeModal();
    else if (x === "all") { if (sel.size === entries.length) sel.clear(); else entries.forEach((e) => sel.add(e.id)); rerender(); }
    else if (x === "d") { days.has(b.dataset.d) ? days.delete(b.dataset.d) : days.add(b.dataset.d); rerender(); }
    else if (x === "go") {
      const list = entries.filter((e) => sel.has(e.id));
      let made = 0;
      closeModal();
      withUndo(() => {
        const clash = overlapWarnings(S.entries.filter((e) => days.has(e.date))).length;
        return `Copied ${made} ${made === 1 ? "entry" : "entries"}${clash ? `, ${clash} now overlap other time` : ""}`;
      }, ["entries"], () => {
        for (const d of [...days].sort()) for (const e of list) {
          const { id, exportedAt, editedAfterExport, createdAt, olKey, ...rest } = e;
          S.entries.push(makeEntry({ ...rest, date: d, source: "copy" })); made++;
        }
      });
    }
  });
}
Object.assign(EXTRA_ACT, {
  "copy-day": (el) => openCopyEntries(entriesOn(el.dataset.date), { title: `Copy ${fmtDay(el.dataset.date)}` }),
  "copy-last": () => { const d = lastLoggedDayBefore(todayStr()); if (d) openCopyEntries(entriesOn(d), { title: `Copy ${fmtDay(d)} to Today`, target: todayStr() }); },
});

/* ================= Bulk edit (Time Log) ================= */
const SEL = new Set();
let lastSelId = null, selShift = false;
function bulkBarHTML(visible) {
  for (const id of [...SEL]) if (!visible.some((e) => e.id === id)) SEL.delete(id);
  if (!SEL.size) return "";
  const n = SEL.size;
  return `<div class="bulkbar" role="toolbar" aria-label="Change selected entries">
    <b>${n} selected</b>
    <select class="input bulk-proj" data-bulk="projectId" aria-label="Set project">${projectOptions("", { blank: "Set project" })}</select>
    <select class="input" data-bulk="response" aria-label="Set code" style="max-width:190px">${codeOptions("", { blank: "Set code", short: true })}</select>
    <div class="seg"><button data-act="bulk-bill" data-v="1">Billable</button><button data-act="bulk-bill" data-v="0">Non-billed</button></div>
    <button class="btn sm" data-act="bulk-copy">${ic("copy", "sm")}Copy To</button>
    <button class="btn sm danger" data-act="bulk-del">${ic("trash", "sm")}Delete</button>
    <span class="spacer"></span><button class="btn sm ghost" data-act="bulk-clear">Clear</button></div>`;
}
function bulkApply(msg, fn) {
  const list = S.entries.filter((e) => SEL.has(e.id));
  withUndo(msg.replace("{n}", list.length), ["entries"], () => list.forEach((e) => {
    const before = JSON.stringify([e.projectId, e.response, e.billable]);
    fn(e);
    if (e.exportedAt && before !== JSON.stringify([e.projectId, e.response, e.billable])) e.editedAfterExport = true;
  }));
}
Object.assign(EXTRA_ACT, {
  "bulk-bill": (el) => bulkApply(`{n} set to ${el.dataset.v === "1" ? "billable" : "non-billed"}`, (e) => (e.billable = el.dataset.v === "1")),
  "bulk-del": () => { const n = SEL.size; withUndo(`Deleted ${n} ${n === 1 ? "entry" : "entries"}`, ["entries"], () => { S.entries = S.entries.filter((e) => !SEL.has(e.id)); SEL.clear(); }); },
  "bulk-clear": () => { SEL.clear(); renderView(); },
  "bulk-copy": () => openCopyEntries(S.entries.filter((e) => SEL.has(e.id)).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)), { title: "Copy Selected to Other Days" }),
});
document.addEventListener("click", (ev) => { if (ev.target.matches?.("[data-sel]")) selShift = ev.shiftKey; }, true);
document.addEventListener("change", (ev) => {
  const el = ev.target;
  if (el.dataset.sel !== undefined) {
    const ids = el.dataset.sel ? el.dataset.sel.split(",") : filteredEntries().map((e) => e.id);
    if (selShift && lastSelId && ids.length === 1) {
      // shift-click selects everything between the last tick and this one
      const order = $$("[data-sel]").map((c) => c.dataset.sel).filter((s) => s && !s.includes(","));
      const a = order.indexOf(lastSelId), b = order.indexOf(ids[0]);
      if (a >= 0 && b >= 0) order.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((id) => (el.checked ? SEL.add(id) : SEL.delete(id)));
    }
    ids.forEach((id) => (el.checked ? SEL.add(id) : SEL.delete(id)));
    if (ids.length === 1) lastSelId = ids[0];
    renderView();
    return;
  }
  if (el.dataset.bulk && el.value) {
    const k = el.dataset.bulk;
    if (k === "projectId") { const p = proj(el.value); bulkApply(`{n} moved to ${p.name}`, (e) => Object.assign(e, { projectId: p.id, wo: p.wo, projectName: p.name })); }
    else bulkApply(`{n} set to ${el.value}`, (e) => (e.response = el.value));
  }
});

/* ================= Project picker ================= */
// Turns project dropdowns into a searchable list with pinned projects at the top. The real <select> stays (hidden) so forms work the same.
const PP_SEL = "select[name=projectId], select.t-proj, select.bulk-proj, select[data-task-field=projectId]";
let PP = null;
function enhanceProjectSelects(root = document) {
  root.querySelectorAll(PP_SEL).forEach((sel) => {
    if (sel.dataset.ppd) return;
    sel.dataset.ppd = "1";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `${sel.className} pp-btn`;
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-label", sel.getAttribute("aria-label") || "Project");
    sel.classList.add("pp-native");
    sel.tabIndex = -1;
    sel.setAttribute("aria-hidden", "true");
    sel.before(btn);
    const label = () => {
      const p = proj(sel.value);
      btn.style.setProperty("--pc", pcol(p));
      btn.title = p ? projLabel(p) : "";
      btn.innerHTML = (p ? `${projDot(p)}<span class="pp-name">${esc(p.name)}</span><span class="pp-wo num">${esc(p.wo)}</span>`
        : `<span class="pp-ph">${esc(sel.options[0]?.text || "Pick a project")}</span>`) + ic("chevD", "sm pp-chev");
    };
    label();
    sel.addEventListener("change", label);
    btn.addEventListener("click", () => (PP && PP.btn === btn ? closePicker() : openPicker(sel, btn)));
    btn.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowDown" || ev.key === "Enter" || (ev.key.length === 1 && ev.key !== " " && !ev.ctrlKey && !ev.metaKey && !ev.altKey)) {
        ev.preventDefault(); ev.stopPropagation(); openPicker(sel, btn, ev.key.length === 1 ? ev.key : "");
      }
    });
  });
}
new MutationObserver(() => { if (document.querySelector(`${PP_SEL.split(", ").map((s) => `${s}:not([data-ppd])`).join(", ")}`)) enhanceProjectSelects(); })
  .observe(document.documentElement, { childList: true, subtree: true });

function closePicker(focus = true) {
  if (!PP) return;
  const { el, btn, off } = PP;
  PP = null;
  el.remove(); off();
  if (focus && btn.isConnected) btn.focus();
}
function openPicker(sel, btn, initial = "") {
  closePicker(false);
  const lastUsed = {};
  S.entries.forEach((e) => { const k = e.date + e.end; if (e.projectId && (!lastUsed[e.projectId] || k > lastUsed[e.projectId])) lastUsed[e.projectId] = k; });
  const pool = [...sel.options].filter((o) => o.value).map((o) => proj(o.value)).filter(Boolean);
  const el = document.createElement("div");
  el.className = "pp-pop";
  el.innerHTML = `<div class="pp-search">${ic("search", "sm")}<input placeholder="Search name or work order" aria-label="Search projects" autocomplete="off"></div><div class="pp-list" role="listbox"></div>
    <div class="pp-foot small muted">${ic("star", "sm")} pins a project to the top</div>`;
  document.body.appendChild(el);
  const input = el.querySelector("input"), listEl = el.querySelector(".pp-list");
  input.value = initial;
  let idx = 0, items = [];
  const place = () => {
    const r = btn.getBoundingClientRect();
    const w = Math.min(innerWidth - 16, Math.max(r.width, 320));
    el.style.width = w + "px";
    el.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px";
    const below = innerHeight - r.bottom - 12, above = r.top - 12;
    const h = Math.min(380, Math.max(below, above));
    el.style.maxHeight = h + "px";
    if (below >= 260 || below >= above) { el.style.top = r.bottom + 4 + "px"; el.style.bottom = ""; }
    else { el.style.top = ""; el.style.bottom = innerHeight - r.top + 4 + "px"; }
  };
  const render = () => {
    const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const match = (p) => words.every((w) => `${p.name} ${p.wo} ${p.site || ""}`.toLowerCase().includes(w));
    const rank = (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (lastUsed[b.id] || "").localeCompare(lastUsed[a.id] || "") || a.name.localeCompare(b.name);
    items = pool.filter(match).sort(rank);
    const showNone = !words.length && sel.value && sel.options[0]?.value === "";
    if (showNone) items.unshift(null);
    items.push("ADD");
    idx = Math.min(idx, Math.max(0, items.length - 1));
    let lastGroup = "";
    listEl.innerHTML = items.length ? items.map((p, i) => {
      let head = "";
      if (!words.length && p) {
        const g = p.pinned ? "Pinned" : "All projects";
        if (g !== lastGroup) { head = `<div class="pp-group">${g}</div>`; lastGroup = g; }
      }
      if (p === "ADD") return `<div class="pp-item pp-add ${i === idx ? "act" : ""}" role="option" data-i="${i}">${ic("plus", "sm")}<span class="pp-name">${words.length ? `Add "${esc(input.value.trim())}" as a project` : "Add a project"}</span><span class="small muted">once off or saved</span></div>`;
      if (!p) return `<div class="pp-item ${i === idx ? "act" : ""}" role="option" data-i="${i}"><span class="pp-ph">No project</span></div>`;
      return `${head}<div class="pp-item ${i === idx ? "act" : ""} ${p.id === sel.value ? "cur" : ""}" role="option" aria-selected="${p.id === sel.value}" data-i="${i}">
        ${projDot(p)}<span class="pp-name">${esc(p.name)}</span><span class="pp-wo num">${esc(p.wo)}</span>${p.archived ? '<span class="pill">Archived</span>' : ""}
        <button type="button" class="pp-pin ${p.pinned ? "on" : ""}" data-pin="${p.id}" title="${p.pinned ? "Unpin" : "Pin to the top"}" tabindex="-1">${ic("star", "sm")}</button></div>`;
    }).join("") : "";
    if (words.length && items.length === 1) listEl.insertAdjacentHTML("afterbegin", `<div class="pp-empty">No projects match "${esc(input.value)}"</div>`);
    listEl.querySelector(".act")?.scrollIntoView({ block: "nearest" });
  };
  const showAddForm = () => {
    const q = input.value.trim();
    const isWo = /^[\d\s-]{3,}$/.test(q);
    el.innerHTML = `<form class="pp-addform" autocomplete="off">
      <div class="pp-form-head">${ic("plus", "sm")}Quick Project</div>
      <label class="field">Work order<input class="input num" name="wo" required value="${isWo ? esc(cleanWO(q)) : ""}" placeholder="e.g. 5990001"></label>
      <label class="field">Name<input class="input" name="name" value="${isWo ? "" : esc(q)}" placeholder="Optional, e.g. ICU monitor replacement"></label>
      <label class="pp-keep"><input type="checkbox" name="keep"><span>Save it to my projects for next time</span></label>
      <div class="small muted">Leave it unticked to use it just this once. You can still save it later from Projects.</div>
      <div class="row"><button type="button" class="btn sm ghost" data-back>Back</button><span class="spacer"></span><button class="btn sm primary">Use It</button></div></form>`;
    const f = el.querySelector("form");
    (isWo ? f.name : f.wo).focus();
    f.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Escape") { ev.preventDefault(); closePicker(); } });
    f.querySelector("[data-back]").onclick = () => { closePicker(false); openPicker(sel, btn, q); };
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const wo = cleanWO(f.wo.value), keep = f.keep.checked;
      if (!wo) return f.wo.focus();
      const p = quickProject(wo, f.name.value.trim(), keep);
      if (![...sel.options].some((o) => o.value === p.id)) sel.add(new Option(projLabel(p), p.id));
      sel.value = p.id;
      closePicker();
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    place();
  };
  const choose = (i) => {
    if (items[i] === "ADD") return showAddForm();
    const p = items[i];
    sel.value = p ? p.id : "";
    closePicker();
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  };
  input.addEventListener("input", () => { idx = 0; render(); });
  input.addEventListener("keydown", (ev) => {
    ev.stopPropagation();
    if (ev.key === "ArrowDown") { ev.preventDefault(); idx = Math.min(items.length - 1, idx + 1); render(); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); idx = Math.max(0, idx - 1); render(); }
    else if (ev.key === "Enter") { ev.preventDefault(); if (items.length) choose(idx); }
    else if (ev.key === "Escape") { ev.preventDefault(); closePicker(); }
    else if (ev.key === "Tab") closePicker(false);
  });
  el.addEventListener("mousedown", (ev) => { if (!ev.target.closest("input,label,form")) ev.preventDefault(); });
  el.addEventListener("click", (ev) => {
    const pin = ev.target.closest("[data-pin]");
    if (pin) { const p = proj(pin.dataset.pin); p.pinned = !p.pinned; save("projects"); render(); input.focus(); return; }
    const it = ev.target.closest(".pp-item");
    if (it) choose(Number(it.dataset.i));
  });
  const outside = (ev) => { if (!el.contains(ev.target) && ev.target !== btn && !btn.contains(ev.target)) closePicker(false); };
  const onScroll = (ev) => { if (!el.contains(ev.target)) closePicker(false); };
  document.addEventListener("mousedown", outside, true);
  window.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", place);
  PP = { el, btn, off: () => { document.removeEventListener("mousedown", outside, true); window.removeEventListener("scroll", onScroll, true); window.removeEventListener("resize", place); } };
  render();
  if (!initial) { const c = items.findIndex((p) => p && p.id === sel.value); if (c >= 0) { idx = c; render(); } }
  place();
  input.focus();
}
EXTRA_ACT["proj-pin"] = (el) => { const p = proj(el.dataset.id); p.pinned = !p.pinned; save("projects"); renderView(); toast(p.pinned ? `${p.name} pinned to the top` : `${p.name} unpinned`); };

/* ================= Keyboard shortcuts ================= */
const SHORTCUTS = [
  ["N", "Add time"], ["S", "Start or stop the timer"], ["E", "Export"], ["/", "Search the Time Log"],
  ["1", "Today"], ["2", "Time Log"], ["3", "Calendar"], ["?", "Show this list"],
  ["Ctrl + Enter", "Save the open window"], ["Esc", "Close the open window"],
];
function openShortcuts() {
  openModal(`<div class="modal-head"><h2>Keyboard Shortcuts</h2><span class="spacer"></span><button class="icon-btn" data-x="close">${ic("x")}</button></div>
    <div class="modal-body"><div class="kbd-list">${SHORTCUTS.map(([k, d]) => `<div><span>${k.split(" + ").map((x) => `<kbd>${x}</kbd>`).join(" + ")}</span><span>${d}</span></div>`).join("")}</div>
    <div class="small muted" style="margin-top:12px">Shortcuts do not work while you are typing in a box.</div></div>`,
    { onMount: (m) => m.querySelector('[data-x="close"]').addEventListener("click", closeModal) });
}
EXTRA_ACT["shortcuts"] = openShortcuts;
document.addEventListener("keydown", (ev) => {
  const modal = $("#modal-root").innerHTML;
  if (modal && (ev.ctrlKey || ev.metaKey) && ev.key === "Enter") {
    const f = $("#modal-root form"); if (f) { ev.preventDefault(); f.requestSubmit(); }
    return;
  }
  if (modal || PP || ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat) return;
  const a = document.activeElement;
  if (a && (a.matches("input,select,textarea,[contenteditable]") || (ev.key === " " && a.matches("button,a")))) return;
  if ($(".tour-pop")) return;
  const k = ev.key.toLowerCase();
  const go = (h) => { location.hash = h; };
  const map = {
    n: () => newEntry(),
    s: () => (S.timer.running ? stopTimer() : startTimer()),
    e: () => openExport(),
    "/": () => { go("#/time"); setTimeout(() => $('[data-tt="q"]')?.focus(), 60); },
    1: () => go("#/dashboard"), 2: () => go("#/time"), 3: () => go("#/calendar"),
    "?": openShortcuts,
  };
  if (map[k]) { ev.preventDefault(); map[k](); }
});

/* ================= Ripple (Material touch feedback) ================= */
const RIPPLE_SEL = ".btn, .icon-btn, nav.tabs a, .qchip, .fchip, .seg button, .menu-item, .day-chip, .fab, .pp-item, .pbar-row";
document.addEventListener("pointerdown", (ev) => {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || ev.button !== 0) return;
  const el = ev.target.closest?.(RIPPLE_SEL);
  if (!el || el.disabled) return;
  const r = el.getBoundingClientRect();
  const size = Math.max(r.width, r.height) * 2.2;
  el.classList.add("has-rpl");
  const s = document.createElement("span");
  s.className = "rpl";
  s.style.cssText = `width:${size}px;height:${size}px;left:${ev.clientX - r.left - size / 2}px;top:${ev.clientY - r.top - size / 2}px`;
  el.appendChild(s);
  setTimeout(() => s.remove(), 600);
}, { passive: true });

/* ================= Updates ================= */
// Shown when a new version has downloaded in the background (hosted version only)
function showUpdateReady() {
  if ($("#update-bar")) return;
  const b = document.createElement("div");
  b.id = "update-bar";
  b.innerHTML = `${ic("sync", "sm")}<span>A new version of the app is ready.</span><button class="btn sm primary" data-act="app-reload">Reload</button>`;
  document.body.appendChild(b);
}
// What changed, shown once after an update
const WHATS_NEW = {
  "1.17.1": ["Spaces in work order numbers are removed automatically, so 599 0001 is saved as 5990001"],
  "1.17.0": ["Add a project on the spot while logging time: open the project list and pick Add a project", "Use it just once, or tick Save to keep it for next time", "One-off projects show under Used Once on the Projects page so you can save them later"],
  "1.16.0": ["A new app icon", "The tour now covers projects, response codes and settings", "You can have the floating timer pop out when you start a timer (Settings)", "The app tells you when an update is ready"],
};
function showWhatsNew() {
  const st = S.settings, prev = st.lastVersion;
  if (prev === APP_VERSION) return;
  st.lastVersion = APP_VERSION;
  save("settings");
  if (!prev || !st.onboarded) return; // brand new users get the tour instead
  const notes = WHATS_NEW[APP_VERSION];
  if (!notes) return;
  setTimeout(() => {
    if ($("#modal-root").innerHTML) return toast(`Updated to version ${APP_VERSION}`);
    openModal(`<div class="modal-head"><h2>What's New in ${APP_VERSION}</h2><span class="spacer"></span><button class="icon-btn" data-x="close">${ic("x")}</button></div>
      <div class="modal-body"><ul class="whatsnew">${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul></div>
      <div class="modal-foot"><span class="spacer"></span><button class="btn primary" data-x="close">Got It</button></div>`,
      { onMount: (m) => m.querySelectorAll('[data-x="close"]').forEach((b) => b.addEventListener("click", closeModal)) });
  }, 900);
}

/* ================= Pop out the timer when it starts ================= */
// The floating timer is the part that can stay on top of other windows. Browsers only allow it to open
// straight after a click or key press, so this only runs when a timer is started by the person.
function maybePopOutTimer() {
  if (!S.settings.popOnStart || typeof miniWin === "undefined" || miniWin || !("documentPictureInPicture" in window)) return;
  if (navigator.userActivation && !navigator.userActivation.isActive) return;
  openMini();
}

/* ================= Quick (one-off) projects ================= */
// A one-off project is stored like an archived project, so it stays out of the lists but the
// entries that use it still export with the right work order. Saving it later makes it a normal project.
function quickProject(wo, name, keep) {
  wo = cleanWO(wo);
  let p = S.projects.find((x) => cleanWO(x.wo) === wo);
  if (p) {
    if (keep && (p.oneOff || p.archived)) { keepProject(p, true); return p; }
    if (!p.oneOff && !p.archived) toast(`${p.name} is already in your projects`);
    return p;
  }
  p = { id: uid(), wo, name: name || `WO ${wo}`, site: "", defaultResponse: "", defaultBillable: S.settings.defaultBillable,
    archived: !keep, oneOff: !keep, color: keep ? nextProjectColour() : 0, createdAt: Date.now() };
  S.projects.push(p);
  save("projects");
  if (keep) toast(`${p.name} saved to your projects`);
  else toast(`Using ${p.name} just this once`, { label: "Save It", fn: () => keepProject(p) }, 8000);
  return p;
}
function keepProject(p, quiet = false) {
  Object.assign(p, { oneOff: false, archived: false });
  if (!p.color) p.color = nextProjectColour();
  save("projects");
  refresh();
  if (!quiet) toast(`${p.name} saved to your projects`);
}
function oneOffCardHTML() {
  const once = S.projects.filter((p) => p.oneOff);
  if (!once.length) return "";
  const used = (p) => S.entries.filter((e) => e.projectId === p.id).length;
  return `<section class="card once-card">
    <div class="card-head"><h2>Used Once</h2><span class="small muted">Projects you added while logging time. Save any you will use again.</span></div>
    <div>${once.map((p) => `<div class="once-row"><span class="num">${esc(p.wo)}</span><span class="ellipsis" style="flex:1">${esc(p.name)}</span>
      <span class="small muted">${used(p)} ${used(p) === 1 ? "entry" : "entries"}</span>
      <button class="btn sm" data-act="proj-keep" data-id="${p.id}">${ic("plus", "sm")}Save to My Projects</button>
      ${used(p) ? "" : `<button class="icon-btn" data-act="proj-once-del" data-id="${p.id}" title="Remove">${ic("x", "sm")}</button>`}</div>`).join("")}</div>
  </section>`;
}
Object.assign(EXTRA_ACT, {
  "proj-keep": (el) => keepProject(proj(el.dataset.id)),
  "proj-once-del": (el) => withUndo("Removed", ["projects"], () => { S.projects = S.projects.filter((p) => p.id !== el.dataset.id); }),
});
