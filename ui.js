/* Timer, views and interactions. Depends on app.js. */
"use strict";

/* ================= Timer ================= */
const timerElapsed = () => (S.timer.running ? Date.now() - S.timer.start : 0);

function applyProjectDefaults(target, projectId) {
  const p = proj(projectId);
  if (!p) return;
  if (p.defaultResponse) target.response = p.defaultResponse;
  target.billable = p.defaultBillable ?? S.settings.defaultBillable;
}

function startTimer(opts = {}) {
  // Switching timers logs the current one but leaves its task open (back to To do).
  if (S.timer.running) stopTimer({ complete: false, quiet: true });
  if (!("taskId" in opts)) opts.taskId = null;
  Object.assign(S.timer, opts, { running: true, start: Date.now(), snoozeUntil: 0 });
  const task = opts.taskId && S.tasks.find((x) => x.id === opts.taskId);
  if (task) { task.stage = "doing"; save("tasks"); }
  save("timer");
  refresh();
  maybePopOutTimer();
}
// Live "x / 500" counter next to the Action box
function updateCharCount(root) {
  root.querySelectorAll("[data-count-for]").forEach((c) => {
    const box = root.querySelector(`[name="${c.dataset.countFor}"]`);
    if (!box) return;
    const n = box.value.length;
    c.textContent = `${n} / ${ACTION_MAX}`;
    c.classList.toggle("warn", n >= ACTION_MAX - 50);
  });
}
function makeEntry(fields) {
  const p = proj(fields.projectId);
  return {
    id: uid(), date: todayStr(), start: "08:00", end: "09:00", projectId: "", action: "", response: "",
    billable: S.settings.defaultBillable, rate: Number(S.settings.defaultRate) || 1, exportedAt: null,
    source: "manual", createdAt: Date.now(), ...fields, action: clipAction(fields.action),
    wo: p?.wo ?? fields.wo ?? "", projectName: p?.name ?? fields.projectName ?? "",
  };
}
function stopTimer({ complete = true, quiet = false, at = null } = {}) {
  const t = S.timer;
  if (!t.running) return;
  const sd = new Date(t.start), ed = new Date(at ?? Date.now());
  const date = dateStr(sd);
  const s = sd.getHours() * 60 + sd.getMinutes();
  const e = dateStr(ed) !== date ? 1439 : ed.getHours() * 60 + ed.getMinutes();
  t.running = false; t.start = null;
  let entry = null;
  if (e - s >= 1) {
    entry = makeEntry({ date, start: fromMin(s), end: fromMin(e), projectId: t.projectId, action: t.action, response: t.response, billable: t.billable, source: "timer" });
    S.entries.push(entry);
  }
  if (t.taskId) {
    const task = S.tasks.find((x) => x.id === t.taskId);
    if (task) {
      normTask(task);
      if (entry) task.entryIds.push(entry.id);
      if (complete && (entry || task.entryIds.length)) Object.assign(task, { done: true, doneAt: Date.now(), stage: "todo" });
      else if (!complete) task.stage = "todo";
    }
    t.taskId = null;
    save("tasks");
  }
  t.action = "";
  save("timer", "entries");
  if (quiet) return;
  refresh();
  if (entry) toast(`Logged ${h2(hours(entry))} h${entry.projectId ? "" : ", please add a project before you export"}`, { label: "Edit", fn: () => editEntry(entry.id) });
  else toast("Less than a minute, so nothing was logged");
}
function discardTimer() {
  Object.assign(S.timer, { running: false, start: null, taskId: null });
  save("timer");
  refresh();
  toast("Timer thrown away");
}

function timerControlsHTML(mini = false) {
  const t = S.timer;
  const proj = `<select class="input t-proj" data-bind="timer.projectId" aria-label="Project" style="--pc:${pcol(S.projects.find((x) => x.id === t.projectId))}">${projectOptions(t.projectId, { blank: "Project" })}</select>`;
  const code = `<select class="input t-code" data-bind="timer.response" aria-label="Response code">${codeOptions(t.response, { blank: "Code", short: !mini })}</select>`;
  const action = `<input class="input t-action" data-bind="timer.action" value="${esc(t.action)}" placeholder="What are you working on?" aria-label="Action" maxlength="${ACTION_MAX}">`;
  const bill = mini ? "" : `<button type="button" class="chip-toggle" role="switch" aria-checked="${t.billable ? "true" : "false"}" data-act="timer-billable" title="Billable">$ Billable</button>`;
  const float = mini
    ? `<button class="icon-btn" data-act="mini-close" title="Close">${ic("x")}</button>`
    : `<button class="icon-btn" data-act="mini-open" title="Pop out a small timer that stays on top">${ic("float")}</button>`;
  if (t.running) {
    return `<span class="live-dot" title="Timer running"></span>${action}${proj}${mini ? "" : code}${bill}
      <span class="timer-readout js-timer">${fmtDur(timerElapsed())}</span>
      <button class="btn accent" data-act="timer-stop">${ic("stop", "sm")}Stop</button>
      ${mini ? "" : `<button class="icon-btn" data-act="timer-discard" title="Throw away this timer">${ic("trash")}</button>`}${float}`;
  }
  return `${action}${proj}${mini ? "" : code}${bill}<span class="timer-readout js-timer muted">00:00:00</span>
    <button class="btn primary" data-act="timer-start">${ic("play", "sm")}Start</button>${float}`;
}
function renderTimerBar() {
  $("#timerbar").innerHTML = `<div class="inner ${S.timer.running ? "running" : ""}">${timerControlsHTML(false)}</div>`;
}

/* ================= Today pill / theme ================= */
function renderTodayPill() {
  const t = totals(entriesOn(todayStr()));
  const run = S.timer.running ? timerElapsed() / 3600000 : 0;
  const g = dayGoal(todayStr());
  $("#today-pill").innerHTML = `${ic("clock", "sm")}<span class="num">${h2(t.total + run)}${leaveOn(todayStr()) ? " h</span><span>· Leave" : ` / ${h2(g)} h`}</span>`;
}
function applyTheme() {
  const th = themeById(S.settings.theme);
  document.documentElement.dataset.theme = th.id;
  document.documentElement.classList.toggle("dark", th.dark);
  $('meta[name="theme-color"]').content = th.chips[0];
  $("#theme-flip").innerHTML = ic(th.dark ? "sun" : "moon");
  if (miniWin) { miniWin.document.documentElement.dataset.theme = th.id; miniWin.document.documentElement.classList.toggle("dark", th.dark); }
}

