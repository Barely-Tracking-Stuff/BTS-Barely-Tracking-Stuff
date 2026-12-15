/* Export, Outlook, backup folder, floating timer, onboarding, event wiring, boot. */
"use strict";

/* ================= Export (ECRI-AIMS bulk upload) ================= */
// Matches the "Upload" tab of Bulk_Upload_v7.1.xlsx
const EXPORT_HEADERS = ["WorkOrder", "Hours", "Rate Multi", "Billable", "Response", "Action", "Done Date", "EMP Code", "EMP Name"];
const EX = { preset: "week", from: todayStr(), to: todayStr(), onlyNew: true, format: "xlsx" };

const doneDate = (e) => { const d = parseDate(e.date); const m = toMin(e.end); d.setHours(Math.floor(m / 60), m % 60, 0, 0); return d; };
const fmtDone = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const numIfDigits = (v) => (isDigits(v) ? Number(String(v).trim()) : String(v ?? "").trim());

function exportList() {
  const [from, to] = presetRange(EX.preset, EX);
  return entriesBetween(from, to).filter((e) => !EX.onlyNew || !e.exportedAt || e.editedAfterExport);
}
function exportRows(list) {
  const st = S.settings;
  return list.map((e) => [numIfDigits(entryWO(e)), hours(e), Number(e.rate ?? 1), e.billable ? "Yes" : "No", e.response || "",
    (e.action || "").replace(/\s+/g, " ").trim(), doneDate(e), numIfDigits(st.empCode), st.name.trim()]);
}
function exportIssues(list) {
  const out = [];
  if (!S.settings.name.trim()) out.push({ msg: "Your name is missing, please add it in Settings", fix: "settings" });
  if (!String(S.settings.empCode).trim()) out.push({ msg: "Your employee number is missing, please add it in Settings", fix: "settings" });
  for (const e of list) {
    const what = `${fmtDay(e.date)} ${e.start}`;
    if (!entryWO(e)) out.push({ msg: `${what} has no project`, id: e.id });
    if (!e.response) out.push({ msg: `${what} has no response code`, id: e.id });
    if (hours(e) <= 0) out.push({ msg: `${what} has 0 hours`, id: e.id });
    const len = (e.action || "").replace(/\s+/g, " ").trim().length;
    if (len > ACTION_MAX) out.push({ msg: `${what} action is ${len} characters, the limit is ${ACTION_MAX}`, id: e.id });
  }
  return out;
}
const csvCell = (v, sep) => { const s = v instanceof Date ? fmtDone(v) : String(v ?? ""); return sep === "," && /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s.replace(/[\t\n]/g, " "); };
const toDelimited = (rows, sep, header = true) => (header ? [EXPORT_HEADERS, ...rows] : rows).map((r) => r.map((v) => csvCell(v, sep)).join(sep)).join("\r\n");
function downloadBlob(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { const t = document.createElement("textarea"); t.value = text; document.body.appendChild(t); t.select(); const ok = document.execCommand("copy"); t.remove(); return ok; }
}
const buildXlsx = (rows) => MiniXLSX.build({ sheetName: "Upload", headers: EXPORT_HEADERS, rows, colWidths: [12, 8, 10, 9, 10, 55, 17, 10, 24] });