/* ================= Router ================= */
const ROUTES = {
  dashboard: { label: "Today", icon: "home", view: viewDashboard, mount: mountDashboard },
  time: { label: "Time Log", icon: "list", view: viewTime },
  calendar: { label: "Calendar", icon: "cal", view: viewCalendar, mount: mountCalendar },
  projects: { label: "Projects", icon: "folder", view: viewProjects },
  codes: { label: "Codes", icon: "tag", view: viewCodes },
  settings: { label: "Settings", icon: "gear", view: viewSettings },
};
const route = () => { const r = location.hash.replace(/^#\/?/, ""); return ROUTES[r] ? r : "dashboard"; };
function renderTabs() {
  const r = route();
  const main = ["dashboard", "time", "calendar"];
  // Everyday pages are tabs. Projects, Codes and Settings live in the menu, and show as a tab while open.
  const shown = main.includes(r) ? main : [...main, r];
  $("#tabs").innerHTML = shown.map((k) => `<a href="#/${k}" class="${k === r ? "on" : ""}">${ic(ROUTES[k].icon, "sm")}<span>${ROUTES[k].label}</span></a>`).join("");
  if (typeof renderMenu === "function" && !$("#menu").classList.contains("hidden")) renderMenu();
  $("#menu-btn")?.classList.toggle("on", !main.includes(r));
}
// Keep keyboard focus (and caret) on the "same" field across re-renders.
const FOCUS_ATTRS = ["data-setting", "data-tt", "data-pr", "data-cd", "data-bind", "data-task-field", "data-entry-rate"];
function withFocus(fn) {
  const a = document.activeElement;
  let sel = null, caret = null;
  if (a && a !== document.body) {
    const attr = FOCUS_ATTRS.find((x) => a.hasAttribute(x));
    if (attr) {
      sel = `[${attr}="${a.getAttribute(attr)}"]` + (a.dataset.id ? `[data-id="${a.dataset.id}"]` : "");
      try { caret = a.selectionStart; } catch { caret = null; }
    }
  }
  fn();
  if (sel) {
    const el = $(sel);
    if (el) { el.focus(); try { if (caret != null) el.setSelectionRange(caret, caret); } catch {} }
  }
}
function renderView() {
  ensureProjectColours();
  withFocus(() => {
    const r = ROUTES[route()];
    const scroll = window.scrollY;
    $("#view").innerHTML = r.view();
    r.mount && r.mount($("#view"));
    window.scrollTo(0, scroll);
  });
}
function refresh() {
  withFocus(renderTimerBar);
  renderTabs();
  renderView();
  renderTodayPill();
  renderMini();
}
window.addEventListener("hashchange", () => { renderTabs(); window.scrollTo(0, 0); renderView(); });

/* ================= Dashboard ================= */
function computeGaps(date) {
  const st = S.settings;
  if (leaveOn(date)) return [];
  let start = toMin(st.dayStart), end = toMin(st.dayEnd);
  if (date === todayStr()) end = Math.min(end, nowMin());
  const busy = entriesOn(date).map((e) => [toMin(e.start), toMin(e.end)]);
  if (S.timer.running && date === todayStr()) { const d = new Date(S.timer.start); busy.push([d.getHours() * 60 + d.getMinutes(), nowMin()]); }
  busy.sort((a, b) => a[0] - b[0]);
  const gaps = [];
  let cur = start;
  for (const [s, e] of busy) {
    if (s > cur && s - cur >= 15) gaps.push([cur, Math.min(s, end)]);
    cur = Math.max(cur, e);
    if (cur >= end) break;
  }
  if (end - cur >= 15) gaps.push([cur, end]);
  return gaps.filter(([s, e]) => e - s >= 15);
}
function viewDashboard() {
  const st = S.settings, today = todayStr();
  const todayList = entriesOn(today);
  const t = totals(todayList);
  const onLeave = leaveOn(today);
  const goal = dayGoal(today);
  const ws = weekStart(today);
  const nDays = st.showOffHours ? 7 : 5;
  const wkDays = Array.from({ length: nDays }, (_, i) => addDays(ws, i));
  const wt = totals(entriesBetween(ws, addDays(ws, 6)));
  const unexp = S.entries.filter((e) => !e.exportedAt);
  const unexpH = totals(unexp).total;
  const first = st.name ? st.name.trim().split(/\s+/)[0] : "";
  const run = S.timer.running ? timerElapsed() / 3600000 : 0;
  const left = Math.max(0, goal - t.total - run);
  const wkGoal = (Number(st.goal) || 0) * wkDays.filter(goalDay).length;
  const toGo = (v, target) => { if (onLeave) return onLeave; const r = (Number(target) || 0) - v; return r > 0.004 ? `${h2(r)} h to go` : "Target reached"; };
  const meter = (v, target, col) => `<div class="bar"><span style="width:${target ? Math.min(100, (v / target) * 100) : 0}%;background:${col}"></span></div>`;

  return `<div class="page-head"><div><h1>G'day${first ? ` ${esc(first)}` : ""}</h1><p>${fmtDayLong(today)}</p></div><div class="spacer"></div>
    <button class="btn" data-act="entry-new">${ic("plus", "sm")}Add Time</button>
    <button class="btn primary" data-act="export-open">${ic("download", "sm")}Export${unexp.length ? ` (${unexp.length})` : ""}</button></div>

  <div class="kpis">
    <section class="card kcard k-today ${onLeave ? "leave" : ""}" data-tip="${esc(`Today ${h2(t.total)} h of ${h2(goal)} h\nBilled ${h2(t.billed)} h\nNon-billed ${h2(t.non)} h`)}">
      ${ringSVG(t.billed, t.non, goal)}
      <div><div class="k-lbl">Today</div><div class="kpi">${h2(t.total)}<span class="kpi-sub muted"> / ${h2(goal)} h</span></div>
        <div class="small muted">${onLeave ? `${esc(onLeave)} today` : left > 0 ? `${h2(left)} h to go` : "Goal reached"}</div></div>
    </section>
    <section class="card kcard">
      <div class="k-lbl"><span class="dot" style="background:var(--billed)"></span>Billed</div>
      <div class="kpi sm">${h2(t.billed)}<span class="kpi-sub muted"> / ${h2(st.billedTarget)}</span></div><div class="small muted">${toGo(t.billed, st.billedTarget)}</div>${meter(t.billed, Number(st.billedTarget), "var(--billed)")}
    </section>
    <section class="card kcard">
      <div class="k-lbl"><span class="dot" style="background:var(--nonbilled)"></span>Non-billed</div>
      <div class="kpi sm">${h2(t.non)}<span class="kpi-sub muted"> / ${h2(st.nonBilledTarget)}</span></div><div class="small muted">${toGo(t.non, st.nonBilledTarget)}</div>${meter(t.non, Number(st.nonBilledTarget), "var(--nonbilled)")}
    </section>
    <a class="card kcard k-week" href="#/calendar" title="Open the calendar">
      <div class="row"><div class="k-lbl">This Week</div><span class="spacer"></span><span class="small muted num">${h2(wt.total)} / ${h2(wkGoal)} h</span></div>
      ${weekColsHTML(wkDays, goal)}
    </a>
    <section class="card kcard k-export ${unexp.length ? "" : "clear"}">
      <div class="k-lbl">To Export</div>
      ${unexp.length ? `<div class="kpi sm">${unexp.length}<span class="kpi-sub muted"> ${unexp.length === 1 ? "entry" : "entries"}, ${h2(unexpH)} h</span></div>
        <button class="btn sm primary" data-act="export-open">${ic("download", "sm")}Export Now</button>`
        : `<div class="row" style="gap:6px;margin-top:4px"><span class="status-ok">${ic("check")}</span><b>All exported</b></div>`}
    </section>
  </div>

  ${dayTimelineHTML(today)}

  <div class="grid dash2">
    ${taskBoardHTML()}
    <div class="stack" style="gap:16px">
    ${outlookCardHTML()}
    ${weekByProjectHTML(ws)}
    <section class="card">
      <div class="card-head"><h2>Logged Today</h2><span class="spacer"></span><a class="small" href="#/time" style="color:var(--primary)">See all</a></div>
      <div>${todayList.length ? todayList.map((e) => {
        const p = proj(e.projectId);
        return `<div class="row entry-line" data-act="entry-edit" data-id="${e.id}" style="--pc:${pcol(p)}">
          <span class="pbar"></span>
          <div style="flex:1;min-width:0"><div class="ellipsis" style="font-weight:600">${esc(e.action || entryProjName(e) || "No details")}</div>
          <div class="small muted ellipsis"><span class="num">${e.start}-${e.end}</span>${entryProjName(e) ? ` · ${esc(entryProjName(e))}` : ""}${e.response ? ` · <span class="num">${e.response}</span>` : ""}</div></div>
          ${e.billable ? "" : '<span class="pill nonbilled">Non-billed</span>'}
          <span class="num" style="font-weight:600">${h2(hours(e))}</span></div>`;
      }).join("") : `<div class="empty">Nothing logged yet today.</div>`}</div>
    </section>
    </div>
  </div>`;
}

/* Hover tooltips for charts and the day timeline ([data-tip], first line in bold) */
(function () {
  let el = null, cur = null;
  const ensure = () => el || (el = Object.assign(document.createElement("div"), { id: "viz-tip", role: "tooltip" }), document.body.appendChild(el), el);
  const place = (x, y) => {
    const r = el.getBoundingClientRect();
    let left = x + 14, top = y + 16;
    if (left + r.width > innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > innerHeight - 8) top = y - r.height - 12;
    el.style.left = Math.max(8, left) + "px"; el.style.top = Math.max(8, top) + "px";
  };
  const show = (t, x, y) => {
    ensure();
    const [head, ...rest] = t.dataset.tip.split("\n");
    el.innerHTML = `<b>${esc(head)}</b>${rest.filter(Boolean).map((l) => `<div>${esc(l)}</div>`).join("")}`;
    el.classList.add("show"); cur = t; place(x, y);
  };
  const hide = () => { if (el) el.classList.remove("show"); cur = null; };
  document.addEventListener("pointerover", (ev) => { const t = ev.target.closest?.("[data-tip]"); if (t && t !== cur) show(t, ev.clientX, ev.clientY); else if (!t) hide(); });
  document.addEventListener("pointermove", (ev) => { if (cur && el) place(ev.clientX, ev.clientY); });
  document.addEventListener("focusin", (ev) => { const t = ev.target.closest?.("[data-tip]"); if (t) { const r = t.getBoundingClientRect(); show(t, r.left + r.width / 2, r.bottom); } });
  document.addEventListener("focusout", hide);
  document.addEventListener("scroll", hide, true);
  window.addEventListener("hashchange", hide);
})();

/* Progress ring: billed arc then non-billed arc, 2px surface gap between them */
function ringSVG(billed, non, goal) {
  const R = 30, C = 2 * Math.PI * R;
  const g = goal || 1;
  const fb = Math.min(1, billed / g), fn = Math.min(1 - fb, non / g);
  const gap = fb > 0 && fn > 0 ? 3 : 0;
  const arc = (frac, off, col) => (frac > 0 ? `<circle cx="38" cy="38" r="${R}" fill="none" stroke="${col}" stroke-width="8" stroke-linecap="butt"
      stroke-dasharray="${Math.max(0, frac * C - gap)} ${C}" stroke-dashoffset="${-off * C}" transform="rotate(-90 38 38)"/>` : "");
  const pct = Math.round(((billed + non) / g) * 100);
  return `<svg class="ring" viewBox="0 0 76 76" aria-hidden="true"><circle cx="38" cy="38" r="${R}" fill="none" stroke="var(--s3)" stroke-width="8"/>
    ${arc(fb, 0, "var(--billed)")}${arc(fn, fb, "var(--nonbilled)")}
    <text x="38" y="43" text-anchor="middle" class="ring-txt">${goal ? Math.min(999, pct) : 0}%</text></svg>`;
}

/* Mini stacked columns for the week, with a dashed goal line */
function weekColsHTML(days, goal) {
  const today = todayStr();
  const data = days.map((d) => ({ d, ...totals(entriesOn(d)) }));
  const max = Math.max(goal || 0, ...data.map((x) => x.total), 1);
  const H = 54;
  return `<div class="wkcols" style="--h:${H}px">${goal ? `<div class="goal-line" style="bottom:${(goal / max) * H + 16}px" title="Daily goal"></div>` : ""}
    ${data.map((x) => `<div class="wkcol ${x.d === today ? "today" : ""} ${leaveOn(x.d) ? "leave" : ""}" data-tip="${esc(`${fmtDay(x.d)}${leaveOn(x.d) ? `, ${leaveOn(x.d)}` : ""}\n${h2(x.total)} h logged\nBilled ${h2(x.billed)} h, non-billed ${h2(x.non)} h`)}">
      <div class="stackcol" style="height:${H}px">
        ${x.non ? `<span style="height:${(x.non / max) * H}px;background:var(--nonbilled)"></span>` : ""}
        ${x.billed ? `<span style="height:${(x.billed / max) * H}px;background:var(--billed)"></span>` : ""}
      </div><div class="wklbl">${DAYS[parseDate(x.d).getDay()].slice(0, 2)}</div></div>`).join("")}</div>`;
}

/* Horizontal day timeline: logged blocks coloured by project, gaps you can click to fill, meetings underneath */
function dayTimelineHTML(date) {
  const st = S.settings;
  const list = entriesOn(date);
  const meets = typeof olEventsOn === "function" ? olEventsOn(date).map((ev) => ({ ev, ...olTimes(ev) })) : [];
  let rs = toMin(st.dayStart), re = toMin(st.dayEnd);
  for (const e of [...list, ...meets]) { rs = Math.min(rs, toMin(e.start)); re = Math.max(re, toMin(e.end)); }
  const isToday = date === todayStr();
  const runStart = S.timer.running && isToday ? (() => { const d = new Date(S.timer.start); return d.getHours() * 60 + d.getMinutes(); })() : null;
  if (runStart != null) { rs = Math.min(rs, runStart); re = Math.max(re, nowMin()); }
  rs = Math.floor(rs / 60) * 60; re = Math.ceil(re / 60) * 60;
  const span = Math.max(60, re - rs);
  const X = (m) => ((m - rs) / span) * 100;
  const W = (a, b) => ((b - a) / span) * 100;
  const pos = (a, b) => `left:calc(${X(a)}% + 1px);width:calc(${W(a, b)}% - 2px)`;
  const blocks = list.map((e) => {
    const p = proj(e.projectId), a = toMin(e.start), b = toMin(e.end);
    const tip = `${e.start}-${e.end}  ${h2(hours(e))} h\n${p ? p.name : "No project"}${e.response ? `  ${e.response}` : ""}\n${e.action || ""}${e.billable ? "" : "\nNon-billed"}`;
    return `<button class="tl-blk ${e.billable ? "" : "nb"}" style="${pos(a, b)};--pc:${pcol(p)}" data-act="entry-edit" data-id="${e.id}" data-tip="${esc(tip.trim())}"><span>${esc(p ? p.name : e.action || "")}</span></button>`;
  }).join("");
  const running = runStart != null && nowMin() > runStart ? `<div class="tl-blk running" style="${pos(runStart, nowMin())}" data-tip="Timer running"><span>Running</span></div>` : "";
  const gaps = (isToday || date < todayStr() ? computeGaps(date) : []).map(([a, b]) =>
    `<button class="tl-gap" style="${pos(a, b)}" data-act="gap-fill" data-s="${a}" data-e="${b}" data-tip="${esc(`${fromMin(a)}-${fromMin(b)} not logged\nClick to log it`)}">${ic("plus", "sm")}</button>`).join("");
  const meetLane = meets.length ? `<div class="tl-lane meet">${meets.map((m) => `<button class="tl-meet ${OLSEL.has(m.ev.key) ? "sel" : ""}" style="${pos(toMin(m.start), toMin(m.end))}" data-act="ol-toggle" data-key="${esc(m.ev.key)}"
      data-tip="${esc(`${m.start}-${m.end}  ${m.ev.subject || "No subject"}\nOutlook meeting, click to select it for logging`)}"><span>${esc(m.ev.subject || "No subject")}</span></button>`).join("")}</div>` : "";
  let ticks = "";
  const step = span > 12 * 60 ? 120 : 60;
  for (let m = rs; m <= re; m += step) ticks += `<span style="left:${X(m)}%">${fromMin(Math.min(m, 1439)).replace("23:59", "24:00")}</span>`;
  const workBand = `<div class="tl-work" style="left:${X(toMin(st.dayStart))}%;width:${W(toMin(st.dayStart), toMin(st.dayEnd))}%"></div>`;
  const now = isToday && nowMin() >= rs && nowMin() <= re ? `<div class="tl-now" style="left:${X(nowMin())}%"></div>` : "";
  return `<section class="card day-card">
    <div class="card-head row wrap"><h2>Your Day</h2>
      <span class="small muted">${leaveOn(date) ? `Marked as ${esc(leaveOn(date).toLowerCase())}, so there is no goal today.` : list.length ? "Click a block to edit it, or a dashed gap to log it." : "Nothing logged yet. Click a gap to log it, or start the timer."}</span>
      <span class="spacer"></span>${meets.length ? `<span class="small muted row" style="gap:6px"><span class="leg-meet"></span>Outlook meetings</span>` : ""}
      ${isToday && !list.length && lastLoggedDayBefore(date) ? `<button class="btn sm" data-act="copy-last" title="Copies the time from ${fmtDay(lastLoggedDayBefore(date))} onto today, you pick which entries">${ic("copy", "sm")}Copy ${fmtDay(lastLoggedDayBefore(date)).split(" ")[0]}</button>` : ""}
      <button class="btn sm ghost" data-act="leave-day" data-date="${date}">${ic("cal", "sm")}${leaveOn(date) ? esc(leaveOn(date)) : "Leave Day"}</button></div>
    <div class="card-pad">
      <div class="tl">${workBand}<div class="tl-lane">${gaps}${blocks}${running}</div>${meetLane}${now}</div>
      <div class="tl-ticks">${ticks}</div>
      ${quickStartHTML()}
    </div>
  </section>`;
}

/* Recent project + code combos as one-click timer starters */
function quickStartHTML() {
  const seen = new Set(), out = [];
  const recent = [...S.entries].sort((a, b) => (b.date + b.end).localeCompare(a.date + a.end));
  for (const e of recent) {
    const p = proj(e.projectId);
    if (!p || p.archived) continue;
    const k = `${p.id}|${e.response}|${e.billable ? 1 : 0}`;
    if (seen.has(k)) continue;
    seen.add(k); out.push({ p, code: e.response, billable: !!e.billable });
    if (out.length >= 6) break;
  }
  if (out.length < 3) for (const p of S.projects.filter((x) => !x.archived)) {
    if (out.some((o) => o.p.id === p.id)) continue;
    out.push({ p, code: p.defaultResponse || "", billable: p.defaultBillable ?? S.settings.defaultBillable });
    if (out.length >= 4) break;
  }
  if (!out.length) return "";
  const t = S.timer;
  return `<div class="quick row wrap"><span class="small muted" style="font-weight:600">Quick start</span>
    ${out.map((o) => {
      const on = t.running && t.projectId === o.p.id && (t.response || "") === (o.code || "");
      return `<button class="qchip ${on ? "on" : ""}" style="--pc:${pcol(o.p)}" data-act="quick-start" data-p="${o.p.id}" data-c="${esc(o.code)}" data-b="${o.billable ? 1 : 0}"
        title="${esc(`Start a timer on ${o.p.name}${o.code ? ` with ${codeLabel(o.code)}` : ""}${o.billable ? "" : ", non-billed"}`)}">
        ${on ? '<span class="live-dot"></span>' : ic("play", "sm")}<span class="ellipsis">${esc(o.p.name)}</span>${o.code ? `<span class="qcode">${o.code}</span>` : ""}</button>`;
    }).join("")}</div>`;
}

/* This week by project: horizontal bars, top 7 projects then "Other" */
function weekByProjectHTML(ws) {
  const by = {};
  for (const e of entriesBetween(ws, addDays(ws, 6))) {
    const k = e.projectId || "";
    (by[k] ||= { id: k, p: proj(k), h: 0, b: 0 });
    by[k].h += hours(e); if (e.billable) by[k].b += hours(e);
  }
  let rows = Object.values(by).sort((a, b) => b.h - a.h);
  if (rows.length > 8) {
    const rest = rows.slice(7);
    rows = [...rows.slice(0, 7), { id: "__other", other: rest.length, h: rest.reduce((s, r) => s + r.h, 0), b: rest.reduce((s, r) => s + r.b, 0) }];
  }
  const max = Math.max(...rows.map((r) => r.h), 0.01);
  return `<section class="card">
    <div class="card-head"><h2>This Week by Project</h2><span class="spacer"></span><a class="small" href="#/time" style="color:var(--primary)" data-act="tt-week">Time Log</a></div>
    <div class="card-pad">${rows.length ? `<div class="pbars">${rows.map((r) => {
      const name = r.other ? `${r.other} others` : r.p ? r.p.name : "No project";
      const col = r.other ? "var(--p0)" : pcol(r.p);
      return `<button class="pbar-row" ${r.other ? "" : `data-act="wk-proj" data-id="${r.id || "-"}"`} data-tip="${esc(`${name}${r.p ? ` (${r.p.wo})` : ""}\n${h2(r.h)} h this week\nBilled ${h2(r.b)} h, non-billed ${h2(r.h - r.b)} h`)}">
        <span class="pname ellipsis">${esc(name)}</span>
        <span class="ptrack"><span style="width:${(r.h / max) * 100}%;background:${col}"></span></span>
        <span class="num pval">${h2(r.h)}</span></button>`;
    }).join("")}</div>` : `<div class="empty" style="padding:16px">No time logged this week yet.</div>`}</div>
  </section>`;
}
/* ---------- Tasks: one list, three views (Checklist · Eisenhower · Kanban) ---------- */
const QUADS = [
  { id: "do", label: "Do First", sub: "Urgent and important", color: "var(--danger)" },
  { id: "schedule", label: "Schedule", sub: "Important but not urgent", color: "var(--primary)" },
  { id: "delegate", label: "Delegate", sub: "Urgent but less important", color: "var(--accent)" },
  { id: "backlog", label: "Backlog", sub: "Not urgent or important, do it later", color: "var(--text2)" },
];
const STAGES = [
  { id: "todo", label: "To Do", sub: "Drag a task to In Progress to start its timer" },
  { id: "doing", label: "In Progress", sub: "The timer runs for the task in here" },
  { id: "done", label: "Done", sub: "Dropping a task here logs its time" },
];
const quadIdx = (q) => Math.max(0, QUADS.findIndex((x) => x.id === q));
const quadOf = (q) => QUADS[quadIdx(q)];
function normTask(t) {
  if (!Array.isArray(t.entryIds)) t.entryIds = t.entryId ? [t.entryId] : [];
  if (t.entryId && !t.estEntryId) t.estEntryId = t.entryId;
  delete t.entryId;
  if (!t.quad) t.quad = "do";
  if (!t.stage) t.stage = "todo";
  return t;
}
const taskStage = (t) => (t.done ? "done" : t.stage === "doing" ? "doing" : "todo");
const taskRunning = (t) => S.timer.running && S.timer.taskId === t.id;
const taskLogged = (t) => totals((t.entryIds || []).map((id) => S.entries.find((e) => e.id === id)).filter(Boolean)).total;
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
const byPriority = (a, b) => quadIdx(a.quad) - quadIdx(b.quad) || byOrder(a, b);

function taskBoardHTML() {
  S.tasks.forEach(normTask);
  const view = S.settings.taskView || "list";
  const open = S.tasks.filter((t) => !t.done);
  const done = S.tasks.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  let body = "";
  if (view === "list") {
    const list = open.sort(byPriority);
    body = `<div class="stack" data-zone="list" style="gap:6px">${list.length ? list.map(taskRowHTML).join("") : `<div class="empty" style="padding:20px">No tasks yet.</div>`}</div>
      ${done.length ? `<details><summary class="small muted" style="cursor:pointer;padding:4px 0">Done (${done.length})</summary>
        <div class="stack" style="gap:6px;margin-top:6px">${done.slice(0, 30).map(taskRowHTML).join("")}</div>
        <button class="btn sm ghost" style="margin-top:6px" data-act="tasks-clear">Clear done</button></details>` : ""}`;
  } else if (view === "matrix") {
    body = `<div class="matrix">${QUADS.map((q) => {
      const items = open.filter((t) => t.quad === q.id).sort(byOrder);
      return `<div class="zone" data-zone="quad:${q.id}"><div class="zone-head" title="${esc(q.sub)}"><span class="dot" style="background:${q.color}"></span><b>${q.label}</b><span class="pill">${items.length}</span></div>
        <div class="zone-body">${items.map((t) => taskCardHTML(t, "matrix")).join("") || '<div class="zone-empty">Drop tasks here</div>'}</div></div>`;
    }).join("")}</div>`;
  } else {
    body = `<div class="kanban">${STAGES.map((s) => {
      const items = s.id === "done" ? done.slice(0, 25) : open.filter((t) => taskStage(t) === s.id).sort(byPriority);
      return `<div class="zone" data-zone="stage:${s.id}"><div class="zone-head" title="${esc(s.sub)}"><b>${s.label}</b><span class="pill">${s.id === "done" ? done.length : items.length}</span><span class="spacer"></span>
          ${s.id === "done" && done.length ? `<button class="btn sm ghost" data-act="tasks-clear">Clear</button>` : ""}</div>
        <div class="zone-body">${items.map((t) => taskCardHTML(t, "kanban")).join("") || '<div class="zone-empty">Drop tasks here</div>'}</div></div>`;
    }).join("")}</div>`;
  }
  const tips = { list: "Tick a task when it's done to log the time, or press play to time it.", matrix: "Drag tasks between the boxes to change their priority.", kanban: "Drag a task to In Progress to start its timer, and to Done to log it." }[view];
  return `<section class="card" data-board>
    <div class="card-head row wrap"><h2>Tasks</h2>
      <div class="seg">${[["list", "Checklist"], ["matrix", "Eisenhower"], ["kanban", "Kanban"]].map(([k, l]) => `<button data-act="task-view" data-v="${k}" class="${view === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <span class="tip" title="${esc(tips)}">${ic("info", "sm")}</span></div>
    <div class="card-pad stack">
      <form class="task-add" data-form="task-add">
        <input class="input" name="title" placeholder="Add a task" required maxlength="${ACTION_MAX}">
        <select class="input" name="projectId">${projectOptions("", { blank: "Project" })}</select>
        <button class="btn primary" title="Add task">${ic("plus", "sm")}Add</button>
        <details class="more-opts"><summary class="small muted">More options</summary>
          <div class="row wrap" style="margin-top:8px">
            <select class="input" name="response" title="Response code">${codeOptions("", { blank: "Code", short: true })}</select>
            <select class="input" name="quad" title="Priority">${QUADS.map((q) => `<option value="${q.id}">${q.label}</option>`).join("")}</select>
            <label class="row small muted" style="gap:6px">Hours <input class="input num" name="est" type="number" step="0.25" min="0.25" value="0.5" style="width:72px"></label>
          </div></details>
      </form>
      ${body}
    </div>
  </section>`;
}

function taskRowHTML(t) {
  const running = taskRunning(t);
  const p = proj(t.projectId);
  return `<div class="task ${t.done ? "done" : ""}" data-task="${t.id}" data-act="task-edit" data-id="${t.id}" style="border-left-color:${quadOf(t.quad).color}" title="${esc(quadOf(t.quad).label)}">
    ${t.done ? "" : `<span class="grip" draggable="true" title="Drag to reorder">${ic("grip", "sm")}</span>`}
    <button class="check" role="checkbox" aria-checked="${t.done}" data-act="task-check" data-id="${t.id}" title="${t.done ? "Mark as not done" : "Done, log the time"}">${t.done ? ic("check", "sm") : ""}</button>
    <span class="t-title">${esc(t.title)}</span>
    <span class="t-meta">${projChip(p)}${t.response ? `<span class="pill code">${t.response}</span>` : ""}<span class="pill num">${t.done ? h2(taskLogged(t)) : h2(t.est)} h</span></span>
    ${t.done ? "" : running ? `<span class="pill" style="color:var(--accent)"><span class="live-dot"></span><span class="js-timer num">${fmtDur(timerElapsed())}</span></span>`
      : `<button class="icon-btn" data-act="task-play" data-id="${t.id}" title="Start timer">${ic("play", "sm")}</button>`}
    <button class="icon-btn hover-only" data-act="task-del" data-id="${t.id}" title="Delete">${ic("trash", "sm")}</button>
  </div>`;
}

function taskCardHTML(t, mode) {
  const running = taskRunning(t);
  const p = proj(t.projectId);
  const logged = taskLogged(t);
  return `<div class="tcard ${running ? "running" : ""} ${t.done ? "done" : ""}" draggable="true" data-task="${t.id}" data-act="task-edit" data-id="${t.id}"
      style="border-left-color:${quadOf(t.quad).color}" title="${esc(quadOf(t.quad).label)}">
    <div class="row" style="gap:8px;align-items:flex-start">
      <button class="check" role="checkbox" aria-checked="${t.done}" data-act="task-check" data-id="${t.id}" title="${t.done ? "Mark as not done" : "Done, log the time"}">${t.done ? ic("check", "sm") : ""}</button>
      <div class="t-title" style="flex:1;min-width:0">${esc(t.title)}</div>
      ${t.done || running ? "" : `<button class="icon-btn" style="width:24px;height:24px" data-act="task-play" data-id="${t.id}" title="Start timer">${ic("play", "sm")}</button>`}
    </div>
    <div class="row wrap" style="gap:4px;margin-top:6px">
      ${projChip(p)}
      ${t.response ? `<span class="pill code">${t.response}</span>` : ""}
      ${running ? `<span class="pill" style="color:var(--accent)"><span class="live-dot"></span><span class="js-timer num">${fmtDur(timerElapsed())}</span></span>`
        : `<span class="pill num">${t.done || logged ? h2(logged) : h2(t.est)} h</span>`}
    </div>
  </div>`;
}

function mountDashboard(root) {
  let dragEl = null, fromZone = null, dropped = false;
  const board = $("[data-board]", root);
  if (!board) return;
  const zones = $$("[data-zone]", board);
  board.addEventListener("dragstart", (e) => {
    const src = e.target.closest("[draggable]");
    const card = src && src.closest("[data-task]");
    if (!card) return;
    dragEl = card;
    dropped = false;
    fromZone = card.closest("[data-zone]")?.dataset.zone;
    card.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", card.dataset.task);
    e.dataTransfer.setDragImage(card, 20, 16);
  });
  zones.forEach((z) => {
    z.addEventListener("dragover", (e) => {
      if (!dragEl) return;
      e.preventDefault();
      zones.forEach((x) => x.classList.toggle("over", x === z && z.dataset.zone !== "list"));
      e.dataTransfer.dropEffect = "move";
      const body = z.querySelector(".zone-body") || z;
      const over = e.target.closest("[data-task]");
      if (over && over !== dragEl && body.contains(over)) {
        const r = over.getBoundingClientRect();
        body.insertBefore(dragEl, e.clientY < r.top + r.height / 2 ? over : over.nextSibling);
      } else if (!over && dragEl.parentNode !== body) body.insertBefore(dragEl, body.querySelector(".zone-empty"));
    });
    z.addEventListener("drop", (e) => { e.preventDefault(); if (dragEl) { dropped = true; dropTask(dragEl.dataset.task, z); } });
  });
  board.addEventListener("dragend", (e) => {
    if (!dragEl) return;
    const el = dragEl;
    const zone = el.closest("[data-zone]");
    dragEl = null;
    // Fallback: some drags end without a drop event. If the card visibly moved to another zone
    // (and the drag wasn't cancelled with Esc), apply the move; otherwise reset the view.
    if (!dropped && zone && zone.dataset.zone !== fromZone && e.dataTransfer.dropEffect !== "none") return dropTask(el.dataset.task, zone, el);
    if (!dropped) setTimeout(renderView, 0);
  });

  function dropTask(id, zone) {
    const task = S.tasks.find((t) => t.id === id);
    const [kind, val] = zone.dataset.zone.split(":");
    const ids = $$("[data-task]", zone).map((el) => el.dataset.task);
    ids.forEach((tid, i) => { const t = S.tasks.find((x) => x.id === tid); if (t) t.order = i; });
    dragEl = null;
    if (kind === "list") {
      // Take on the priority of the task it now sits under (or above, if it's first)
      const i = ids.indexOf(id);
      const nb = S.tasks.find((x) => x.id === (ids[i - 1] || ids[i + 1]));
      if (nb && nb.quad !== task.quad) task.quad = nb.quad;
    } else if (kind === "quad") {
      task.quad = val;
    } else if (kind === "stage") {
      const was = taskStage(task);
      if (val === was) { save("tasks"); return renderView(); }
      if (val === "done") { save("tasks"); return completeTask(id); }
      if (task.done) reopenTask(task);
      if (val === "doing") { save("tasks"); return ACT["task-play"]({ dataset: { id } }); }
      if (val === "todo") {
        if (taskRunning(task)) { save("tasks"); stopTimer({ complete: false }); return; }
        task.stage = "todo";
      }
    }
    save("tasks");
    renderView();
  }
}

function reopenTask(task) {
  normTask(task);
  task.done = false;
  task.stage = "todo";
  let removed = false;
  const e = task.estEntryId && S.entries.find((x) => x.id === task.estEntryId);
  if (e && !e.exportedAt) {
    S.entries = S.entries.filter((x) => x !== e);
    task.entryIds = task.entryIds.filter((x) => x !== e.id);
    removed = true;
  }
  task.estEntryId = null;
  save("tasks", "entries");
  return removed;
}
function completeTask(id) {
  const task = S.tasks.find((x) => x.id === id);
  if (!task) return;
  normTask(task);
  if (task.done) {
    const removed = reopenTask(task);
    refresh();
    toast(removed ? "Task reopened and its estimated time removed" : "Task reopened");
    return;
  }
  if (taskRunning(task)) {
    stopTimer({ complete: true, quiet: true });
    if (task.done) { refresh(); toast(`Done, ${h2(taskLogged(task))} h logged`); return; }
    // Timer caught under a minute: fall through and log the estimate instead.
  }
  const already = taskLogged(task);
  if (already > 0) {
    // Time was already captured by the timer — just close it off.
    Object.assign(task, { done: true, doneAt: Date.now(), stage: "todo" });
    save("tasks");
    refresh();
    toast(`Done, ${h2(already)} h already logged`);
    return;
  }
  const est = Math.max(0.25, Number(task.est) || 0.5);
  const end = Math.max(15, nowMin());
  const start = Math.max(0, end - Math.round(est * 60));
  const p = proj(task.projectId);
  const entry = makeEntry({ start: fromMin(start), end: fromMin(end), projectId: task.projectId, action: task.title, response: task.response,
    billable: p?.defaultBillable ?? S.settings.defaultBillable, source: "task" });
  S.entries.push(entry);
  task.entryIds.push(entry.id);
  Object.assign(task, { done: true, doneAt: Date.now(), stage: "todo", estEntryId: entry.id });
  save("tasks", "entries");
  refresh();
  toast(`Logged ${h2(hours(entry))} h`, { label: "Edit", fn: () => editEntry(entry.id) });
}

function taskModal(id) {
  const t = S.tasks.find((x) => x.id === id);
  if (!t) return;
  normTask(t);
  const logged = (t.entryIds || []).map((eid) => S.entries.find((e) => e.id === eid)).filter(Boolean);
  openModal(`<form data-form="task-edit"><div class="modal-head"><h2>Task</h2><span class="spacer"></span>${t.done ? '<span class="pill ok">Done</span>' : ""}<button type="button" class="icon-btn" data-close>${ic("x")}</button></div>
    <div class="modal-body"><div class="form-grid">
      <label class="field full">Task<input class="input" name="title" value="${esc(t.title)}" required maxlength="${ACTION_MAX}"></label>
      <label class="field">Project<select class="input" name="projectId">${projectOptions(t.projectId)}</select></label>
      <label class="field">Response Code<select class="input" name="response">${codeOptions(t.response)}</select></label>
      <label class="field">Priority<select class="input" name="quad">${QUADS.map((q) => `<option value="${q.id}" ${q.id === t.quad ? "selected" : ""}>${q.label}</option>`).join("")}</select></label>
      <label class="field">Estimated Hours<input class="input num" type="number" step="0.25" min="0.25" name="est" value="${esc(t.est)}"></label>
    </div>
    ${logged.length ? `<div class="small muted">Logged so far: <b class="num">${h2(totals(logged).total)} h</b></div>` : ""}
    </div>
    <div class="modal-foot"><button type="button" class="btn danger" data-del>${ic("trash", "sm")}Delete</button><span class="spacer"></span>
      <button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`, {
    onMount: (m) => {
      const f = m.querySelector("form");
      m.querySelectorAll("[data-close]").forEach((b) => (b.onclick = closeModal));
      m.querySelector("[data-del]").onclick = () => { closeModal(); withUndo("Task deleted", ["tasks"], () => { S.tasks = S.tasks.filter((x) => x.id !== t.id); }); };
      f.onsubmit = (ev) => {
        ev.preventDefault();
        Object.assign(t, { title: f.title.value.trim(), projectId: f.projectId.value, response: f.response.value, quad: f.quad.value, est: Number(f.est.value) || 0.5 });
        if (taskRunning(t)) { Object.assign(S.timer, { action: t.title, projectId: t.projectId, response: t.response }); save("timer"); }
        save("tasks"); closeModal(); refresh();
      };
    },
  });
}

/* ================= Tracked Time ================= */
const TT = { preset: "week", from: todayStr(), to: todayStr(), q: "", code: "", unexported: false, proj: "" };
function presetRange(p, custom = TT) {
  const t = todayStr(), ws = weekStart(t);
  switch (p) {
    case "today": return [t, t];
    case "week": return [ws, addDays(ws, 6)];
    case "lastweek": return [addDays(ws, -7), addDays(ws, -1)];
    case "fortnight": return [addDays(ws, -7), addDays(ws, 6)];
    case "month": { const d = parseDate(t); return [dateStr(new Date(d.getFullYear(), d.getMonth(), 1)), dateStr(new Date(d.getFullYear(), d.getMonth() + 1, 0))]; }
    case "all": return ["0000-01-01", "9999-12-31"];
    default: return [custom.from, custom.to];
  }
}
function filteredEntries() {
  const [from, to] = presetRange(TT.preset);
  const q = TT.q.trim().toLowerCase();
  return entriesBetween(from, to).filter((e) =>
    (!TT.code || e.response === TT.code) && (!TT.unexported || !e.exportedAt) && (!TT.proj || (e.projectId || "-") === TT.proj) &&
    (!q || [e.action, entryWO(e), entryProjName(e), e.response].join(" ").toLowerCase().includes(q)));
}
function viewTime() {
  const projFilter = TT.proj;
  TT.proj = "";
  const unfiltered = filteredEntries(); // for the project chips
  TT.proj = projFilter;
  const list = filteredEntries();
  const byP = {};
  unfiltered.forEach((e) => { const k = e.projectId || "-"; byP[k] = (byP[k] || 0) + hours(e); });
  const pchips = Object.entries(byP).sort((a, b) => b[1] - a[1]).map(([k, h]) => {
    const p = proj(k);
    return `<button class="fchip ${TT.proj === k ? "on" : ""}" style="--pc:${pcol(p)}" data-act="tt-proj" data-id="${k}" title="${TT.proj === k ? "Show all projects" : "Only show this project"}">
      <span class="dot" style="background:var(--pc)"></span>${esc(p ? p.name : "No project")}<span class="num muted">${h2(h)}</span>${TT.proj === k ? ic("x", "sm") : ""}</button>`;
  }).join("");
  const t = totals(list);
  const byDate = {};
  list.forEach((e) => (byDate[e.date] ||= []).push(e));
  const om = overlapMap(S.entries.filter((e) => byDate[e.date]));
  const bar = bulkBarHTML(list);
  const allOn = list.length && list.every((e) => SEL.has(e.id));
  const dates = Object.keys(byDate).sort().reverse();
  const presets = [["today", "Today"], ["week", "This week"], ["lastweek", "Last week"], ["fortnight", "Fortnight"], ["month", "This month"], ["all", "All time"], ["custom", "Pick dates"]];
  return `<div class="page-head"><div><h1>Time Log</h1></div><div class="spacer"></div>
    <button class="btn" data-act="entry-new">${ic("plus", "sm")}Add Time</button>
    <button class="btn primary" data-act="export-open">${ic("download", "sm")}Export</button></div>
  <section class="card">
    <div class="card-head row wrap">
      <select class="input" data-tt="preset" aria-label="Date range">${presets.map(([k, l]) => `<option value="${k}" ${TT.preset === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      ${TT.preset === "custom" ? `<input type="date" class="input" data-tt="from" value="${TT.from}"><span class="muted">to</span><input type="date" class="input" data-tt="to" value="${TT.to}">` : ""}
      <div class="search"><span>${ic("search", "sm")}</span><input class="input" data-tt="q" value="${esc(TT.q)}" placeholder="Search"></div>
      <label class="row small" style="gap:6px">Not exported ${toggleHTML(TT.unexported, 'data-act="tt-unexported"')}</label>
    </div>
    <div class="row small wrap totals-line">
      <span><b class="num">${h2(t.total)} h</b> total</span>
      <span><span class="dot" style="background:var(--billed)"></span> ${h2(t.billed)} billed</span>
      <span><span class="dot" style="background:var(--nonbilled)"></span> ${h2(t.non)} non-billed</span></div>
    ${pchips ? `<div class="fchips row wrap">${pchips}</div>` : ""}
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr><th class="sel-col"><input type="checkbox" data-sel="" ${allOn ? "checked" : ""} aria-label="Select all" title="Select all"></th><th>Time</th><th>Project</th><th>Action</th><th>Code</th><th class="r">Hours</th><th>Billable</th><th></th></tr></thead>
      <tbody>${dates.length ? dates.map((d) => {
        const dt = totals(byDate[d]);
        const ids = byDate[d].map((e) => e.id);
        return `<tr class="day-row"><td class="sel-col"><input type="checkbox" data-sel="${ids.join(",")}" ${ids.every((id) => SEL.has(id)) ? "checked" : ""} aria-label="Select ${fmtDay(d)}"></td><td colspan="7"><div class="row" style="gap:12px">${fmtDayLong(d)}<span class="num">${h2(dt.total)} h</span>${leaveOn(d) ? `<span class="pill">${esc(leaveOn(d))}</span>` : ""}<span class="spacer"></span>
          <button class="btn sm ghost day-copy" data-act="copy-day" data-date="${d}" title="Copy this day's time to other days">${ic("copy", "sm")}Copy Day</button></div></td></tr>` +
          byDate[d].map((e) => `<tr class="clickable ${SEL.has(e.id) ? "selected" : ""}" data-row="${e.id}">
            <td class="sel-col"><input type="checkbox" data-sel="${e.id}" ${SEL.has(e.id) ? "checked" : ""} aria-label="Select"></td>
            <td class="num nowrap">${e.start}-${e.end}${om.has(e.id) ? `<div><span class="pill warn" title="${esc(`Overlaps ${om.get(e.id).start}-${om.get(e.id).end} ${entryProjName(om.get(e.id))}`)}">Overlaps</span></div>` : ""}</td>
            <td><div class="row" style="gap:8px;align-items:flex-start"><span class="pbar" style="--pc:${entryCol(e)}"></span><div style="min-width:0"><div>${esc(entryProjName(e)) || '<span style="color:var(--danger)">No project</span>'}</div><div class="small muted num">${esc(entryWO(e))}</div></div></div></td>
            <td class="action-cell">${esc(e.action) || '<span class="muted">No details</span>'}</td>
            <td>${e.response ? `<span class="pill code" title="${esc(codeLabel(e.response))}">${e.response}</span>` : '<span style="color:var(--danger)" class="small">Missing</span>'}</td>
            <td class="num r"><b>${h2(hours(e))}</b></td>
            <td>${toggleHTML(e.billable, `data-act="entry-billable" data-id="${e.id}" title="Billable"`)}</td>
            <td class="nowrap r">${e.exportedAt ? `<span class="status-ok" title="Exported ${new Date(e.exportedAt).toLocaleString("en-AU")}${e.editedAfterExport ? ", changed since" : ""}">${ic("check", "sm")}</span>${e.editedAfterExport ? '<span class="pill" style="color:var(--accent)">Changed</span>' : ""}` : ""}
              <button class="icon-btn hover-only" data-act="entry-continue" data-id="${e.id}" title="Start a timer with the same details">${ic("play", "sm")}</button></td></tr>`).join("");
      }).join("") : `<tr><td colspan="8"><div class="empty">No time logged for these dates.</div></td></tr>`}</tbody>
    </table></div>
  </section>${bar}`;
}

/* ================= Entry modal ================= */
function editEntry(id) { const e = S.entries.find((x) => x.id === id); if (e) entryModal(e, false); }
function newEntry(prefill = {}) {
  const t = S.timer;
  entryModal(makeEntry({ projectId: t.projectId, response: t.response, billable: t.billable ?? S.settings.defaultBillable, ...prefill }), true);
}
function entryModal(e, isNew) {
  const m = openModal(`<form data-form="entry">
    <div class="modal-head"><h2>${isNew ? "Add Time" : "Edit Time"}</h2><span class="spacer"></span>
      ${e.exportedAt ? `<span class="pill ok">Exported</span>` : ""}
      <button type="button" class="icon-btn" data-close>${ic("x")}</button></div>
    <div class="modal-body">
      <div class="form-grid">
        <label class="field full"><span class="row">What did you do?<span class="spacer"></span><span class="char-count num" data-count-for="action"></span></span><textarea class="input" name="action" rows="3" maxlength="${ACTION_MAX}" placeholder="e.g. Replaced the SpO2 cable on bed 12 monitor and tested">${esc(e.action)}</textarea></label>
        <div class="f-sec full">When</div>
        <div class="time-row full">
          <label class="field">Date<input class="input" type="date" name="date" value="${e.date}" required></label>
          <label class="field">Start<input class="input" type="time" name="start" value="${e.start}" required></label>
          <label class="field">End<input class="input" type="time" name="end" value="${e.end}" required></label>
          <label class="field">Hours<input class="input num" type="number" name="hours" step="0.05" min="0.05" value="${h2(rawHours(e))}"></label>
        </div>
        <div class="f-sec full">Tag It</div>
        <label class="field">Project<select class="input" name="projectId">${projectOptions(e.projectId, { includeArchived: true })}</select></label>
        <label class="field">Response Code<select class="input" name="response">${codeOptions(e.response)}</select></label>
        <div class="row" style="gap:10px;align-self:end;padding-bottom:6px"><span class="small" style="font-weight:600;color:var(--text2)">Billable</span>${toggleHTML(e.billable, 'data-modal-toggle="billable"')}</div>
        <label class="field">Rate<input class="input num" type="number" name="rate" step="0.1" min="0" value="${esc(e.rate ?? 1)}"></label>
      </div>
      <div class="small muted" data-done>Done Date: <b class="num"></b></div>
    </div>
    <div class="modal-foot">
      ${isNew ? "" : `<button type="button" class="icon-btn danger-ic" data-del title="Delete">${ic("trash")}</button><button type="button" class="icon-btn" data-dup title="Duplicate on the same day">${ic("dup")}</button><button type="button" class="btn sm ghost" data-copyto title="Copy this to other days">${ic("copy", "sm")}Copy to Days</button>`}
      <span class="spacer"></span><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button>
    </div></form>`, {
    onMount: (m) => {
      updateCharCount(m);
      const f = m.querySelector("form");
      if (isNew && !e.action) setTimeout(() => f.action.focus(), 30);
      let billable = !!e.billable;
      const tg = m.querySelector("[data-modal-toggle]");
      tg.onclick = () => { billable = !billable; tg.setAttribute("aria-checked", billable); };
      const upd = () => {
        const dur = toMin(f.end.value) - toMin(f.start.value);
        if (document.activeElement !== f.hours && dur > 0) f.hours.value = h2(dur / 60);
        m.querySelector("[data-done] b").textContent = f.date.value ? `${fmtAU(f.date.value)} ${f.end.value}` : "";
      };
      f.start.oninput = upd; f.end.oninput = upd; f.date.oninput = upd;
      f.hours.oninput = () => { const h = Number(f.hours.value); if (h > 0) f.end.value = fromMin(toMin(f.start.value) + h * 60); upd(); };
      f.projectId.onchange = () => {
        const p = proj(f.projectId.value);
        if (p?.defaultResponse && !f.response.value) f.response.value = p.defaultResponse;
        if (p) { billable = p.defaultBillable ?? billable; tg.setAttribute("aria-checked", billable); }
      };
      upd();
      m.querySelectorAll("[data-close]").forEach((b) => (b.onclick = closeModal));
      m.querySelector("[data-del]")?.addEventListener("click", () => {
        closeModal();
        withUndo("Time deleted", ["entries"], () => { S.entries = S.entries.filter((x) => x.id !== e.id); });
      });
      m.querySelector("[data-copyto]")?.addEventListener("click", () => openCopyEntries([e]));
      m.querySelector("[data-dup]")?.addEventListener("click", () => {
        const c = { ...e, id: uid(), exportedAt: null, editedAfterExport: false, createdAt: Date.now() };
        S.entries.push(c); save("entries"); closeModal(); refresh(); editEntry(c.id); toast("Duplicated");
      });
      f.onsubmit = (ev) => {
        ev.preventDefault();
        if (toMin(f.end.value) <= toMin(f.start.value)) { toast("The end time needs to be after the start time"); return; }
        const p = proj(f.projectId.value);
        const before = JSON.stringify([e.date, e.start, e.end, e.projectId, e.response, e.action, e.billable, e.rate]);
        Object.assign(e, { date: f.date.value, start: f.start.value, end: f.end.value, projectId: f.projectId.value, wo: p?.wo ?? e.wo, projectName: p?.name ?? e.projectName,
          response: f.response.value, action: clipAction(f.action.value.trim()), billable, rate: Number(f.rate.value) || 0 });
        const after = JSON.stringify([e.date, e.start, e.end, e.projectId, e.response, e.action, e.billable, e.rate]);
        if (e.exportedAt && before !== after) e.editedAfterExport = true;
        if (isNew) S.entries.push(e);
        save("entries"); closeModal(); refresh(); toast("Saved");
      };
    },
  });
  return m;
}

/* ================= Calendar ================= */
const PPH = 56; // pixels per hour
const CAL = { week: weekStart(todayStr()) };
function calRange(days) {
  const st = S.settings;
  if (st.showOffHours) return [0, 1440];
  let rs = Math.floor(toMin(st.dayStart) / 60) * 60, re = Math.ceil(toMin(st.dayEnd) / 60) * 60;
  for (const d of days) for (const e of [...entriesOn(d), ...olEventsOn(d).map(olTimes)]) { rs = Math.min(rs, Math.floor(toMin(e.start) / 60) * 60); re = Math.max(re, Math.ceil(toMin(e.end) / 60) * 60); }
  return [rs, Math.max(re, rs + 60)];
}
function layoutDay(list) {
  // returns [{e, lane, lanes}]
  const out = [];
  let cluster = [], clusterEnd = -1;
  const flushC = () => {
    const lanes = [];
    for (const it of cluster) {
      let l = lanes.findIndex((end) => end <= toMin(it.e.start));
      if (l < 0) { l = lanes.length; lanes.push(0); }
      lanes[l] = toMin(it.e.end);
      it.lane = l;
    }
    cluster.forEach((it) => { it.lanes = lanes.length; out.push(it); });
    cluster = [];
  };
  for (const e of list) {
    if (toMin(e.start) >= clusterEnd && cluster.length) flushC();
    cluster.push({ e });
    clusterEnd = Math.max(clusterEnd, toMin(e.end));
  }
  if (cluster.length) flushC();
  return out;
}
function viewCalendar() {
  const st = S.settings;
  const n = st.showOffHours ? 7 : 5;
  const days = Array.from({ length: n }, (_, i) => addDays(CAL.week, i));
  const [rs, re] = calRange(days);
  const H = ((re - rs) / 60) * PPH;
  const ws = totals(entriesBetween(days[0], days[n - 1]));
  const ds = toMin(st.dayStart), de = toMin(st.dayEnd);
  const today = todayStr();
  let hoursLabels = "";
  for (let m = rs; m <= re; m += 60) hoursLabels += `<div class="cal-time" style="position:absolute;top:${((m - rs) / 60) * PPH}px;right:0;${m === rs ? "transform:none" : m === re ? "transform:translateY(-14px)" : ""}">${fromMin(Math.min(m, 1439)).replace("23:59", "24:00")}</div>`;
  let lines = "";
  for (let m = rs; m < re; m += 30) lines += `<div class="cal-line ${m % 60 ? "half" : ""}" style="top:${((m - rs) / 60) * PPH}px"></div>`;
  const band = (a, b) => (b > a ? `<div class="cal-offband" style="top:${((a - rs) / 60) * PPH}px;height:${((b - a) / 60) * PPH}px"></div>` : "");
  const heads = days.map((d) => {
    const t = totals(entriesOn(d));
    const g = Number(st.goal) || 1;
    const lv = leaveOn(d);
    return `<div class="cal-head ${d === today ? "today" : ""} ${lv ? "leave" : ""}"><div class="dname row" style="justify-content:center;gap:4px">${fmtDay(d)}<button class="icon-btn xs" data-act="leave-day" data-date="${d}" title="${lv ? esc(lv) + ", click to change" : "Mark as leave or a public holiday"}">${ic("cal", "sm")}</button></div>
      ${lv ? `<div class="pill leave-pill ellipsis">${esc(lv)}</div>` : ""}
      <div class="small num"><b>${h2(t.total)}</b> h</div>
      <div class="bar" style="height:5px;margin-top:4px"><span style="width:${Math.min(100, (t.billed / g) * 100)}%;background:var(--billed)"></span><span style="width:${Math.min(100, (t.non / g) * 100)}%;background:var(--nonbilled)"></span></div></div>`;
  }).join("");
  const cols = days.map((d) => {
    const blocks = layoutDay(entriesOn(d)).map(({ e, lane, lanes }) => {
      const top = ((toMin(e.start) - rs) / 60) * PPH, h = Math.max(14, ((toMin(e.end) - toMin(e.start)) / 60) * PPH - 2);
      const byProj = st.calColor !== "billable";
      return `<div class="blk ${byProj ? `pc ${e.billable ? "" : "nb"}` : e.billable ? "billed" : "nonbilled"}" data-id="${e.id}" title="${esc(`${e.start}-${e.end}  ${entryWO(e)} ${entryProjName(e)}\n${e.action}\n${e.response}  ${e.billable ? "Billed" : "Non-billed"}`)}"
        style="top:${top}px;height:${h}px;left:calc(${(lane * 100) / lanes}% + 3px);width:calc(${100 / lanes}% - 6px);right:auto;--pc:${entryCol(e)}">
        <div class="bt">${esc(e.action || entryProjName(e) || "Untitled")}</div>
        <div class="tm num">${e.start}-${e.end}</div>
        ${h > 40 ? `<div class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(entryProjName(e))} ${e.response || ""}</div>` : ""}
        <div class="rs"></div></div>`;
    }).join("");
    const ghosts = olEventsOn(d).map((ev) => {
      const t = olTimes(ev);
      const top = ((toMin(t.start) - rs) / 60) * PPH, h = Math.max(14, ((toMin(t.end) - toMin(t.start)) / 60) * PPH - 2);
      return `<div class="olblk ${OLSEL.has(ev.key) ? "sel" : ""}" data-olkey="${esc(ev.key)}" title="${esc(`${t.start}-${t.end}  ${ev.subject}\nFrom Outlook, click to select it for logging`)}" style="top:${top}px;height:${h}px">${esc(ev.subject || "No subject")}</div>`;
    }).join("");
    const nowL = d === today && nowMin() >= rs && nowMin() <= re ? `<div class="now-line" style="top:${((nowMin() - rs) / 60) * PPH}px"></div>` : "";
    const off = !isWorkday(d);
    return `<div class="cal-col ${off ? "off" : ""} ${leaveOn(d) ? "leave" : ""}" data-date="${d}" style="height:${H}px">${lines}${off ? "" : band(rs, Math.min(ds, re)) + band(Math.max(de, rs), re)}${ghosts}${blocks}${nowL}</div>`;
  }).join("");
  const label = `${fmtDay(days[0])} to ${fmtDay(days[n - 1])}`;
  return `<div class="page-head"><div><h1>Calendar</h1></div><span class="tip" title="Drag across an empty spot to add time. Drag a block to move it, or drag its bottom edge to change its length. Click a block to edit it. Dashed blocks are your Outlook meetings, click them to select and log them.">${ic("info", "sm")}</span><div class="spacer"></div>
    <div class="seg" title="How to colour your time blocks">${[["project", "By Project"], ["billable", "By Billable"]].map(([k, l]) => `<button data-act="cal-color" data-v="${k}" class="${(st.calColor || "project") === k ? "on" : ""}">${l}</button>`).join("")}</div>
    ${st.calColor === "billable" ? `<span class="row small"><span class="dot" style="background:var(--billed)"></span>Billed <span class="dot" style="background:var(--nonbilled);margin-left:8px"></span>Non-billed</span>`
      : `<span class="row small"><span class="leg-nb"></span>Striped = non-billed</span>`}
    ${st.outlook === "on" || olOn() ? syncBtnHTML() : ""}</div>
  <section class="card">
    <div class="card-head row wrap">
      <button class="icon-btn" data-act="cal-prev" title="Previous week">${ic("chevL")}</button>
      <button class="btn sm" data-act="cal-today">Today</button>
      <button class="icon-btn" data-act="cal-next" title="Next week">${ic("chevR")}</button>
      <h2 style="margin-left:6px">${label}</h2><span class="spacer"></span>
      <span class="small">Week total <b class="num">${h2(ws.total)} h</b></span>
    </div>
    <div class="cal-scroll" style="max-height:calc(100vh - 250px);overflow:auto">
      <div class="cal" style="grid-template-columns:56px repeat(${n},minmax(110px,1fr))">
        <div class="cal-head" style="border-left:0"></div>${heads}
        <div style="position:relative;height:${H}px">${hoursLabels}</div>${cols}
      </div>
    </div>
  </section>`;
}
function mountCalendar(root) {
  const cal = $(".cal", root);
  const scroller = $(".cal-scroll", root);
  const days = $$(".cal-col", root).map((c) => c.dataset.date);
  const [rs] = calRange(days);
  if (S.settings.showOffHours) scroller.scrollTop = Math.max(0, ((toMin(S.settings.dayStart) - 60 - rs) / 60) * PPH);
  const snap = (m) => Math.round(m / 15) * 15;
  const colAt = (x) => $$(".cal-col", cal).find((c) => { const r = c.getBoundingClientRect(); return x >= r.left && x < r.right; });

  cal.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    const og = ev.target.closest(".olblk");
    if (og) { toggleOlSel(og.dataset.olkey); og.classList.toggle("sel", OLSEL.has(og.dataset.olkey)); return; }
    const col = ev.target.closest(".cal-col");
    if (!col) return;
    const blk = ev.target.closest(".blk");
    ev.preventDefault();
    const sx = ev.clientX, sy = ev.clientY;
    let moved = false;
    let onMove, onUp;
    if (blk) {
      const e = S.entries.find((x) => x.id === blk.dataset.id);
      const resize = ev.target.classList.contains("rs");
      const s0 = toMin(e.start), e0 = toMin(e.end), dur = e0 - s0;
      const origRect = col.getBoundingClientRect();
      let ns = s0, ne = e0, nd = e.date;
      onMove = (m) => {
        if (!moved && Math.abs(m.clientX - sx) + Math.abs(m.clientY - sy) < 4) return;
        moved = true;
        blk.classList.add("dragging");
        const dm = snap(((m.clientY - sy) / PPH) * 60);
        if (resize) {
          ne = Math.max(s0 + 15, Math.min(1439, e0 + dm));
          blk.style.height = ((ne - s0) / 60) * PPH - 2 + "px";
        } else {
          ns = Math.max(0, Math.min(1439 - dur, s0 + dm)); ne = ns + dur;
          const tc = colAt(m.clientX) || col;
          nd = tc.dataset.date;
          blk.style.transform = `translate(${tc.getBoundingClientRect().left - origRect.left}px, ${((ns - s0) / 60) * PPH}px)`;
        }
        const tm = blk.querySelector(".tm");
        if (tm) tm.textContent = `${fromMin(ns)}-${fromMin(ne)}`;
      };
      onUp = () => {
        if (!moved) return editEntry(e.id);
        if (e.date !== nd || e.start !== fromMin(ns) || e.end !== fromMin(ne)) {
          Object.assign(e, { date: nd, start: fromMin(ns), end: fromMin(ne) });
          if (e.exportedAt) e.editedAfterExport = true;
          save("entries");
        }
        refresh();
      };
    } else {
      const rect = col.getBoundingClientRect();
      const y2m = (y) => Math.max(0, Math.min(1439, rs + ((y - rect.top) / PPH) * 60));
      const m0 = Math.floor(y2m(sy) / 15) * 15;
      let m1 = m0 + 30;
      const ghost = document.createElement("div");
      ghost.className = "ghost-blk";
      const draw = () => { const a = Math.min(m0, m1), b = Math.max(m0, m1); ghost.style.top = ((a - rs) / 60) * PPH + "px"; ghost.style.height = ((b - a) / 60) * PPH + "px"; ghost.textContent = ""; ghost.innerHTML = `<div class="small num" style="padding:3px 6px;font-weight:700">${fromMin(a)}-${fromMin(b)}</div>`; };
      col.appendChild(ghost); draw();
      onMove = (m) => {
        if (!moved && Math.abs(m.clientY - sy) < 4) return;
        moved = true;
        m1 = snap(y2m(m.clientY));
        if (m1 === m0) m1 = m0 + 15;
        draw();
      };
      onUp = () => {
        ghost.remove();
        const a = Math.min(m0, m1), b = Math.max(m0, m1);
        newEntry({ date: col.dataset.date, start: fromMin(a), end: fromMin(b) });
      };
    }
    const up = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", up); onUp(); };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", up);
  });
}

/* ================= Projects ================= */
const PR = { q: "", archived: false };
function viewProjects() {
  const ws = weekStart(todayStr());
  const wk = {};
  entriesBetween(ws, addDays(ws, 6)).forEach((e) => (wk[e.projectId] = (wk[e.projectId] || 0) + hours(e)));
  const q = PR.q.toLowerCase();
  const list = S.projects.filter((p) => !p.oneOff && (PR.archived || !p.archived) && (!q || `${p.wo} ${p.name} ${p.site}`.toLowerCase().includes(q)))
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (wk[b.id] || 0) - (wk[a.id] || 0) || a.name.localeCompare(b.name));
  return `<div class="page-head"><div><h1>Projects</h1></div><div class="spacer"></div>
    <button class="btn" data-act="projects-copy" title="Copy your project list to send to someone">${ic("copy", "sm")}Copy List</button>
    <button class="btn" data-act="projects-import" title="Paste in a list of work orders">${ic("upload", "sm")}Import</button>
    <button class="btn primary" data-act="project-new">${ic("plus", "sm")}Add Project</button></div>
  ${oneOffCardHTML()}
  <section class="card">
    <div class="card-head row wrap"><div class="search"><span>${ic("search", "sm")}</span><input class="input" data-pr="q" value="${esc(PR.q)}" placeholder="Search"></div>
      <label class="row small" style="gap:6px">Show archived ${toggleHTML(PR.archived, 'data-act="pr-archived"')}</label></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Work Order</th><th>Project</th><th>Default Code</th><th>Billable</th><th class="r">This Week</th><th></th></tr></thead>
    <tbody>${list.length ? list.map((p) => `<tr class="clickable" data-proj="${p.id}" style="${p.archived ? "opacity:.55" : ""}">
      <td class="num"><b>${esc(p.wo)}</b></td><td><div class="row" style="gap:10px;align-items:flex-start"><span class="pbar" style="--pc:${pcol(p)}"></span><div style="min-width:0">${esc(p.name)}${p.site ? `<div class="small muted">${esc(p.site)}</div>` : ""}</div></div></td>
      <td>${p.defaultResponse ? `<span class="pill code">${p.defaultResponse}</span>` : ""}</td>
      <td>${p.defaultBillable ?? true ? '<span class="pill billed">Yes</span>' : '<span class="pill nonbilled">No</span>'}</td>
      <td class="num r">${wk[p.id] ? h2(wk[p.id]) : ""}</td>
      <td class="nowrap r"><button class="icon-btn pin-btn ${p.pinned ? "on" : "hover-only"}" data-act="proj-pin" data-id="${p.id}" title="${p.pinned ? "Unpin" : "Pin to the top of project lists"}">${ic("star", "sm")}</button><button class="icon-btn" data-act="project-timer" data-id="${p.id}" title="Start a timer on this project">${ic("play", "sm")}</button>
        <button class="icon-btn hover-only" data-act="project-archive" data-id="${p.id}" title="${p.archived ? "Restore" : "Archive"}">${ic("archive", "sm")}</button></td></tr>`).join("")
      : `<tr><td colspan="6"><div class="empty">${S.projects.length ? "No projects found." : `No projects yet. Click <b>Add Project</b> to add your first work order, or <b>Import</b> to paste in a list.`}</div></td></tr>`}</tbody></table></div>
  </section>`;
}
function projectModal(p) {
  const isNew = !p;
  p = p || { id: uid(), wo: "", name: "", site: "", defaultResponse: "", defaultBillable: S.settings.defaultBillable, archived: false, color: nextProjectColour() };
  const used = S.entries.some((e) => e.projectId === p.id);
  openModal(`<form data-form="project"><div class="modal-head"><h2>${isNew ? "Add Project" : "Edit Project"}</h2><span class="spacer"></span><button type="button" class="icon-btn" data-close>${ic("x")}</button></div>
    <div class="modal-body"><div class="form-grid">
      <label class="field">Work Order<input class="input num" name="wo" value="${esc(p.wo)}" required placeholder="e.g. 5990007" inputmode="numeric" title="Needs to match the work order in ECRI-AIMS"></label>
      <label class="field">Project Name<input class="input" name="name" value="${esc(p.name)}" required placeholder="e.g. RBWH ieMR"></label>
      <label class="field full">Notes<input class="input" name="site" value="${esc(p.site)}" placeholder="Optional"></label>
      <div class="field full"><span>Colour</span><div class="cswatches" role="radiogroup" aria-label="Project colour">${PCOLOURS.map((c) => `<button type="button" class="cswatch ${(p.color || 0) === c.n ? "on" : ""}" role="radio" aria-checked="${(p.color || 0) === c.n}" data-colour="${c.n}" style="--pc:var(--p${c.n})" title="${c.name}"></button>`).join("")}</div></div>
      <label class="field">Default Code<select class="input" name="defaultResponse">${codeOptions(p.defaultResponse, { blank: "None" })}</select></label>
      <div class="row" style="gap:10px;align-self:end;padding-bottom:6px"><span class="small" style="font-weight:600;color:var(--text2)">Billable</span>${toggleHTML(p.defaultBillable ?? true, 'data-modal-toggle="b"')}</div>
    </div></div>
    <div class="modal-foot">${!isNew && !used ? `<button type="button" class="icon-btn danger-ic" data-del title="Delete">${ic("trash")}</button>` : ""}<span class="spacer"></span>
      <button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`, {
    onMount: (m) => {
      const f = m.querySelector("form");
      let b = p.defaultBillable ?? true;
      const tg = m.querySelector("[data-modal-toggle]");
      tg.onclick = () => { b = !b; tg.setAttribute("aria-checked", b); };
      let colour = p.color || 0;
      m.querySelectorAll("[data-colour]").forEach((sw) => (sw.onclick = () => {
        colour = Number(sw.dataset.colour);
        m.querySelectorAll("[data-colour]").forEach((x) => { x.classList.toggle("on", x === sw); x.setAttribute("aria-checked", x === sw); });
      }));
      m.querySelectorAll("[data-close]").forEach((x) => (x.onclick = closeModal));
      m.querySelector("[data-del]")?.addEventListener("click", () => { closeModal(); withUndo("Project deleted", ["projects"], () => { S.projects = S.projects.filter((x) => x.id !== p.id); }); });
      f.onsubmit = (ev) => {
        ev.preventDefault();
        if (!cleanWO(f.wo.value)) { f.wo.value = ""; return f.wo.reportValidity(); }
        Object.assign(p, { wo: cleanWO(f.wo.value), name: f.name.value.trim(), site: f.site.value.trim(), defaultResponse: f.defaultResponse.value, defaultBillable: b, color: colour });
        if (isNew) S.projects.push(p);
        // keep the WO snapshot on unexported entries in sync
        S.entries.forEach((e) => { if (e.projectId === p.id && !e.exportedAt) { e.wo = p.wo; e.projectName = p.name; } });
        save("projects", "entries"); closeModal(); refresh(); toast("Saved");
      };
    },
  });
}