function openExport() {
  const list = exportList();
  const t = totals(list);
  const issues = exportIssues(list);
  const warns = overlapWarnings(list);
  const rows = exportRows(list);
  const presets = [["today", "Today"], ["week", "This week"], ["lastweek", "Last week"], ["fortnight", "Fortnight"], ["month", "This month"], ["custom", "Pick dates"]];
  openModal(`<div class="modal-head"><h2>Export</h2><span class="spacer"></span><button class="icon-btn" data-x="close">${ic("x")}</button></div>
    <div class="modal-body">
      <div class="row wrap">
        <select class="input" data-x="preset" aria-label="Date range">${presets.map(([k, l]) => `<option value="${k}" ${EX.preset === k ? "selected" : ""}>${l}</option>`).join("")}</select>
        ${EX.preset === "custom" ? `<input type="date" class="input" data-x="from" value="${EX.from}"><span class="muted">to</span><input type="date" class="input" data-x="to" value="${EX.to}">` : ""}
        <label class="row small" style="gap:6px">Only new ${toggleHTML(EX.onlyNew, 'data-x="onlynew" title="Leave this on so you do not export the same time twice"')}</label>
      </div>
      <div class="export-sum"><span class="kpi sm">${list.length}</span> <span class="muted">${list.length === 1 ? "row" : "rows"}</span><span class="kpi sm" style="margin-left:16px">${h2(t.total)}</span> <span class="muted">hours</span></div>
      ${issues.length ? `<div class="stack" style="gap:4px"><b style="color:var(--danger)">Please fix these first:</b>${issues.slice(0, 6).map((i) => `<button class="btn sm ghost" style="justify-content:flex-start;color:var(--danger)" data-x="fix" data-id="${i.id || ""}" data-fix="${i.fix || ""}">${esc(i.msg)}</button>`).join("")}${issues.length > 6 ? `<span class="small muted">and ${issues.length - 6} more</span>` : ""}</div>` : ""}
      ${warns.length ? `<div class="warn-box stack" style="gap:4px"><b>${ic("info", "sm")}Please check, these overlap other time and could be billed twice:</b>${warns.slice(0, 6).map((i) => `<button class="btn sm ghost" style="justify-content:flex-start" data-x="fix" data-id="${i.id}">${esc(i.msg)}</button>`).join("")}${warns.length > 6 ? `<span class="small muted">and ${warns.length - 6} more</span>` : ""}<span class="small muted">You can still export if they are right.</span></div>` : ""}
      ${rows.length ? `<details><summary class="small muted" style="cursor:pointer">Preview and options</summary>
        <div class="row wrap" style="margin:10px 0">
          <label class="row small" style="gap:6px">File type <select class="input" data-x="fmt" style="height:28px">${[["xlsx", "Excel"], ["csv", "CSV"]].map(([k, l]) => `<option value="${k}" ${EX.format === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
          <label class="row small" style="gap:6px" title="Turn this on if ECRI-AIMS Tools needs the column headings">Copy with headings ${toggleHTML(!!S.settings.pasteHeader, 'data-x="hdr"')}</label>
        </div>
        <div style="overflow:auto;max-height:200px;border:1px solid var(--outline);border-radius:var(--r)"><table class="tbl" style="font-size:12px"><thead><tr>${EXPORT_HEADERS.map((h) => `<th>${h}</th>`).join("")}</tr></thead>
        <tbody>${rows.slice(0, 50).map((r) => `<tr>${r.map((v) => `<td class="${typeof v === "number" || v instanceof Date ? "num" : ""}" style="white-space:nowrap;max-width:220px;overflow:hidden;text-overflow:ellipsis">${esc(v instanceof Date ? fmtDone(v) : v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>`
        : `<div class="empty" style="padding:16px">Nothing to export for these dates.</div>`}
    </div>
    <div class="modal-foot"><button class="btn" data-x="copy" ${rows.length ? "" : "disabled"} title="Copies the rows without marking them as exported">${ic("copy", "sm")}Copy Only</button><span class="spacer"></span>
      <button class="btn" data-x="close">Cancel</button><button class="btn primary" data-x="go" title="Copies the rows so you can paste them into BNA, saves an Excel copy and marks them as exported" ${rows.length && !issues.length ? "" : "disabled"}>${ic("copy", "sm")}Copy and Export</button></div>`, {
    onMount: (m) => {
      m.addEventListener("click", async (ev) => {
        const b = ev.target.closest("[data-x]");
        if (!b || b.tagName === "SELECT" || b.tagName === "INPUT") return;
        const x = b.dataset.x;
        if (x === "close") closeModal();
        else if (x === "onlynew") { EX.onlyNew = !EX.onlyNew; openExport(); }
        else if (x === "fix") { closeModal(); if (b.dataset.fix === "settings") location.hash = "#/settings"; else editEntry(b.dataset.id); }
        else if (x === "copy") { const batches = pasteBatches(rows); const copied = await copyText(batches[0]); aimsPopup({ count: rows.length, hours: t.total, copied, batches, exported: false }); }
        else if (x === "hdr") { S.settings.pasteHeader = !S.settings.pasteHeader; save("settings"); openExport(); }
        else if (x === "go") doExport(list, rows);
      });
      m.addEventListener("change", (ev) => {
        const x = ev.target.dataset.x;
        if (x === "from" || x === "to") EX[x] = ev.target.value;
        else if (x === "preset") EX.preset = ev.target.value;
        else if (x === "fmt") EX.format = ev.target.value;
        else return;
        openExport();
      });
    },
  });
}

async function doExport(list, rows) {
  const st = S.settings;
  const dates = list.map((e) => e.date).sort();
  const from = dates[0], to = dates[dates.length - 1];
  const stamp = new Date();
  const base = `BTS_Upload_${String(st.empCode).trim() || "emp"}_${from}_to_${to}`;
  const filename = `${base}.${EX.format}`;
  const batches = pasteBatches(rows);
  const copied = await copyText(batches[0]); // copy first, while the click still counts as a user action
  toast(copied ? (batches.length > 1 ? `First ${BULK_MAX} rows copied, paste them into BNA` : "Copied to your clipboard, paste it into BNA") : "Could not copy, use Copy Again in the next window");
  const blob = EX.format === "xlsx" ? buildXlsx(rows) : new Blob(["\ufeff" + toDelimited(rows, ",")], { type: "text/csv" });
  downloadBlob(blob, filename);

  const ts = stamp.getTime();
  list.forEach((e) => { e.exportedAt = ts; e.editedAfterExport = false; });
  const t = totals(list);
  if (st.saveHistory) {
    S.exports.push({ id: uid(), ts, from, to, count: list.length, hours: t.total, filename,
      rows: rows.map((r) => r.map((v) => (v instanceof Date ? { d: v.getTime() } : v))) });
    if (S.exports.length > 200) S.exports = S.exports.slice(-200);
  }
  save("entries", "exports");

  let folderMsg = "";
  if (folderHandle) {
    try {
      if (await ensurePerm(true)) {
        if (st.saveHistory) await writeFile(["exports", filename], blob);
        await writeFile(["BTS-Tracker-history.json"], backupJSON());
        folderMsg = `Your backup folder has been updated too.`;
      } else folderMsg = "Note: the backup folder was not allowed, so it was not updated this time.";
    } catch (err) { folderMsg = `Note: could not save to the backup folder (${esc(err.message)}).`; }
  }
  refresh();
  aimsPopup({ count: list.length, hours: t.total, filename, copied, batches, folderMsg });
}
const safeUrl = (u) => (/^https?:\/\//i.test(String(u || "").trim()) ? String(u).trim() : "");
// Bulk Labour Insertion in ECRI-AIMS takes a maximum of 100 rows each time
const BULK_MAX = 100;
const pasteBatches = (rows) => {
  const out = [];
  for (let i = 0; i < rows.length; i += BULK_MAX) out.push(toDelimited(rows.slice(i, i + BULK_MAX), "\t", !!S.settings.pasteHeader));
  return out.length ? out : [""];
};
function aimsPopup({ count, hours, filename, copied, batches, folderMsg, exported = true }) {
  const st = S.settings;
  const url = safeUrl(st.aimsUrl);
  const many = batches.length > 1;
  const done = new Set(copied ? [0] : []);
  const render = () => {
    const batchBtns = batches.map((_, i) => {
      const a = i * BULK_MAX + 1, z = Math.min(count, (i + 1) * BULK_MAX);
      return `<button class="btn sm ${done.has(i) ? "" : "primary"}" data-x="batch" data-i="${i}">${done.has(i) ? ic("check", "sm") : ic("copy", "sm")}Batch ${i + 1} (rows ${a} to ${z})</button>`;
    }).join("");
    return `<div class="modal-head"><h2>Paste It Into BNA</h2><span class="spacer"></span><span class="pill ok">${ic("check", "sm")}${count} rows, ${h2(hours)} h</span></div>
    <div class="modal-body">
      ${copied ? `<div class="copied-banner"><span class="status-ic ok">${ic("check", "sm")}</span><div><b>${many ? `The first ${BULK_MAX} rows are copied to your clipboard.` : "Your time is copied to your clipboard."}</b>
          <div class="small">You can paste it straight into Bulk Labour Insertion in BNA. If you have not done it before, follow the steps below.</div></div></div>`
        : `<div class="copied-banner bad"><span class="status-ic bad">${ic("x", "sm")}</span><div><b>The rows could not be copied automatically.</b><div class="small">Please click ${many ? "<b>Batch 1</b>" : "<b>Copy Again</b>"} below, then paste it into BNA.</div></div></div>`}
      ${many ? `<div class="callout">Bulk Labour Insertion only takes ${BULK_MAX} rows at a time, so these go in ${batches.length} batches. ${copied ? "Batch 1 is already copied." : "Click Batch 1 to copy it."}
        <div class="row wrap" style="margin-top:8px">${batchBtns}</div></div>` : ""}
      <ol class="steps aims-steps">
        <li>Open <b>BNA</b> and go to <b>Utilities</b>.</li>
        <li>Click <b>ECRIAims Tools</b>.<img src="img/ecri-tools.png" alt="ECRIAims Tools button" width="132" height="26"></li>
        <li>Click <b>Bulk Labour Insertion</b>.<img src="img/bulk-labour.png" alt="Bulk Labour Insertion button" width="170" height="33"></li>
        <li>Untick the first option and tick <b>Update action multi rate</b>. Leave the rest as they are.<img src="img/bulk-options.png" alt="Options with the first unticked and Update action multi rate ticked" width="420" height="138"></li>
        <li>Right click in the white box below the options and click <b>Paste</b> (or click in the box and press <b class="nowrap">Ctrl + V</b>).</li>
        <li>At the very bottom, click <b>Update Live Database</b>.<img src="img/update-live.png" alt="Update Live Database button" width="155" height="30"></li>
      </ol>
      ${many ? `<div class="small muted">Note: for the next batch, copy it above, click <b>Clear the List</b> if the old rows are still showing, then repeat steps 5 and 6.</div>` : ""}
      <div class="small muted">${exported ? "A copy has also been saved to your Downloads." : "Note: these rows have not been marked as exported."}${folderMsg ? ` ${folderMsg}` : ""}</div>
    </div>
    <div class="modal-foot">${many ? "" : `<button class="btn" data-x="copy">${ic("copy", "sm")}Copy Again</button>`}<span class="spacer"></span>
      ${url ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Open ECRI-AIMS Tools</a>` : ""}
      <button class="btn primary" data-x="ok">Done</button></div>`;
  };
  const m = openModal(render(), { wide: true });
  m.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-x]");
    if (!b) return;
    const x = b.dataset.x;
    if (x === "ok") closeModal();
    else if (x === "copy") { if (await copyText(batches[0])) toast(`Copied ${count} rows`); else toast("Could not copy, please try again"); }
    else if (x === "batch") {
      const i = Number(b.dataset.i);
      if (await copyText(batches[i])) { done.add(i); m.innerHTML = render(); toast(`Batch ${i + 1} copied`); }
      else toast("Could not copy, please try again");
    }
  });
}
function historyRows(x) { return x.rows.map((r) => r.map((v) => (v && typeof v === "object" && "d" in v ? new Date(v.d) : v))); }

/* ================= Outlook calendar ================= */
const icsEsc = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsDT = (date, hm) => `${date.replace(/-/g, "")}T${hm.replace(":", "")}00`;
function icsFold(line) {
  const out = [];
  let cur = "";
  for (const ch of line) {
    if (new TextEncoder().encode(cur + ch).length > 74) { out.push(cur); cur = " " + ch; } else cur += ch;
  }
  out.push(cur);
  return out.join("\r\n");
}
const olSubject = (e) => `${e.billable ? "●" : "○"} ${e.action || entryProjName(e) || "Tracked time"}`;
const olBody = (e) => `WO ${entryWO(e)} ${entryProjName(e)} | ${e.response ? codeLabel(e.response) : "No response code"} | ${e.billable ? "Billed" : "Non-billed"}, ${h2(hours(e))} h | Logged in Barely Tracking Stuff`;
function buildICS(list) {
  const now = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BTS//Barely Tracking Stuff//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:My Logged Time"];
  for (const e of list) {
    // No VALARM = no reminders. TRANSPARENT + FREE = doesn't block your availability.
    lines.push("BEGIN:VEVENT", `UID:${e.id}@bts-tracker`, `DTSTAMP:${now}`, `DTSTART:${icsDT(e.date, e.start)}`, `DTEND:${icsDT(e.date, e.end)}`,
      `SUMMARY:${icsEsc(olSubject(e))}`, `DESCRIPTION:${icsEsc(olBody(e))}`, `CATEGORIES:${e.billable ? CAT_BILLED : CAT_NON}`,
      "TRANSP:TRANSPARENT", "X-MICROSOFT-CDO-BUSYSTATUS:FREE", "X-MICROSOFT-CDO-ALLDAYEVENT:FALSE", "CLASS:PRIVATE", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(icsFold).join("\r\n");
}
const psq = (s) => "'" + String(s ?? "").replace(/[\r\n]+/g, " ").replace(/[’‘']/g, "''") + "'";
function buildPS1(list, from, to) {
  const items = list.map((e) => `  @{ Id=${psq(e.id)}; Start=${psq(e.date + " " + e.start)}; End=${psq(e.date + " " + e.end)}; Subject=${psq(olSubject(e))}; Body=${psq(olBody(e))}; Cat=${psq(e.billable ? CAT_BILLED : CAT_NON)} }`).join("\r\n");
  return `# Barely Tracking Stuff -> Outlook (classic) calendar
# Creates or updates a separate calendar called "My Logged Time" in your mailbox.
# Every block: no reminder, shown as Free, no attendees - nothing is sent and nobody is notified.
# Re-running updates the same blocks (no duplicates) and removes blocks you deleted in the tracker.
# Range: ${from} to ${to} - ${list.length} blocks. Generated ${new Date().toLocaleString("en-AU")}.
$ErrorActionPreference = 'Stop'
$calName    = 'My Logged Time'
$ci         = [Globalization.CultureInfo]::InvariantCulture
$fmt        = 'yyyy-MM-dd HH:mm'
$rangeStart = [datetime]::ParseExact('${from} 00:00', $fmt, $ci)
$rangeEnd   = [datetime]::ParseExact('${addDays(to, 1)} 00:00', $fmt, $ci)
$items = @(
${items}
)
$ol   = New-Object -ComObject Outlook.Application
$ns   = $ol.GetNamespace('MAPI')
$root = $ns.GetDefaultFolder(9)   # olFolderCalendar
$cal  = $null
foreach ($f in $root.Folders) { if ($f.Name -eq $calName) { $cal = $f; break } }
if (-not $cal) { $cal = $root.Folders.Add($calName, 9); Write-Host "Created calendar '$calName'." }
try {
  $have = @($ns.Categories | ForEach-Object { $_.Name })
  if ($have -notcontains 'Logged Billed')     { [void]$ns.Categories.Add('Logged Billed', 2) }      # orange
  if ($have -notcontains 'Logged Non-billed') { [void]$ns.Categories.Add('Logged Non-billed', 4) }  # yellow
} catch { }
$existing = @{}
foreach ($a in @($cal.Items)) { if ($a.BillingInformation -like 'bts:*') { $existing[$a.BillingInformation] = $a } }
$keep = @{}; $added = 0; $updated = 0
foreach ($e in $items) {
  $key = 'bts:' + $e.Id
  $keep[$key] = $true
  if ($existing.ContainsKey($key)) { $a = $existing[$key]; $updated++ } else { $a = $cal.Items.Add(1); $added++ }
  $a.Subject            = $e.Subject
  $a.Start              = [datetime]::ParseExact($e.Start, $fmt, $ci)
  $a.End                = [datetime]::ParseExact($e.End, $fmt, $ci)
  $a.Body               = $e.Body
  $a.Categories         = $e.Cat
  $a.BusyStatus         = 0        # Free
  $a.ReminderSet        = $false   # no alerts
  $a.BillingInformation = $key
  $a.Save()
}
$removed = 0
foreach ($k in @($existing.Keys)) {
  $a = $existing[$k]
  if (-not $keep.ContainsKey($k) -and $a.Start -ge $rangeStart -and $a.Start -lt $rangeEnd) { $a.Delete(); $removed++ }
}
Write-Host "Done. Added $added, updated $updated, removed $removed in '$calName'."
`;
}
const OL = { preset: "fortnight", from: todayStr(), to: todayStr(), tab: "ps" };
function openOutlook(from, to) {
  if (from) { OL.preset = "custom"; OL.from = from; OL.to = to; }
  const [f, t] = presetRange(OL.preset, OL);
  const list = entriesBetween(f, t);
  const presets = [["week", "This week"], ["fortnight", "Fortnight"], ["month", "This month"], ["custom", "Pick dates"]];
  const realFrom = f;
  openModal(`<div class="modal-head"><h2>Send to Outlook</h2><span class="tip" title="Copies your logged time into a separate My Logged Time calendar in Outlook, so you can see it next to your meetings. The blocks have no reminders, show as Free and nothing is sent to anyone.">${ic("info", "sm")}</span><span class="spacer"></span><button class="icon-btn" data-x="close">${ic("x")}</button></div>
    <div class="modal-body">
      <div class="row wrap">
        <select class="input" data-x="preset" aria-label="Date range">${presets.map(([k, l]) => `<option value="${k}" ${OL.preset === k ? "selected" : ""}>${l}</option>`).join("")}</select>
        ${OL.preset === "custom" ? `<input type="date" class="input" data-x="from" value="${OL.from}"><span class="muted">to</span><input type="date" class="input" data-x="to" value="${OL.to}">` : ""}
        <span class="small muted">${list.length} ${list.length === 1 ? "block" : "blocks"}</span></div>
      <div class="seg" style="align-self:flex-start"><button data-x="tab" data-v="ps" class="${OL.tab === "ps" ? "on" : ""}">Outlook (classic)</button><button data-x="tab" data-v="ics" class="${OL.tab === "ics" ? "on" : ""}">New Outlook or web</button></div>
      ${OL.tab === "ps" ? `<ol class="steps">
          <li>Click <b>Copy Script</b>.</li>
          <li>Open <b>Windows PowerShell</b> from the Start menu.</li>
          <li>Right click in the window to paste it, then press <b>Enter</b>.</li>
        </ol>
        <div class="small muted">Note: run it again any time to update the calendar, it will not create doubles.</div>`
      : `<ol class="steps">
          <li>Click <b>Download File</b>.</li>
          <li>In Outlook go to <b>Calendar</b>, <b>Add calendar</b>, then <b>Upload from file</b> and pick the file.</li>
        </ol>
        <div class="small muted">Note: delete the old calendar before you upload again, otherwise you will get doubles.</div>`}
    </div>
    <div class="modal-foot"><span class="spacer"></span><button class="btn" data-x="close">Close</button>
      ${OL.tab === "ps" ? `<button class="btn primary" data-x="copyps" ${list.length ? "" : "disabled"}>${ic("copy", "sm")}Copy Script</button>`
        : `<button class="btn primary" data-x="dlics" ${list.length ? "" : "disabled"}>${ic("download", "sm")}Download File</button>`}</div>`, {
    onMount: (m) => {
      m.addEventListener("click", async (ev) => {
        const b = ev.target.closest("[data-x]");
        if (!b || b.tagName === "SELECT" || b.tagName === "INPUT") return;
        const x = b.dataset.x;
        if (x === "close") closeModal();
        else if (x === "tab") { OL.tab = b.dataset.v; openOutlook(); }
        else if (x === "copyps") { if (await copyText(buildPS1(list, realFrom, t))) toast("Script copied, now paste it into PowerShell"); }
        else if (x === "dlics") downloadBlob(new Blob([buildICS(list)], { type: "text/calendar" }), `BTS-Tracked-Time_${realFrom}_to_${t}.ics`);
      });
      m.addEventListener("change", (ev) => {
        const x = ev.target.dataset.x;
        if (x === "from" || x === "to") OL[x] = ev.target.value;
        else if (x === "preset") OL.preset = ev.target.value;
        else return;
        openOutlook();
      });
    },
  });
}

/* ================= Backup folder (File System Access API) ================= */
async function ensurePerm(ask) {
  if (!folderHandle) return false;
  const o = { mode: "readwrite" };
  try {
    if ((await folderHandle.queryPermission(o)) === "granted") return true;
    if (!ask) return false;
    return (await folderHandle.requestPermission(o)) === "granted";
  } catch { return false; }
}
async function writeFile(parts, data) {
  let dir = folderHandle;
  for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
  const fh = await dir.getFileHandle(parts[parts.length - 1], { create: true });
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
}
function backupJSON() {
  return JSON.stringify({ app: "bts-tracker", version: APP_VERSION, savedAt: new Date().toISOString(),
    settings: S.settings, projects: S.projects, codes: S.codes, entries: S.entries, tasks: S.tasks, exports: S.exports, ...outlookPayload() }, null, 1);
}
let backupT = null;
function scheduleAutoBackup() {
  if (!folderHandle || (!S.settings.autoBackup && S.settings.outlook !== "on")) return;
  clearTimeout(backupT);
  backupT = setTimeout(async () => { if (await ensurePerm(false)) { try { await writeFile(["BTS-Tracker-history.json"], backupJSON()); } catch (e) { console.warn("Auto-backup failed", e); } } }, 3000);
}
async function pickFolder() {
  if (!("showDirectoryPicker" in window)) { toast("Folder backups need Edge or Chrome"); return false; }
  let h;
  try { h = await window.showDirectoryPicker({ id: "bts-tracker", mode: "readwrite", startIn: "documents" }); }
  catch { return false; }
  folderHandle = h;
  await DB.set("folderHandle", h);
  // Existing backup there? Offer to restore (e.g. new PC, or browser data cleared)
  try {
    const fh = await h.getFileHandle("BTS-Tracker-history.json");
    const data = JSON.parse(await (await fh.getFile()).text());
    if (data?.app === "bts-tracker" && (data.entries?.length || 0) > 0) {
      const ok = await confirmBox("Backup Found",
        `It has ${data.entries.length} entries, saved ${new Date(data.savedAt).toLocaleString("en-AU")}. Would you like to restore it? This replaces what is in the app now.`, "Restore");
      if (ok) { applyBackup(data); toast("Backup restored"); return true; }
    }
  } catch { /* no existing backup */ }
  try { await writeFile(["BTS-Tracker-history.json"], backupJSON()); hideFolderBanner(); toast(`Backing up to ${h.name}`); }
  catch (e) { toast("Could not save to that folder"); }
  refresh();
  return true;
}
function applyBackup(data) {
  for (const k of ["settings", "projects", "codes", "entries", "tasks", "exports"]) if (data[k] !== undefined) S[k] = data[k];
  S.settings = { ...DEFAULT_SETTINGS, ...S.settings, onboarded: true };
  save("settings", "projects", "codes", "entries", "tasks", "exports");
  applyTheme();
  refresh();
}
function restoreFromFile() {
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = ".json,application/json";
  inp.onchange = async () => {
    const file = inp.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data?.app !== "bts-tracker") throw new Error("Not a BTS tracker backup");
      if (await confirmBox("Restore Backup?", `${data.entries?.length || 0} entries from ${new Date(data.savedAt).toLocaleString("en-AU")}. This replaces everything in the app now.`, "Restore", true)) {
        applyBackup(data); toast("Backup restored");
      }
    } catch (e) { toast(`Could not read that file: ${e.message}`); }
  };
  inp.click();
}

/* ================= Floating mini timer (Document Picture-in-Picture) ================= */
let miniWin = null;
async function openMini() {
  if (miniWin) return;
  if (!("documentPictureInPicture" in window)) {
    openModal(`<div class="modal-head"><h2>Pop Out Timer</h2></div><div class="modal-body"><p style="margin:0">The pop out timer only works in <b>Microsoft Edge</b> or <b>Google Chrome</b>.</p></div>
      <div class="modal-foot"><span class="spacer"></span><button class="btn primary" onclick="closeModal()">OK</button></div>`);
    return;
  }
  try { miniWin = await documentPictureInPicture.requestWindow({ width: 560, height: 56 }); }
  catch (e) { toast("Could not open the pop out timer"); return; }
  const d = miniWin.document;
  const st = d.createElement("style");
  st.textContent = $("#app-css").textContent;
  d.head.appendChild(st);
  d.title = "BTS timer";
  d.body.className = "mini";
  applyTheme();
  bindDoc(d);
  renderMini();
  miniWin.addEventListener("pagehide", () => { miniWin = null; });
}
function renderMini() {
  if (!miniWin) return;
  miniWin.document.body.innerHTML = `<div class="mini-wrap ${S.timer.running ? "running" : ""}">${timerControlsHTML(true)}</div>`;
}

/* ================= Start with Windows ================= */
// A web page can't add itself to Windows startup, so this walks the user through it.
const isInstalled = () => ["standalone", "window-controls-overlay", "minimal-ui"].some((m) => matchMedia(`(display-mode: ${m})`).matches);
const isEdge = () => /Edg\//.test(navigator.userAgent);
function startupShortcut() {
  const href = location.href.split("#")[0];
  // microsoft-edge: makes sure it opens in Edge, where the data lives, even if another browser is the default
  const target = isEdge() && /^https?:$/.test(location.protocol) ? `microsoft-edge:${href}` : href;
  return new Blob([`[InternetShortcut]\r\nURL=${target}\r\nIconIndex=0\r\n`], { type: "application/octet-stream" });
}
function openStartup(on) {
  const installed = isInstalled();
  const edge = isEdge();
  const apps = edge ? "edge://apps" : "chrome://apps";
  const appSteps = `<li>Go to <b class="mono">${apps}</b> in ${edge ? "Edge" : "Chrome"}. <button class="btn sm" data-x="copyapps">${ic("copy", "sm")}Copy</button></li>
    <li>${edge ? `Click <b>More options</b> on <b>BTS Time</b> and ${on ? "tick" : "untick"} <b>Auto-start on device login</b>.` : `Right click <b>BTS Time</b> and ${on ? "tick" : "untick"} <b>Start app when you sign in</b>.`}</li>`;
  const shortcutSteps = on
    ? `<li>Click <b>Download Shortcut</b>.</li>
       <li>Press <b>Windows key + R</b>, type <b class="mono">shell:startup</b> and press Enter. <button class="btn sm" data-x="copyshell">${ic("copy", "sm")}Copy</button></li>
       <li>Move <b class="mono">BTS Time Tracker.url</b> from Downloads into that folder.</li>`
    : `<li>Press <b>Windows key + R</b>, type <b class="mono">shell:startup</b> and press Enter. <button class="btn sm" data-x="copyshell">${ic("copy", "sm")}Copy</button></li>
       <li>Delete <b class="mono">BTS Time Tracker.url</b> from that folder.</li>`;
  let body;
  if (installed) body = `<ol class="steps">${appSteps}</ol>`;
  else if (on) body = `<ol class="steps">${shortcutSteps}</ol>
      <div class="small muted">Note: if you have installed the app, use this instead: go to <span class="mono">${apps}</span> and turn on ${edge ? "<b>Auto-start on device login</b>" : "<b>Start app when you sign in</b>"} for BTS Time.</div>`;
  else body = `<ol class="steps">${shortcutSteps}</ol>
      <div class="small muted">Note: if you set it up in the installed app instead, go to <span class="mono">${apps}</span> and turn the auto start option off.</div>`;
  openModal(`<div class="modal-head"><h2>${on ? "Start with Windows" : "Stop Starting with Windows"}</h2><span class="spacer"></span><button class="icon-btn" data-x="close">${ic("x")}</button></div>
    <div class="modal-body">${body}</div>
    <div class="modal-foot"><span class="spacer"></span>${on && !installed ? `<button class="btn" data-x="dl">${ic("download", "sm")}Download Shortcut</button>` : ""}<button class="btn primary" data-x="close">Done</button></div>`, {
    onMount: (m) => {
      m.addEventListener("click", async (ev) => {
        const b = ev.target.closest("[data-x]");
        if (!b) return;
        const x = b.dataset.x;
        if (x === "close") closeModal();
        else if (x === "copyapps") { if (await copyText(apps)) toast(`Copied, paste it into the address bar`); }
        else if (x === "copyshell") { if (await copyText("shell:startup")) toast("Copied"); }
        else if (x === "dl") { downloadBlob(startupShortcut(), "BTS Time Tracker.url"); toast("Downloaded, now move it into the Startup folder"); }
      });
    },
  });
}

/* ================= Onboarding ================= */
const ONB = { step: 1 };
function openOnboarding(step = 1) {
  ONB.step = step;
  const st = S.settings;
  const fsOK = "showDirectoryPicker" in window;
  const dots = [1, 2, 3].map((n) => `<span class="dot" style="background:${n <= ONB.step ? "var(--primary)" : "var(--s3)"}"></span>`).join("");
  const folderBtn = (primary) => fsOK
    ? `<button class="btn ${primary ? "primary" : "sm"}" data-o="folder" style="align-self:flex-start">${ic("folder", "sm")}${folderHandle ? `${esc(folderHandle.name)} (change)` : "Choose Folder"}</button>`
    : `<div class="small muted">Note: backups need Edge or Chrome.</div>`;
  let body = "", foot = "";
  if (ONB.step === 1) {
    body = `<label class="field">Name <span class="help">First name Surname, as it appears in ECRI-AIMS</span><input class="input" name="name" value="${esc(st.name)}" placeholder="e.g. Jane Citizen" autofocus></label>
      <label class="field">Employee Number<input class="input num" name="empCode" value="${esc(st.empCode)}" placeholder="e.g. 642" inputmode="numeric"></label>
      <div class="form-grid"><label class="field">Start of Day<input class="input" type="time" name="dayStart" value="${st.dayStart}"></label><label class="field">End of Day<input class="input" type="time" name="dayEnd" value="${st.dayEnd}"></label></div>`;
    foot = `<button class="btn ghost" data-o="skip">Skip</button><span class="spacer"></span><button class="btn primary" data-o="next">Next</button>`;
  } else if (ONB.step === 2) {
    body = `<p style="margin:0">Pick a OneDrive folder to keep a backup of your time in. The Outlook calendar sync in the next step reads from here too.</p>
      <div class="small muted">If you change PCs, pick the same folder and everything comes back.</div>
      ${folderBtn(true)}`;
    foot = `<button class="btn ghost" data-o="back">Back</button><span class="spacer"></span><button class="btn ${folderHandle ? "primary" : ""}" data-o="next">${folderHandle ? "Next" : "Skip for Now"}</button>`;
  } else {
    if (ONB.ol === undefined) ONB.ol = true;
    if (ONB.icon === undefined) ONB.icon = !isInstalled();
    const needFolder = ONB.ol && !folderHandle;
    const can = (ONB.ol || ONB.icon) && !needFolder;
    const check = (key, on, label, tipText) => `<label class="row" style="gap:10px;cursor:pointer"><input type="checkbox" data-o="chk-${key}" ${on ? "checked" : ""} style="width:18px;height:18px">
      <span>${label}</span><span class="tip" title="${esc(tipText)}">${ic("info", "sm")}</span></label>`;
    body = ONB.downloaded
      ? `<p style="margin:0">Nearly there, just open the setup file and wait for <b>All done</b>.</p>
        <ol class="steps">${ONB.icon ? `<li>To pin the app to your taskbar, right click the new <b>Barely Tracking Stuff</b> icon on your desktop, click <b>Show more options</b>, then <b>Pin to taskbar</b>.</li>` : ""}
          ${ONB.ol ? `<li>Your logged time will show in the <b>My Logged Time</b> calendar in Outlook. <a href="#" data-o="guide" style="color:var(--primary)">How to find it</a></li>` : ""}</ol>`
      : `<p style="margin:0">Last step, pick what you would like and click <b>Download Setup</b>.</p>
        ${check("ol", ONB.ol, "Connect to Outlook", "Brings in your Outlook meetings so you can log them, and shows your logged time in a My Logged Time calendar. No reminders and nothing is sent to anyone. The calendar only shows what you log in this app, you still need to export it into BNA.")}
        ${check("icon", ONB.icon, "Add an icon I can pin to my taskbar", "Adds a Barely Tracking Stuff icon to your desktop and Start menu that opens the app in its own window.")}
        ${needFolder ? `<div class="small" style="color:var(--accent)">Note: the Outlook sync needs a backup folder, please choose one first.</div>${folderBtn(false)}` : ""}
        <ol class="steps">${SETUP_STEPS}</ol>`;
    foot = `<button class="btn ghost" data-o="back">Back</button><span class="spacer"></span>
      ${ONB.downloaded ? `<button class="btn primary" data-o="done">Finish</button>`
        : `<button class="btn" data-o="nool">Skip</button><button class="btn primary" data-o="olcopy" ${can ? "" : "disabled"}>${ic("download", "sm")}Download Setup</button>`}`;
  }
  openModal(`<div class="modal-head" data-locked><h2>${["", "Welcome", "Backup", "Finish Setup"][ONB.step]}</h2><span class="spacer"></span><span class="row" style="gap:4px">${dots}</span></div>
    <div class="modal-body">${body}</div><div class="modal-foot">${foot}</div>`, {
    dismissable: false,
    onMount: (m) => {
      m.addEventListener("click", async (ev) => {
        const b = ev.target.closest("[data-o]");
        if (!b) return;
        const o = b.dataset.o;
        const finish = (msg) => { S.settings.onboarded = true; save("settings"); closeModal(); refresh(); if (msg) toast(msg); if (!S.settings.tourDone) setTimeout(startTour, 400); };
        if (o === "next") {
          if (ONB.step === 1) ["name", "empCode", "dayStart", "dayEnd"].forEach((k) => { const el = m.querySelector(`[name="${k}"]`); if (el) S.settings[k] = el.value.trim(); });
          save("settings"); openOnboarding(ONB.step + 1);
        } else if (o === "back") openOnboarding(ONB.step - 1);
        else if (o === "folder") { await pickFolder(); openOnboarding(ONB.step); }
        else if (o === "chk-ol") { ONB.ol = !ONB.ol; openOnboarding(3); }
        else if (o === "chk-icon") { ONB.icon = !ONB.icon; openOnboarding(3); }
        else if (o === "guide") { ev.preventDefault(); S.settings.onboarded = true; save("settings"); refresh(); openOutlookGuide(); }
        else if (o === "olcopy") {
          S.settings.outlook = ONB.ol ? "on" : "off"; save("settings");
          if (ONB.ol) await backupNowQuiet();
          downloadSetup({ outlook: ONB.ol, icon: ONB.icon });
          ONB.downloaded = true; openOnboarding(3);
        } else if (o === "nool") { S.settings.outlook = "off"; finish("All set. You can set up Outlook and the taskbar icon later from Settings in the menu."); }
        else if (o === "skip") finish();
        else if (o === "done") finish("All set, start a timer at the top");
      });
    },
  });
}

/* ================= Event wiring ================= */
const ACT = {
  ...EXTRA_ACT,
  "app-reload": () => { if (S.timer.running) save("timer"); location.reload(); },
  "timer-start": () => startTimer(),
  "timer-stop": () => stopTimer(),
  "timer-discard": async () => { if (await confirmBox("Throw away this timer?", "The time will not be logged.", "Throw Away", true)) discardTimer(); },
  "timer-billable": (el) => { S.timer.billable = !S.timer.billable; el.setAttribute("aria-checked", S.timer.billable); save("timer"); renderMini(); },
  "mini-open": () => openMini(),
  "mini-close": () => miniWin && miniWin.close(),
  "entry-new": () => newEntry(),
  "entry-edit": (el) => editEntry(el.dataset.id),
  "entry-billable": (el) => { const e = S.entries.find((x) => x.id === el.dataset.id); e.billable = !e.billable; if (e.exportedAt) e.editedAfterExport = true; save("entries"); refresh(); },
  "entry-continue": (el) => { const e = S.entries.find((x) => x.id === el.dataset.id); startTimer({ action: e.action, projectId: e.projectId, response: e.response, billable: e.billable, taskId: null }); toast("Timer started"); },
  "entry-dup": (el) => { const e = S.entries.find((x) => x.id === el.dataset.id); const c = { ...e, id: uid(), exportedAt: null, editedAfterExport: false, createdAt: Date.now() }; S.entries.push(c); save("entries"); refresh(); editEntry(c.id); },
  "quick-start": (el) => {
    const p = proj(el.dataset.p);
    if (!p) return;
    const t = S.timer;
    if (t.running && t.projectId === p.id && (t.response || "") === el.dataset.c) return toast("That timer is already running");
    startTimer({ projectId: p.id, response: el.dataset.c, billable: el.dataset.b === "1", action: "", taskId: null });
    toast(`Timer started for ${p.name}`);
  },
  "tt-proj": (el) => { TT.proj = TT.proj === el.dataset.id ? "" : el.dataset.id; renderView(); },
  "wk-proj": (el) => { Object.assign(TT, { preset: "week", proj: el.dataset.id }); location.hash = "#/time"; },
  "tt-week": () => { Object.assign(TT, { preset: "week", proj: "" }); location.hash = "#/time"; },
  "cal-color": (el) => { S.settings.calColor = el.dataset.v; save("settings"); renderView(); },
  "gap-fill": (el) => newEntry({ date: todayStr(), start: fromMin(+el.dataset.s), end: fromMin(+el.dataset.e) }),
  "export-open": () => openExport(),
  "outlook-open": () => openOutlook(),
  "outlook-toggle": async () => {
    S.settings.outlook = S.settings.outlook === "on" ? "off" : "on";
    save("settings"); refresh();
    if (S.settings.outlook === "on") openOutlookSetup(); else openOutlookOff();
    backupNowQuiet(); // tells the background script straight away
  },
  "outlook-setup": () => openOutlookSetup(),
  "outlook-guide": () => openOutlookGuide(),
  "ol-toggle": (el) => { toggleOlSel(el.dataset.key); renderView(); },
  "ol-log": () => openLogMeetings([...OLSEL]),
  "ol-clear": () => { OLSEL.clear(); renderOlBar(); renderView(); },
  "ol-cals": () => openCalendarPicker(),
  "ol-sync": () => forceOutlookSync(),
  "ol-status": () => openSyncStatus(),
  "menu-toggle": () => toggleMenu(),
  tour: () => startTour(),
  "icon-setup": () => openIconSetup(),
  "outlook-remove": async () => { if (await copyText(buildOutlookRemove())) toast("Remove script copied, now paste it into PowerShell"); },
  "tt-preset": (el) => { TT.preset = el.dataset.v; if (TT.preset === "custom") { const ws = weekStart(todayStr()); TT.from ||= ws; TT.to ||= addDays(ws, 6); } renderView(); },
  "tt-unexported": () => { TT.unexported = !TT.unexported; renderView(); },
  "cal-prev": () => { CAL.week = addDays(CAL.week, -7); renderView(); },
  "cal-next": () => { CAL.week = addDays(CAL.week, 7); renderView(); },
  "cal-today": () => { CAL.week = weekStart(todayStr()); renderView(); },
  "project-new": () => projectModal(),
  "projects-import": () => openProjectImport(),
  "projects-copy": () => copyProjectList(),
  "project-timer": (el) => { const p = proj(el.dataset.id); const o = { projectId: p.id, action: "", taskId: null, billable: p.defaultBillable ?? S.settings.defaultBillable }; if (p.defaultResponse) o.response = p.defaultResponse; startTimer(o); toast(`Timer started for ${p.name}`); },
  "project-archive": (el) => { const p = proj(el.dataset.id); p.archived = !p.archived; save("projects"); refresh(); toast(p.archived ? "Archived" : "Restored"); },
  "pr-archived": () => { PR.archived = !PR.archived; renderView(); },
  "code-toggle": (el) => { const c = el.dataset.code; S.codes[c] = !S.codes[c]; save("codes"); renderView(); renderTimerBar(); renderMini(); },
  "cd-filter": (el) => { CD.filter = el.dataset.v; renderView(); },
  "codes-reset": async () => { if (await confirmBox("Reset Codes?", `This turns on just the default codes: ${window.EA_DEFAULT_ENABLED.join(", ")}.`, "Reset")) { resetCodes(); refresh(); } },
  "theme-pick": (el) => { S.settings.theme = el.dataset.v; save("settings"); applyTheme(); renderView(); },
  "set-toggle": (el) => { const k = el.dataset.k; S.settings[k] = !S.settings[k]; save("settings"); refresh(); },
  "folder-pick": () => pickFolder(),
  "folder-forget": async () => { folderHandle = null; await DB.set("folderHandle", null); refresh(); toast("Backup folder removed"); },
  "backup-now": async () => {
    if (folderHandle && (await ensurePerm(true))) { try { await writeFile(["BTS-Tracker-history.json"], backupJSON()); toast(`Backed up to ${folderHandle.name}`); return; } catch (e) { toast("Could not save to the folder, downloading it instead"); } }
    downloadBlob(new Blob([backupJSON()], { type: "application/json" }), `BTS-Tracker-history_${todayStr()}.json`);
  },
  "backup-restore": () => restoreFromFile(),
  "history-dl": (el) => { const x = S.exports.find((y) => y.id === el.dataset.id); downloadBlob(buildXlsx(historyRows(x)), x.filename.replace(/\.csv$/, ".xlsx")); },
  "history-copy": async (el) => { const x = S.exports.find((y) => y.id === el.dataset.id); const batches = pasteBatches(historyRows(x)); const copied = await copyText(batches[0]); aimsPopup({ count: x.count, hours: x.hours, copied, batches, exported: false }); },
  "history-clear": async () => { if (await confirmBox("Clear Export History?", "Your logged time stays, only the saved copies of past exports are removed.", "Clear", true)) { S.exports = []; save("exports"); refresh(); } },
  onboarding: () => openOnboarding(1),
  wipe: async () => {
    if (!(await confirmBox("Delete All Data?", "This removes all of your time, projects, tasks and settings from this PC. Your backup folder is not touched. This cannot be undone.", "Delete Everything", true))) return;
    for (const k of KEYS) await DB.set(k, undefined);
    await DB.set("seeded", false); await DB.set("folderHandle", null);
    location.reload();
  },
  "startup-toggle": () => { S.settings.startWithWindows = !S.settings.startWithWindows; save("settings"); refresh(); openStartup(S.settings.startWithWindows); },
  "startup-help": () => openStartup(true),
  "task-check": (el) => completeTask(el.dataset.id),
  "task-edit": (el) => taskModal(el.dataset.id),
  "task-view": (el) => { S.settings.taskView = el.dataset.v; save("settings"); renderView(); },
  "task-play": (el) => { const t = S.tasks.find((x) => x.id === el.dataset.id); const p = proj(t.projectId); startTimer({ action: t.title, projectId: t.projectId, response: t.response, billable: p?.defaultBillable ?? S.settings.defaultBillable, taskId: t.id }); toast("Timer started"); },
  "task-del": (el) => withUndo("Task deleted", ["tasks"], () => { S.tasks = S.tasks.filter((x) => x.id !== el.dataset.id); }),
  "tasks-clear": () => withUndo("Done tasks cleared", ["tasks"], () => { S.tasks = S.tasks.filter((x) => !x.done); }),
};

let searchT = null;
function bindDoc(doc) {
  doc.addEventListener("click", (ev) => {
    const a = ev.target.closest("[data-act]");
    if (a) { ev.preventDefault(); ACT[a.dataset.act]?.(a, ev); return; }
    if (ev.target.closest("button,input,select,textarea,a,label")) return;
    const row = ev.target.closest("tr[data-row]");
    if (row) return editEntry(row.dataset.row);
    const pr = ev.target.closest("tr[data-proj]");
    if (pr) return projectModal(proj(pr.dataset.proj));
  });
  doc.addEventListener("input", (ev) => {
    const el = ev.target;
    if (el.name === "action" && el.closest(".modal")) updateCharCount(el.closest(".modal"));
    if (el.dataset.bind === "timer.action") { S.timer.action = clipAction(el.value); save("timer"); return; }
    const search = el.dataset.tt === "q" ? TT : el.dataset.pr === "q" ? PR : el.dataset.cd === "q" ? CD : null;
    if (search) { search.q = el.value; clearTimeout(searchT); searchT = setTimeout(renderView, 180); }
  });
  doc.addEventListener("change", (ev) => {
    const el = ev.target;
    const fromMini = doc !== document;
    if (el.dataset.bind) {
      const k = el.dataset.bind.split(".")[1];
      S.timer[k] = el.value;
      if (k === "projectId") applyProjectDefaults(S.timer, el.value);
      save("timer");
      if (fromMini) renderTimerBar(); else { renderMini(); if (k === "projectId") renderTimerBar(); }
      if (k === "projectId" && fromMini) renderMini();
      return;
    }
    if (["from", "to", "code", "preset"].includes(el.dataset.tt)) {
      TT[el.dataset.tt] = el.value;
      if (el.dataset.tt === "preset" && el.value === "custom") { const ws = weekStart(todayStr()); TT.from ||= ws; TT.to ||= addDays(ws, 6); }
      renderView(); return;
    }
    if (el.dataset.setting) {
      const k = el.dataset.setting;
      const NUM = ["goal", "billedTarget", "nonBilledTarget", "roundTo", "defaultRate"];
      S.settings[k] = NUM.includes(k) ? Number(el.value) || 0 : el.value.trim();
      save("settings");
      setTimeout(refresh, 0);
      return;
    }
    if (el.dataset.taskField) {
      const t = S.tasks.find((x) => x.id === el.dataset.id);
      const k = el.dataset.taskField;
      t[k] = k === "est" ? Number(el.value) || 0.5 : el.value;
      if (k === "projectId" && !t.response) { const p = proj(t.projectId); if (p?.defaultResponse) { t.response = p.defaultResponse; setTimeout(renderView, 0); } }
      if (k === "quad") setTimeout(renderView, 0); // re-sort the checklist by priority
      if (taskRunning(t) && ["title", "projectId", "response"].includes(k)) { S.timer[k === "title" ? "action" : k] = t[k]; save("timer"); renderTimerBar(); renderMini(); }
      save("tasks");
      return;
    }
    if (el.dataset.entryRate) {
      const e = S.entries.find((x) => x.id === el.dataset.entryRate);
      e.rate = Number(el.value) || 0;
      if (e.exportedAt) e.editedAfterExport = true;
      save("entries");
      toast(`Rate set to ${e.rate}`);
    }
  });
  doc.addEventListener("submit", (ev) => {
    const f = ev.target;
    if (f.dataset.form === "task-add") {
      ev.preventDefault();
      const title = f.title.value.trim();
      if (!title) return;
      let response = f.response.value;
      if (!response) response = proj(f.projectId.value)?.defaultResponse || "";
      const quad = f.quad?.value || "do";
      const order = Math.max(-1, ...S.tasks.filter((t) => t.quad === quad).map((t) => t.order ?? 0)) + 1;
      S.tasks.push(normTask({ id: uid(), title, projectId: f.projectId.value, response, est: Number(f.est.value) || 0.5, quad, stage: "todo", done: false, order, createdAt: Date.now() }));
      save("tasks");
      renderView();
      $('[data-form="task-add"] [name="title"]')?.focus();
    }
  });
}

/* ================= Boot ================= */
let installEvt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installEvt = e;
  if (!$("#install-btn")) {
    const b = document.createElement("button");
    b.id = "install-btn"; b.className = "btn sm"; b.innerHTML = `${ic("download", "sm")}Install app`;
    b.onclick = async () => { installEvt.prompt(); await installEvt.userChoice; b.remove(); };
    $("#theme-flip").before(b);
  }
});
$("#theme-flip").addEventListener("click", () => { S.settings.theme = themeById(S.settings.theme).pair; save("settings"); applyTheme(); if (route() === "settings") renderView(); });

function tick() {
  const txt = fmtDur(timerElapsed());
  $$(".js-timer").forEach((el) => (el.textContent = txt));
  if (miniWin) $$(".js-timer", miniWin.document).forEach((el) => (el.textContent = txt));
  if (S.timer.running) { renderTodayPill(); checkForgottenTimer(); }
}

(async function boot() {
  try { await loadState(); }
  catch (e) {
    window.__btsBooted = true;
    $("#view").innerHTML = `<div class="card card-pad"><h2>Storage is blocked</h2><p>This browser won't let the app save data (${esc(e.message)}). Open it in Microsoft Edge or Chrome, not a private window.</p></div>`;
    return;
  }
  window.__btsBooted = true;
  $("#menu-btn").innerHTML = ic("menu");
  applyTheme();
  bindDoc(document);
  refresh();
  setInterval(tick, 1000);
  setInterval(() => { if (["dashboard", "calendar"].includes(route()) && !$("#modal-root").innerHTML && !document.activeElement?.matches("input,select,textarea")) renderView(); }, 60000);
  if (!S.settings.onboarded) openOnboarding(1);
  else if (!S.settings.tourDone) setTimeout(startTour, 600);
  checkFolderAccess();
  loadOutlookEvents();
  setInterval(() => loadOutlookEvents(), 120000);
  window.addEventListener("focus", () => loadOutlookEvents());
  navigator.storage?.persist?.();
  if (/^https?:$/.test(location.protocol) && "serviceWorker" in navigator) {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register("sw.js").then((reg) => {
      // Check for a new version every 30 minutes and whenever the app comes back into focus
      setInterval(() => reg.update().catch(() => {}), 30 * 60000);
      window.addEventListener("focus", () => reg.update().catch(() => {}));
    }).catch(() => {});
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController) showUpdateReady(); });
  }
  showWhatsNew();
})();