/* ================= Response codes ================= */
const CD = { q: "", filter: "enabled" };
function viewCodes() {
  const q = CD.q.toLowerCase();
  const isObs = (c) => /^(OBS|DNU)\b/.test(c.name);
  const list = window.EA_CODES.filter((c) => (CD.filter !== "enabled" || S.codes[c.code]) && (!q || `${c.code} ${c.name}`.toLowerCase().includes(q)));
  const n = enabledCodes().length;
  return `<div class="page-head"><div><h1>Response Codes</h1><p>Turn on the codes you use. Only the ones turned on show in the drop downs.</p></div><div class="spacer"></div>
    <button class="btn" data-act="codes-reset">Reset to Defaults</button></div>
  <section class="card">
    <div class="card-head row wrap">
      <div class="seg">${[["enabled", `Turned on (${n})`], ["all", `All (${window.EA_CODES.length})`]].map(([k, l]) => `<button data-act="cd-filter" data-v="${k}" class="${CD.filter === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <div class="search"><span>${ic("search", "sm")}</span><input class="input" data-cd="q" value="${esc(CD.q)}" placeholder="Search"></div>
    </div>
    <div>${list.length ? list.map((c) => `<div class="code-row ${S.codes[c.code] ? "" : "disabled-code"}">
      <span class="c">${c.code}</span><span style="flex:1;min-width:0">${esc(titleCase(c.name))}</span>
      ${c.status !== "P" || isObs(c) ? '<span class="pill" title="Not used in EA any more">Not in use</span>' : ""}
      ${toggleHTML(!!S.codes[c.code], `data-act="code-toggle" data-code="${c.code}" aria-label="Turn on ${c.code}"`)}</div>`).join("")
      : `<div class="empty">${CD.filter === "enabled" ? "No codes turned on yet." : "No codes found."}</div>`}</div>
  </section>`;
}

/* ================= Settings ================= */
function viewSettings() {
  const st = S.settings;
  const fsOK = "showDirectoryPicker" in window;
  const sw = (dark) => THEMES.filter((t) => t.dark === dark).map((t) => `<button class="swatch ${st.theme === t.id ? "on" : ""}" data-act="theme-pick" data-v="${t.id}" style="background:${t.chips[0]};color:${t.dark ? "#eee" : "#222"}">
      <span class="chips">${t.chips.map((c) => `<span style="background:${c}"></span>`).join("")}</span>${t.name}</button>`).join("");
  const sumT = (Number(st.billedTarget) || 0) + (Number(st.nonBilledTarget) || 0);
  const opt = (label, on, attrs, tipText) => `<div class="set-row"><div class="lbl">${label}${tipText ? ` <span class="tip" title="${esc(tipText)}">${ic("info", "sm")}</span>` : ""}</div>${toggleHTML(on, attrs)}</div>`;
  return `<div class="page-head"><div><h1>Settings</h1><p>Changes save automatically.</p></div></div>
  <div class="grid settings">
    <section class="card card-pad stack" style="gap:12px">
      <h2>Your Details</h2>
      <label class="field">Name <span class="help">First name Surname, as it appears in ECRI-AIMS</span><input class="input" data-setting="name" value="${esc(st.name)}" placeholder="e.g. Jane Citizen"></label>
      <label class="field">Employee Number<input class="input num" data-setting="empCode" value="${esc(st.empCode)}" placeholder="e.g. 642" inputmode="numeric"></label>
      <label class="field">ECRI-AIMS Tools Link <span class="help">Optional, adds an open button after you export</span><input class="input" data-setting="aimsUrl" value="${esc(st.aimsUrl || "")}" placeholder="https://" inputmode="url"></label>
    </section>

    <section class="card card-pad stack" style="gap:12px">
      <h2>Work Day</h2>
      <div class="form-grid">
        <label class="field">Start<input class="input" type="time" data-setting="dayStart" value="${st.dayStart}"></label>
        <label class="field">Finish<input class="input" type="time" data-setting="dayEnd" value="${st.dayEnd}"></label>
        <label class="field">Billed Hours Goal<input class="input num" type="number" step="0.1" min="0" data-setting="billedTarget" value="${st.billedTarget}"></label>
        <label class="field">Non-billed Hours Goal<input class="input num" type="number" step="0.1" min="0" data-setting="nonBilledTarget" value="${st.nonBilledTarget}"></label>
        <label class="field">Daily Goal<input class="input num" type="number" step="0.1" min="0" data-setting="goal" value="${st.goal}"></label>
      </div>
      ${Math.abs(sumT - Number(st.goal)) > 0.01 ? `<div class="small" style="color:var(--accent)">Note: your billed and non-billed goals add up to ${h2(sumT)} h, not ${h2(st.goal)} h.</div>` : ""}
    </section>

    ${leaveSettingsHTML()}

    <section class="card card-pad">
      <h2 style="margin-bottom:4px">Options</h2>
      ${opt("Start with Windows", !!st.startWithWindows, 'data-act="startup-toggle"', "Opens the app when you sign in to Windows. You will be shown a couple of quick steps to set it up.")}
      ${opt("Show my time in Outlook", st.outlook === "on", 'data-act="outlook-toggle"', "Keeps a My Logged Time calendar in Outlook up to date in the background. It only shows what you log in this app, you still need to export it into BNA. No reminders and nothing is sent to anyone.")}
      ${opt("Bring in my Outlook meetings", olOn(), 'data-act="set-toggle" data-k="olImport"', "Shows your Outlook meetings so you can select them and log them as time. Needs the Outlook sync set up.")}
      ${olOn() ? `<div class="set-row"><div class="lbl">Calendars to bring in</div><button class="btn sm" data-act="ol-cals">Choose</button></div>` : ""}
      ${st.outlook === "on" || olOn() ? `<div class="set-row"><div class="lbl">Sync status <span class="tip" title="Checks each part of the Outlook sync and tells you what is missing.">${ic("info", "sm")}</span></div><button class="btn sm" data-act="ol-status">Check</button></div>` : ""}
      ${st.outlook === "on" || olOn() ? `<div class="set-row"><div class="lbl">Sync with Outlook now <span class="tip" title="Updates the My Logged Time calendar and brings in your latest meetings straight away, instead of waiting for the next automatic sync. Outlook needs to be open.">${ic("info", "sm")}</span></div>${syncBtnHTML()}</div>` : ""}
      <div class="set-row"><div class="lbl">Taskbar icon <span class="tip" title="Adds a Barely Tracking Stuff icon to your desktop and Start menu that you can pin to the taskbar.">${ic("info", "sm")}</span></div><button class="btn sm" data-act="icon-setup">Set Up</button></div>
      ${st.outlook === "on" ? `<div class="set-row"><div class="lbl">Find my time in Outlook</div><button class="btn sm" data-act="outlook-guide">Show Me</button></div>` : ""}
      ${opt("Show weekends and after hours", st.showOffHours, 'data-act="set-toggle" data-k="showOffHours"', "Shows all 7 days and the full 24 hours on the calendar.")}
      ${opt("Pop out the timer when I start it", st.popOnStart, 'data-act="set-toggle" data-k="popOnStart"', "Opens the small floating timer that stays on top of your other windows each time you start a timer. Needs Edge or Chrome.")}
      ${opt("Keep a copy of each export", st.saveHistory, 'data-act="set-toggle" data-k="saveHistory"', "Keeps a history of your exports so you can download them again later.")}
      ${opt("New time is billable", st.defaultBillable, 'data-act="set-toggle" data-k="defaultBillable"', "Projects can override this.")}
    </section>

    <section class="card card-pad stack" style="gap:10px">
      <h2>Colour Scheme</h2>
      <div class="swatches">${sw(false)}</div>
      <div class="swatches">${sw(true)}</div>
    </section>

    <section class="card card-pad stack" style="gap:10px">
      <div class="row"><h2>Backup</h2><span class="tip" title="Pick a folder in your OneDrive and the app keeps a backup of everything there. If you change PCs, pick the same folder to get it all back.">${ic("info", "sm")}</span></div>
      ${fsOK ? (folderHandle
        ? `<div class="row wrap"><span class="pill ok">${ic("folder", "sm")}${esc(folderHandle.name)}</span><span class="spacer"></span><button class="btn sm" data-act="folder-pick">Change</button><button class="btn sm ghost" data-act="folder-forget">Remove</button></div>`
        : `<button class="btn primary" style="align-self:flex-start" data-act="folder-pick">${ic("folder", "sm")}Choose OneDrive Folder</button>`)
        : `<div class="small muted">Folder backups need Edge or Chrome.</div>`}
      <div class="row wrap"><button class="btn sm" data-act="backup-now">${ic("download", "sm")}${folderHandle ? "Back Up Now" : "Download Backup"}</button>
        <button class="btn sm" data-act="backup-restore">${ic("upload", "sm")}Restore</button></div>
    </section>

    <section class="card" style="grid-column:1/-1">
      <details>
        <summary class="card-head" style="cursor:pointer;border-bottom:0"><h2>Export History</h2><span class="pill">${S.exports.length}</span></summary>
        ${S.exports.length ? `<div class="tbl-wrap" style="border-top:1px solid var(--outline)"><table class="tbl"><thead><tr><th>Exported</th><th>Dates</th><th class="r">Rows</th><th class="r">Hours</th><th></th></tr></thead><tbody>
          ${[...S.exports].reverse().map((x) => `<tr><td class="nowrap">${new Date(x.ts).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })}</td><td class="num nowrap">${fmtAU(x.from)} to ${fmtAU(x.to)}</td><td class="num r">${x.count}</td><td class="num r">${h2(x.hours)}</td>
            <td class="nowrap r">${x.rows ? `<button class="icon-btn" data-act="history-copy" data-id="${x.id}" title="Copy rows">${ic("copy", "sm")}</button><button class="icon-btn" data-act="history-dl" data-id="${x.id}" title="Download">${ic("download", "sm")}</button>` : ""}</td></tr>`).join("")}
        </tbody></table></div>
        <div class="card-pad"><button class="btn sm ghost danger" data-act="history-clear">Clear History</button></div>` : `<div class="empty" style="padding:16px">No exports yet.</div>`}
      </details>
    </section>

    <section class="card" style="grid-column:1/-1">
      <details>
        <summary class="card-head" style="cursor:pointer;border-bottom:0"><h2>Advanced</h2></summary>
        <div class="card-pad stack" style="gap:12px;border-top:1px solid var(--outline)">
          <div class="form-grid">
            <label class="field">Round Hours<select class="input" data-setting="roundTo">
              ${[[0, "No rounding"], [0.1, "Nearest 0.1 h (6 min)"], [0.25, "Nearest 0.25 h (15 min)"], [0.5, "Nearest 0.5 h"]].map(([v, l]) => `<option value="${v}" ${Number(st.roundTo) === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
            <label class="field">Default Rate<input class="input num" type="number" step="0.1" min="0" data-setting="defaultRate" value="${st.defaultRate}"></label>
          </div>
          ${folderHandle ? opt("Back up automatically", st.autoBackup, 'data-act="set-toggle" data-k="autoBackup"', "Saves the backup a few seconds after each change.") : ""}
          <div class="row wrap"><span class="small" style="font-weight:600;color:var(--text2)">Outlook</span>
            <button class="btn sm" data-act="outlook-setup">Outlook Sync Setup</button>
            <button class="btn sm" data-act="outlook-guide">Find It in Outlook</button>
            <button class="btn sm" data-act="outlook-remove" title="Copies a script that removes the background sync">Remove Outlook Sync</button>
            <button class="btn sm" data-act="outlook-open" title="For new Outlook or Outlook on the web, where the background sync does not work">Manual Update</button></div>
          <div class="row wrap"><button class="btn sm" data-act="onboarding">Run Setup Again</button><span class="spacer"></span><button class="btn sm danger" data-act="wipe">${ic("trash", "sm")}Delete All Data</button></div>
          <div class="small muted">Version ${APP_VERSION}. Your data is stored in this browser on this PC.</div>
        </div>
      </details>
    </section>
  </div>`;
}

/* ================= Import / copy projects ================= */
// Paste one per line, e.g. "5990007, BAU GENERIC" or "BAU GENERIC<tab>5990007" (straight from Excel works too)
function parseProjectLines(text) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const parts = raw.split(/\t|,/).map((s) => s.trim()).filter(Boolean);
    if (!parts.length) continue;
    const woIdx = parts.findIndex((p) => /^\d{4,}$/.test(cleanWO(p)));
    if (woIdx < 0) continue;
    const wo = cleanWO(parts[woIdx]);
    const name = parts.filter((_, i) => i !== woIdx).join(" ").trim() || `WO ${wo}`;
    out.push({ wo, name });
  }
  return out;
}
function openProjectImport() {
  openModal(`<form data-form="proj-import"><div class="modal-head"><h2>Import Projects</h2><span class="spacer"></span><button type="button" class="icon-btn" data-close>${ic("x")}</button></div>
    <div class="modal-body">
      <p class="small muted" style="margin:0">Paste one project per line with its work order number, e.g. <span class="mono">5990007, BAU GENERIC</span>. You can also copy two columns straight from Excel.</p>
      <textarea class="input mono" name="list" rows="8" placeholder="5990007, BAU GENERIC&#10;6002280, BTS ieMR"></textarea>
      <div class="small muted" data-preview>Nothing to import yet.</div>
    </div>
    <div class="modal-foot"><span class="spacer"></span><button type="button" class="btn" data-close>Cancel</button><button class="btn primary" disabled>Import</button></div></form>`, {
    onMount: (m) => {
      const f = m.querySelector("form"), go = f.querySelector("button.primary"), pv = m.querySelector("[data-preview]");
      m.querySelectorAll("[data-close]").forEach((b) => (b.onclick = closeModal));
      const have = new Set(S.projects.map((p) => `${p.wo}|${p.name.toLowerCase()}`));
      const fresh = () => {
        const seen = new Set(have);
        return parseProjectLines(f.list.value).filter((p) => { const k = `${p.wo}|${p.name.toLowerCase()}`; if (seen.has(k)) return false; seen.add(k); return true; });
      };
      f.list.oninput = () => { const n = fresh().length; go.disabled = !n; pv.textContent = n ? `${n} new ${n === 1 ? "project" : "projects"} found.` : "No new projects found yet. Each line needs a work order number."; };
      f.onsubmit = (ev) => {
        ev.preventDefault();
        const list = fresh();
        list.forEach((p) => S.projects.push({ id: uid(), wo: p.wo, name: p.name, site: "", defaultResponse: "", defaultBillable: S.settings.defaultBillable, archived: false, color: nextProjectColour() }));
        save("projects"); closeModal(); refresh();
        toast(`Imported ${list.length} ${list.length === 1 ? "project" : "projects"}`);
      };
    },
  });
}
async function copyProjectList() {
  const list = S.projects.filter((p) => !p.archived);
  if (!list.length) return toast("No projects to copy yet");
  if (await copyText(list.map((p) => `${p.wo}, ${p.name}`).join("\r\n"))) toast(`Copied ${list.length} projects, others can paste them into Projects, Import`);
}
