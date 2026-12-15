/* Setup file, desktop icon and background Outlook sync.
 * A web page can't call Outlook's COM interface or create shortcuts, so the app gives users one setup
 * file to open. It can add a desktop and Start menu icon that opens the app in its own window, and install
 * a small background script that keeps the "My Logged Time" calendar in Outlook up to date by reading the
 * backup JSON the app saves to OneDrive. Calendar blocks have no reminder, show as Free and have no attendees.
 */
"use strict";

const CAL_NAME = "My Logged Time";
const CAT_BILLED = "Logged Billed";
const CAT_NON = "Logged Non-billed";

// The background script. Plain ASCII, Windows PowerShell 5.1 compatible.
const BTS_SYNC_PS = String.raw`# BTS Outlook Sync - keeps the "My Logged Time" calendar in Outlook up to date.
# Runs hidden in the background and is started when you sign in to Windows.
# It reads the backup file the BTS time tracker saves to your OneDrive folder.
$ErrorActionPreference = 'Stop'
$btsDir = Join-Path $env:LOCALAPPDATA 'BTSTracker'
$btsLog = Join-Path $btsDir 'sync.log'
$btsCfgFile = Join-Path $btsDir 'config.json'
$calName = 'My Logged Time'
$oldCalName = 'BTS Tracked Time'
# Outlook category colours: 2 = orange, 4 = yellow
$btsCats = @(@('Logged Billed', 2), @('Logged Non-billed', 4))
$fmt = 'yyyy-MM-dd HH:mm'
$ci = [Globalization.CultureInfo]::InvariantCulture

function Write-BtsLog([string]$msg) {
  try {
    if ((Test-Path -LiteralPath $btsLog) -and ((Get-Item -LiteralPath $btsLog).Length -gt 200KB)) { Remove-Item -LiteralPath $btsLog -Force }
    Add-Content -LiteralPath $btsLog -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $msg)
  } catch { }
}

function Get-BtsOutlook {
  # Only sync while Outlook is open, so this never starts Outlook by itself
  if (-not (Get-Process -Name OUTLOOK -ErrorAction SilentlyContinue)) { return $null }
  try { return [Runtime.InteropServices.Marshal]::GetActiveObject('Outlook.Application') }
  catch { return New-Object -ComObject Outlook.Application }
}

function Get-BtsCalendar($ns) {
  $root = $ns.GetDefaultFolder(9)
  $cal = $null; $old = $null
  foreach ($f in $root.Folders) {
    if ($f.Name -eq $calName) { $cal = $f }
    if ($f.Name -eq $oldCalName) { $old = $f }
  }
  if (-not $cal -and $old) { $old.Name = $calName; $cal = $old; Write-BtsLog ('Renamed calendar to ' + $calName) }
  if (-not $cal) { $cal = $root.Folders.Add($calName, 9); Write-BtsLog ('Created calendar ' + $calName) }
  return $cal
}

function Set-BtsCategories($ns) {
  # Makes sure the two categories exist with the right colours (2 = orange, 4 = yellow). Checked on every sync,
  # so if Outlook or someone changes them they are put back.
  foreach ($c in $btsCats) {
    try {
      $cat = $null
      $n = $ns.Categories.Count
      for ($i = 1; $i -le $n; $i++) { $x = $ns.Categories.Item($i); if ($x.Name -eq $c[0]) { $cat = $x; break } }
      if (-not $cat) { [void]$ns.Categories.Add($c[0], $c[1]); Write-BtsLog ('Created category ' + $c[0]) }
      elseif ($cat.Color -ne $c[1]) { $cat.Color = $c[1]; Write-BtsLog ('Set colour of category ' + $c[0]) }
    } catch {
      $script:btsLastError = 'Could not set up the category ' + $c[0] + ': ' + $_.Exception.Message
      if ($script:btsLastError -ne $script:btsLastLogged) { Write-BtsLog $script:btsLastError; $script:btsLastLogged = $script:btsLastError; $script:btsLastLoggedAt = Get-Date }
    }
  }
}

function Sync-BtsCalendar($data) {
  $ol = Get-BtsOutlook
  if (-not $ol) { return $false }
  $ns = $ol.GetNamespace('MAPI')
  $cal = Get-BtsCalendar $ns
  Set-BtsCategories $ns
  $from = [datetime]::ParseExact($data.outlookFrom + ' 00:00', $fmt, $ci)
  $existing = @{}
  foreach ($a in @($cal.Items)) { if ([string]$a.BillingInformation -like 'bts:*') { $existing[[string]$a.BillingInformation] = $a } }
  $keep = @{}
  $added = 0; $changed = 0; $removed = 0
  foreach ($e in @($data.outlook)) {
    $key = 'bts:' + $e.id
    $keep[$key] = $true
    $start = [datetime]::ParseExact($e.start, $fmt, $ci)
    $end = [datetime]::ParseExact($e.end, $fmt, $ci)
    if ($existing.ContainsKey($key)) {
      $a = $existing[$key]
      if ($a.Subject -eq $e.subject -and $a.Start -eq $start -and $a.End -eq $end -and $a.Categories -eq $e.cat -and ([string]$a.Body).Trim() -eq $e.body) { continue }
      $changed++
    } else {
      $a = $cal.Items.Add(1)
      $added++
    }
    $a.Subject = $e.subject
    $a.Start = $start
    $a.End = $end
    $a.Body = $e.body
    $a.Categories = $e.cat
    $a.BusyStatus = 0
    $a.ReminderSet = $false
    $a.BillingInformation = $key
    $a.Save()
  }
  foreach ($k in @($existing.Keys)) {
    $a = $existing[$k]
    if (-not $keep.ContainsKey($k) -and $a.Start -ge $from) { $a.Delete(); $removed++ }
  }
  if ($added -or $changed -or $removed) { Write-BtsLog ('Synced ' + $added + ' added, ' + $changed + ' changed, ' + $removed + ' removed') }
  $script:btsLastPush = (Get-Date).ToString('o')
  $script:btsPushCount = @($data.outlook).Count
  return $true
}

function Find-BtsJson {
  # Finds the most recently updated backup file, so if the folder is moved or there is an old copy lying
  # around, the sync follows the one the app is actually saving to
  $roots = @($env:OneDriveCommercial, $env:OneDrive, [Environment]::GetFolderPath('MyDocuments'), [Environment]::GetFolderPath('Desktop')) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique
  $all = @($roots | ForEach-Object { Get-ChildItem -LiteralPath $_ -Recurse -Depth 5 -Filter 'BTS-Tracker-history.json' -ErrorAction SilentlyContinue })
  if (-not $all.Count) { $all = @(Get-ChildItem -LiteralPath $env:USERPROFILE -Recurse -Depth 2 -Filter 'BTS-Tracker-history.json' -ErrorAction SilentlyContinue) }
  $found = $all | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($found) {
    $prev = $null
    try { $prev = ([IO.File]::ReadAllText($btsCfgFile) | ConvertFrom-Json).Json } catch { }
    if ($prev -ne $found.FullName) {
      @{ Json = $found.FullName } | ConvertTo-Json | Set-Content -LiteralPath $btsCfgFile -Encoding UTF8
      Write-BtsLog ('Using backup file ' + $found.FullName)
    }
    return $found.FullName
  }
  return $null
}

function Get-BtsCalendarList($ns) {
  # Your main calendar, calendars inside it, and the main calendar of any other mailbox you have open.
  # Each one is read on its own, so a mailbox Outlook can't reach right now (an online archive, a shared
  # mailbox or public folders) is skipped instead of stopping the whole thing.
  $list = @()
  $primary = $ns.GetDefaultFolder(9)
  $list += ,@($primary, $true)
  $n = 0
  try { $n = $primary.Folders.Count } catch { }
  for ($i = 1; $i -le $n; $i++) {
    try {
      $f = $primary.Folders.Item($i)
      if ($f.Name -ne $calName -and $f.Name -ne $oldCalName -and $f.DefaultItemType -eq 1) { $list += ,@($f, $false) }
    } catch { }
  }
  $n = 0
  try { $n = $ns.Stores.Count } catch { }
  for ($i = 1; $i -le $n; $i++) {
    try {
      $st = $ns.Stores.Item($i)
      if ($st.ExchangeStoreType -eq 2) { continue }  # public folders
      $c = $st.GetDefaultFolder(9)
      if ($c.EntryID -ne $primary.EntryID) { $list += ,@($c, $false) }
    } catch { }
  }
  return ,$list
}

function Export-BtsEvents($ns, $data, $outFile) {
  # Also used as a heartbeat, so the app can tell the background sync is running
  $selected = @($data.outlookImportIds | Where-Object { $_ })
  $from = (Get-Date).Date.AddDays(-14)
  $to = (Get-Date).Date.AddDays(8)
  $cals = @()
  $events = New-Object System.Collections.ArrayList
  foreach ($pair in (Get-BtsCalendarList $ns)) {
    $f = $pair[0]
    try {
      $storeName = ''
      try { $storeName = [string]$f.Store.DisplayName } catch { }
      $cals += [pscustomobject]@{ id = [string]$f.EntryID; name = [string]$f.Name; store = $storeName; primary = [bool]$pair[1] }
      $want = ($data.outlookImport -eq $true) -and (($selected -contains [string]$f.EntryID) -or ($selected.Count -eq 0 -and $pair[1]))
      if (-not $want) { continue }
      $items = $f.Items
      $items.Sort('[Start]')
      $items.IncludeRecurrences = $true
      # Outlook wants dates in the PC's own format. Try that first, then the common day first and month first formats.
      $r = $null; $got = $false
      foreach ($df in @('g', 'dd/MM/yyyy hh:mm tt', 'MM/dd/yyyy hh:mm tt')) {
        if ($got) { break }
        try { $r = $items.Restrict("[Start] < '" + $to.ToString($df) + "' AND [End] > '" + $from.ToString($df) + "'"); $got = $true } catch { }
      }
      if (-not $got) { $script:btsLastError = 'Could not read the calendar ' + $f.Name; Write-BtsLog $script:btsLastError; continue }
      $n = 0
      foreach ($a in $r) {
        $n++
        if ($n -gt 1500) { break }
        try {
          if ($a.AllDayEvent) { continue }
          if ($a.MeetingStatus -eq 5 -or $a.MeetingStatus -eq 7) { continue }
          [void]$events.Add([pscustomobject]@{
            key = ([string]$a.EntryID + '|' + $a.Start.ToString('yyyyMMddHHmm', $ci))
            subject = [string]$a.Subject
            start = $a.Start.ToString($fmt, $ci)
            end = $a.End.ToString($fmt, $ci)
            location = [string]$a.Location
            cal = [string]$f.Name
          })
        } catch { }
      }
    } catch {
      $script:btsLastError = 'Calendar ' + [string]$f.Name + ': ' + $_.Exception.Message
      if ($script:btsLastError -ne $script:btsLastLogged) { Write-BtsLog $script:btsLastError; $script:btsLastLogged = $script:btsLastError; $script:btsLastLoggedAt = Get-Date }
    }
  }
  $status = [pscustomobject]@{ lastPush = $script:btsLastPush; pushCount = $script:btsPushCount; lastError = $script:btsLastError; backupFile = $json }
  $out = [pscustomobject]@{ version = 5; savedAt = (Get-Date).ToString('o'); status = $status; calendars = $cals; events = @($events) }
  [IO.File]::WriteAllText($outFile, ($out | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding $false))
}

$script:btsLastPush = $null
$script:btsLastError = $null
$script:btsLastLogged = ''
$script:btsPushCount = 0
$script:btsLastLoggedAt = [datetime]::MinValue
Write-BtsLog 'Started'
$lastStamp = $null
$lastData = $null
$lastEvents = [datetime]::MinValue
$json = $null
$lastSearch = [datetime]::MinValue
while ($true) {
  $wait = 5
  try {
    # Look for the backup file once a minute until it is found, then every 10 minutes in case a newer copy turns up
    $due = ((Get-Date) - $lastSearch).TotalMinutes
    $missing = (-not $json) -or (-not (Test-Path -LiteralPath $json))
    if (($missing -and $due -ge 1) -or $due -ge 10) {
      $lastSearch = Get-Date
      $newJson = Find-BtsJson
      if ($newJson -and $newJson -ne $json) { $json = $newJson; $lastStamp = $null; $lastData = $null }
      elseif (-not $newJson) { $json = $null }
    }
    if (-not (Get-Process -Name OUTLOOK -ErrorAction SilentlyContinue)) {
      # Outlook is closed, so there is nothing to do until it opens
      $wait = 15
    } elseif ($json -and (Test-Path -LiteralPath $json)) {
      # Checked every few seconds, so a Sync button press in the app is picked up quickly
      $stamp = (Get-Item -LiteralPath $json).LastWriteTimeUtc
      $fresh = $false
      if ($stamp -ne $lastStamp) {
        $data = [IO.File]::ReadAllText($json, [Text.Encoding]::UTF8) | ConvertFrom-Json
        $lastData = $data
        $fresh = $true
        if ($data.outlookSync -eq $true) {
          if (Sync-BtsCalendar $data) { $lastStamp = $stamp }
        } else {
          $lastStamp = $stamp
        }
      }
      # Bring your Outlook meetings into the app every 5 minutes, or straight away when something changes
      if ($lastData -and ($fresh -or ((Get-Date) - $lastEvents).TotalMinutes -ge 5)) {
        $ol = Get-BtsOutlook
        if ($ol) {
          Export-BtsEvents $ol.GetNamespace('MAPI') $lastData (Join-Path (Split-Path -Parent $json) 'BTS-Outlook-Events.json')
          $lastEvents = Get-Date
        }
      }
    }
  } catch {
    $where = ''
    try { $where = ' (line ' + $_.InvocationInfo.ScriptLineNumber + ': ' + $_.InvocationInfo.Line.Trim() + ')' } catch { }
    $msg = $_.Exception.Message + $where
    $script:btsLastError = (Get-Date -Format 'HH:mm') + ' ' + $_.Exception.Message
    if ($msg -ne $script:btsLastLogged -or ((Get-Date) - $script:btsLastLoggedAt).TotalMinutes -ge 30) {
      Write-BtsLog ('Error: ' + $msg)
      $script:btsLastLogged = $msg
      $script:btsLastLoggedAt = Get-Date
    }
    $wait = 30
  }
  Start-Sleep -Seconds $wait
}
`;

const psStr = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const appUrl = () => location.href.split("#")[0];

// Desktop and Start menu icon that opens the app in its own Edge window (pinnable to the taskbar)
function setupIconPS() {
  return String.raw`
# Desktop and Start menu icon that opens the app in its own window
$edge = $null
try { $edge = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe' -ErrorAction Stop).'(default)' } catch { }
if (-not $edge -or -not (Test-Path -LiteralPath $edge)) {
  $edge = @([Environment]::GetFolderPath('ProgramFilesX86'), [Environment]::GetFolderPath('ProgramFiles')) | ForEach-Object { Join-Path $_ 'Microsoft\Edge\Application\msedge.exe' } | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}
if ($edge) {
  $ico = Join-Path $btsDir 'BTS.ico'
  [IO.File]::WriteAllBytes($ico, [Convert]::FromBase64String('${window.BTS_ICON_ICO}'))
  $appUrl = ${psStr(appUrl())}
  $sh = New-Object -ComObject WScript.Shell
  foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
    $l = $sh.CreateShortcut((Join-Path $dir 'Barely Tracking Stuff.lnk'))
    $l.TargetPath = $edge
    $l.Arguments = '--app="' + $appUrl + '"'
    $l.IconLocation = $ico + ',0'
    $l.Description = 'BTS time tracker'
    $l.Save()
  }
  $done += 'Added a Barely Tracking Stuff icon to your desktop and Start menu.'
} else {
  $done += 'Could not find Microsoft Edge, so no desktop icon was added.'
}
`;
}

function setupOutlookPS() {
  return String.raw`
# Background Outlook sync
$syncFile = Join-Path $btsDir 'BTS-Outlook-Sync.ps1'
$syncScript = @'
${BTS_SYNC_PS.trim()}
'@
Set-Content -LiteralPath $syncFile -Value $syncScript -Encoding UTF8
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*BTS-Outlook-Sync*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
$arg = '-NoProfile -WindowStyle Hidden -Command "Invoke-Expression ([IO.File]::ReadAllText(''' + $syncFile.Replace("'", "''") + '''))"'
try {
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User ($env:USERDOMAIN + '\' + $env:USERNAME)
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName 'BTS Outlook Sync' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
  Start-ScheduledTask -TaskName 'BTS Outlook Sync'
} catch {
  $lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'BTS Outlook Sync.lnk'
  $sh2 = New-Object -ComObject WScript.Shell
  $l2 = $sh2.CreateShortcut($lnk)
  $l2.TargetPath = 'powershell.exe'
  $l2.Arguments = $arg
  $l2.WindowStyle = 7
  $l2.Save()
  Start-Process -FilePath 'powershell.exe' -ArgumentList $arg -WindowStyle Hidden
}
$done += 'Your time will now show in Outlook by itself, in the My Logged Time calendar.'
`;
}

// One setup script for whichever parts the user picked. Runs as the user, no admin rights needed.
function buildSetup({ outlook = true, icon = false } = {}) {
  return String.raw`# Barely Tracking Stuff setup. Runs as you, no admin rights needed.
$ErrorActionPreference = 'Stop'
$btsDir = Join-Path $env:LOCALAPPDATA 'BTSTracker'
New-Item -ItemType Directory -Force -Path $btsDir | Out-Null
$done = @()
` + (icon ? setupIconPS() : "") + (outlook ? setupOutlookPS() : "") + String.raw`
Write-Host ''
Write-Host 'All done.' -ForegroundColor Green
$done | ForEach-Object { Write-Host $_ }
`;
}
const buildOutlookSetup = () => buildSetup({ outlook: true, icon: false });

// The setup wrapped in a file people can just open. The PowerShell part is read from the
// file itself, so it is not limited by the command line length or the script execution policy.
function buildSetupCmd(opts) {
  const head = [
    "@echo off",
    "title Barely Tracking Stuff Setup",
    "echo Setting things up, please wait...",
    "echo.",
    'set "BTSFILE=%~f0"',
    "powershell.exe -NoProfile -ExecutionPolicy Bypass -Command \"$t = [IO.File]::ReadAllText($env:BTSFILE); Invoke-Expression $t.Substring($t.IndexOf(':' + 'PS_START') + 9)\"",
    "echo.",
    "echo You can close this window now.",
    "pause >nul",
    "exit /b",
    ":PS_START",
  ].join("\r\n");
  return head + "\r\n" + buildSetup(opts).replace(/\r?\n/g, "\r\n");
}
function downloadSetup(opts) {
  downloadBlob(new Blob([buildSetupCmd(opts)], { type: "application/octet-stream" }), "Barely Tracking Stuff Setup.cmd");
  if (opts.outlook) { S.settings.outlookSetupCopied = true; save("settings"); }
  toast("Downloaded, now open it from the top of the browser");
}

function buildOutlookRemove() {
  return String.raw`# BTS Outlook Sync removal - paste this into Windows PowerShell.
$ErrorActionPreference = 'SilentlyContinue'
Unregister-ScheduledTask -TaskName 'BTS Outlook Sync' -Confirm:$false
Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath('Startup')) 'BTS Outlook Sync.lnk') -Force
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*BTS-Outlook-Sync*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Remove-Item -LiteralPath (Join-Path $env:LOCALAPPDATA 'BTSTracker\BTS-Outlook-Sync.ps1') -Force
Write-Host 'Outlook sync has been removed. You can delete the My Logged Time calendar in Outlook if you no longer need it.' -ForegroundColor Green
`;
}

// Data the background script reads, saved inside the backup JSON.
const OUTLOOK_DAYS_BACK = 60;
function outlookPayload() {
  const from = addDays(todayStr(), -OUTLOOK_DAYS_BACK);
  const items = S.entries.filter((e) => e.date >= from && toMin(e.end) > toMin(e.start)).map((e) => {
    const code = e.response ? codeLabel(e.response) : "No response code";
    let subject = (e.action || entryProjName(e) || "Logged time").replace(/[\r\n]+/g, " ").trim();
    if (subject.length > 40) subject = subject.slice(0, 39).trim() + "...";
    return {
      id: e.id,
      start: `${e.date} ${e.start}`,
      end: `${e.date} ${e.end}`,
      subject,
      body: `WO ${entryWO(e)} ${entryProjName(e)} | ${code} | ${e.billable ? "Billed" : "Non-billed"}, ${h2(hours(e))} h | ${e.exportedAt && !e.editedAfterExport ? "Exported to ECRI-AIMS" : "Not exported to ECRI-AIMS yet"}`.trim(),
      cat: e.billable ? CAT_BILLED : CAT_NON,
    };
  });
  return { outlookSync: S.settings.outlook === "on", outlookFrom: from, outlook: items, outlookImport: olOn(), outlookImportIds: S.settings.olImportIds || [], syncRequestedAt: SYNC_REQ };
}

const SETUP_STEPS = `<li>Click <b>Download Setup</b>.</li>
  <li>Open the file from the downloads pop-up at the top of the browser.</li>
  <li>If you get a warning, choose <b>Keep</b> and then <b>Run</b>, as this is the setup file from this app.</li>
  <li>Wait for <b>All done</b> and close the window.</li>`;

function openOutlookSetup() {
  const fsOK = "showDirectoryPicker" in window;
  const needFolder = !folderHandle;
  openModal(`<div class="modal-head"><h2>Outlook Sync Setup</h2><span class="spacer"></span><button class="icon-btn" data-x="close">${ic("x")}</button></div>
    <div class="modal-body">
      <p style="margin:0">You only need to do this once. After that your time shows in Outlook by itself.</p>
      <ol class="steps">
        ${needFolder ? `<li>Choose a OneDrive folder for your backup. <button class="btn sm" data-x="folder" ${fsOK ? "" : "disabled"}>${ic("folder", "sm")}Choose Folder</button></li>` : ""}
        ${SETUP_STEPS}
      </ol>
      <details><summary class="small muted" style="cursor:pointer">Download blocked?</summary>
        <div class="small muted" style="margin-top:6px">Click <b>Copy Script</b> instead, open <b>Windows PowerShell</b> from the Start menu, right click to paste it and press <b>Enter</b>.
        <button class="btn sm" data-x="copy" ${needFolder ? "disabled" : ""} style="margin-top:6px">${ic("copy", "sm")}Copy Script</button></div></details>
      <div class="small muted">Note: this needs classic Outlook. The calendar only shows what you log in this app, you still need to export it into BNA. <a href="#" data-x="guide" style="color:var(--primary)">How to find it in Outlook</a></div>
    </div>
    <div class="modal-foot"><span class="spacer"></span><button class="btn" data-x="close">Close</button>
      <button class="btn primary" data-x="dl" ${needFolder ? "disabled" : ""}>${ic("download", "sm")}Download Setup</button></div>`, {
    onMount: (m) => {
      m.addEventListener("click", async (ev) => {
        const b = ev.target.closest("[data-x]");
        if (!b) return;
        ev.preventDefault();
        const x = b.dataset.x;
        if (x === "close") closeModal();
        else if (x === "guide") openOutlookGuide();
        else if (x === "folder") { if (await pickFolder()) openOutlookSetup(); }
        else if (x === "dl") { await backupNowQuiet(); downloadSetup({ outlook: true, icon: false }); }
        else if (x === "copy") {
          await backupNowQuiet();
          if (await copyText(buildOutlookSetup())) { S.settings.outlookSetupCopied = true; save("settings"); toast("Copied, now paste it into PowerShell"); }
        }
      });
    },
  });
}

// Quick guide to finding the calendar in classic Outlook
function openOutlookGuide() {
  openModal(`<div class="modal-head"><h2>Finding ${CAL_NAME} in Outlook</h2><span class="spacer"></span><button class="icon-btn" data-x="close">${ic("x")}</button></div>
    <div class="modal-body">
      <ol class="steps">
        <li>In Outlook, click the <b>Calendar</b> icon on the left.</li>
        <li>In the list of calendars, under <b>My Calendars</b>, tick <b>${CAL_NAME}</b>.</li>
        <li>To show it on top of your normal calendar, right click <b>${CAL_NAME}</b> and click <b>Overlay</b>.</li>
      </ol>
      <div class="row" style="gap:14px"><span class="small"><span class="dot" style="background:#F7A21B"></span> Billed</span><span class="small"><span class="dot" style="background:#F5D33B"></span> Non-billed</span></div>
      <div class="callout"><b>Note:</b> this calendar only shows what you have logged in this app. It is not in ECRI-AIMS until you export it into BNA.</div>
      <div class="small muted">The blocks show as Free with no reminders, so they will not affect your meetings. Untick the calendar any time to hide it. Changes can take up to a minute to show.</div>
    </div>
    <div class="modal-foot"><span class="spacer"></span><button class="btn primary" data-x="close">Got It</button></div>`, {
    onMount: (m) => m.addEventListener("click", (ev) => { if (ev.target.closest('[data-x="close"]')) closeModal(); }),
  });
}

// Desktop and taskbar icon on its own (for people who skipped it in setup)
function openIconSetup() {
  openModal(`<div class="modal-head"><h2>Desktop and Taskbar Icon</h2><span class="spacer"></span><button class="icon-btn" data-x="close">${ic("x")}</button></div>
    <div class="modal-body">
      <p style="margin:0">This adds a <b>Barely Tracking Stuff</b> icon to your desktop and Start menu. It opens the app in its own window.</p>
      <ol class="steps">${SETUP_STEPS}
        <li>Right click the new icon on your desktop, click <b>Show more options</b>, then <b>Pin to taskbar</b>.</li></ol>
    </div>
    <div class="modal-foot"><span class="spacer"></span><button class="btn" data-x="close">Close</button><button class="btn primary" data-x="dl">${ic("download", "sm")}Download Setup</button></div>`, {
    onMount: (m) => m.addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-x]");
      if (!b) return;
      if (b.dataset.x === "close") closeModal();
      else if (b.dataset.x === "dl") downloadSetup({ outlook: false, icon: true });
    }),
  });
}

function openOutlookOff() {
  openModal(`<div class="modal-head"><h2>Outlook Sync Turned Off</h2><span class="spacer"></span><button class="icon-btn" data-x="close">${ic("x")}</button></div>
    <div class="modal-body">
      <p style="margin:0">Outlook will not be updated any more. The background script is still installed but does nothing while this is off.</p>
      <div class="small muted">To remove it completely, click <b>Copy Remove Script</b> and paste it into Windows PowerShell.</div>
    </div>
    <div class="modal-foot"><span class="spacer"></span><button class="btn" data-x="rm">${ic("copy", "sm")}Copy Remove Script</button><button class="btn primary" data-x="close">Done</button></div>`, {
    onMount: (m) => {
      m.addEventListener("click", async (ev) => {
        const b = ev.target.closest("[data-x]");
        if (!b) return;
        if (b.dataset.x === "close") closeModal();
        else if (b.dataset.x === "rm" && (await copyText(buildOutlookRemove()))) toast("Remove script copied, now paste it into PowerShell");
      });
    },
  });
}

// Write the backup straight away (used before setup so the script can find the file)
async function backupNowQuiet() {
  if (!folderHandle || !(await ensurePerm(true))) return false;
  try { await writeFile(["BTS-Tracker-history.json"], backupJSON()); hideFolderBanner(); loadOutlookEvents(); return true; } catch { return false; }
}

// The sync depends on the backup file being written, which needs folder access each session.
async function checkFolderAccess() {
  if (!folderHandle) return hideFolderBanner();
  let state = "prompt";
  try { state = await folderHandle.queryPermission({ mode: "readwrite" }); } catch {}
  if (state === "granted") return hideFolderBanner();
  const el = $("#banner");
  el.innerHTML = `<div class="inner">${ic("folder", "sm")}<span>Please allow access to your backup folder${S.settings.outlook === "on" ? " so your backup and Outlook stay up to date" : " so your backup stays up to date"}.</span><span class="spacer"></span><button class="btn sm primary" id="banner-allow">Allow</button></div>`;
  el.classList.remove("hidden");
  $("#banner-allow").onclick = async () => { if (await backupNowQuiet()) toast("Thanks, backup is up to date"); };
}
function hideFolderBanner() { $("#banner")?.classList.add("hidden"); }

/* ================= Outlook meetings brought into the app ================= */
// The background script saves the meetings from the calendars you pick to BTS-Outlook-Events.json in
// your backup folder. The app shows the ones you haven't logged yet so you can select and log them.
let OL_EVENTS = { calendars: [], events: [], savedAt: null };
const OLSEL = new Set();
const olOn = () => S.settings.olImport !== false;
const olNorm = (x) => (Array.isArray(x) ? x : x ? [x] : []);

async function loadOutlookEvents(rerender = true) {
  if (!OL_EVENTS.savedAt) { try { const c = await DB.get("olEvents"); if (c) OL_EVENTS = c; } catch {} }
  if (!folderHandle) return;
  try {
    if ((await folderHandle.queryPermission({ mode: "readwrite" })) !== "granted") return;
    const fh = await folderHandle.getFileHandle("BTS-Outlook-Events.json");
    const data = JSON.parse((await (await fh.getFile()).text()).replace(/^﻿/, ""));
    if (data.savedAt === OL_EVENTS.savedAt) return;
    OL_EVENTS = { calendars: olNorm(data.calendars), events: olNorm(data.events).filter((e) => e && e.start && e.end), savedAt: data.savedAt, status: data.status || null, version: data.version || 0 };
    DB.set("olEvents", OL_EVENTS);
    if (rerender && ["dashboard", "calendar"].includes(route()) && !$("#modal-root").innerHTML) renderView();
  } catch { /* no meetings file yet */ }
}
function olEventsOn(date) {
  if (!olOn()) return [];
  const logged = new Set(S.entries.map((e) => e.olKey).filter(Boolean));
  return OL_EVENTS.events.filter((ev) => ev.start.slice(0, 10) === date && !logged.has(ev.key)).sort((a, b) => a.start.localeCompare(b.start));
}
function olTimes(ev) {
  const date = ev.start.slice(0, 10);
  return { date, start: ev.start.slice(11, 16), end: ev.end.slice(0, 10) === date ? ev.end.slice(11, 16) : "23:59" };
}
const olFind = (key) => OL_EVENTS.events.find((e) => e.key === key);

function toggleOlSel(key) {
  if (OLSEL.has(key)) OLSEL.delete(key); else OLSEL.add(key);
  renderOlBar();
}
function renderOlBar() {
  const el = $("#olbar");
  if (!el) return;
  if (!OLSEL.size) { el.classList.add("hidden"); return; }
  el.innerHTML = `<span><b>${OLSEL.size}</b> ${OLSEL.size === 1 ? "meeting" : "meetings"} selected</span>
    <button class="btn sm primary" data-act="ol-log">${ic("plus", "sm")}Log ${OLSEL.size === 1 ? "It" : "Them"}</button>
    <button class="btn sm ghost" data-act="ol-clear">Clear</button>`;
  el.classList.remove("hidden");
}

// Log one or more meetings, picking the project and code once for all of them
function openLogMeetings(keys) {
  const evs = keys.map(olFind).filter(Boolean).sort((a, b) => a.start.localeCompare(b.start));
  if (!evs.length) { OLSEL.clear(); renderOlBar(); return; }
  const lastP = S.timer.projectId || "";
  const p0 = proj(lastP);
  let billable = p0?.defaultBillable ?? S.settings.defaultBillable;
  const total = evs.reduce((s, ev) => { const t = olTimes(ev); return s + Math.max(0, toMin(t.end) - toMin(t.start)) / 60; }, 0);
  openModal(`<form data-form="log-meetings"><div class="modal-head"><h2>Log ${evs.length === 1 ? "Meeting" : `${evs.length} Meetings`}</h2><span class="spacer"></span><span class="pill num">${h2(total)} h</span><button type="button" class="icon-btn" data-close>${ic("x")}</button></div>
    <div class="modal-body">
      <div class="stack" style="gap:6px;max-height:240px;overflow:auto">${evs.map((ev, i) => { const t = olTimes(ev); return `<div class="row" style="gap:10px">
        <span class="small muted num nowrap" style="flex:none">${fmtDay(t.date)} ${t.start}-${t.end}</span>
        <input class="input" style="flex:1" name="a${i}" value="${esc(ev.subject)}" aria-label="Action" maxlength="${ACTION_MAX}"></div>`; }).join("")}</div>
      <div class="form-grid">
        <label class="field">Project<select class="input" name="projectId">${projectOptions(lastP)}</select></label>
        <label class="field">Response Code<select class="input" name="response">${codeOptions(p0?.defaultResponse || S.timer.response || "")}</select></label>
        <div class="row" style="gap:10px"><span class="small" style="font-weight:600;color:var(--text2)">Billable</span>${toggleHTML(billable, 'data-modal-toggle="b"')}</div>
      </div>
    </div>
    <div class="modal-foot"><span class="spacer"></span><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">${ic("check", "sm")}Log ${evs.length === 1 ? "It" : "Them"}</button></div></form>`, {
    onMount: (m) => {
      const f = m.querySelector("form");
      const tg = m.querySelector("[data-modal-toggle]");
      tg.onclick = () => { billable = !billable; tg.setAttribute("aria-checked", billable); };
      f.projectId.onchange = () => {
        const p = proj(f.projectId.value);
        if (p?.defaultResponse) f.response.value = p.defaultResponse;
        if (p) { billable = p.defaultBillable ?? billable; tg.setAttribute("aria-checked", billable); }
      };
      m.querySelectorAll("[data-close]").forEach((b) => (b.onclick = closeModal));
      f.onsubmit = (ev) => {
        ev.preventDefault();
        let n = 0;
        evs.forEach((e, i) => {
          const t = olTimes(e);
          if (toMin(t.end) <= toMin(t.start)) return;
          S.entries.push(makeEntry({ ...t, projectId: f.projectId.value, action: (f[`a${i}`].value || "").trim(), response: f.response.value, billable, source: "outlook", olKey: e.key }));
          n++;
        });
        evs.forEach((e) => OLSEL.delete(e.key));
        save("entries"); closeModal(); renderOlBar(); refresh();
        toast(`Logged ${n} ${n === 1 ? "meeting" : "meetings"}`);
      };
    },
  });
}

// Choose which Outlook calendars to bring in
function openCalendarPicker() {
  const cals = OL_EVENTS.calendars || [];
  const sel = new Set(S.settings.olImportIds || []);
  const isOn = (c) => (sel.size ? sel.has(c.id) : c.primary);
  openModal(`<form data-form="cal-pick"><div class="modal-head"><h2>Calendars to Bring In</h2><span class="spacer"></span><button type="button" class="icon-btn" data-close>${ic("x")}</button></div>
    <div class="modal-body">
      ${cals.length ? `<p class="small muted" style="margin:0">Pick the Outlook calendars your meetings come from. Your main calendar is picked by default.</p>
        <div class="stack" style="gap:8px">${cals.map((c, i) => `<label class="row" style="gap:10px;cursor:pointer"><input type="checkbox" name="c${i}" ${isOn(c) ? "checked" : ""} style="width:18px;height:18px">
          <span>${esc(c.name)}${c.primary ? ' <span class="pill">Main</span>' : ""}<span class="small muted" style="display:block">${esc(c.store || "")}</span></span></label>`).join("")}</div>`
        : `<p style="margin:0">Outlook has not sent a list of calendars yet.</p><div class="small muted">Make sure Outlook is open and the Outlook sync is set up, then check back in a few minutes.</div>`}
    </div>
    <div class="modal-foot">${cals.length ? "" : `<button type="button" class="btn" data-x="setup">Outlook Sync Setup</button>`}<span class="spacer"></span><button type="button" class="btn" data-close>Cancel</button>${cals.length ? `<button class="btn primary">Save</button>` : ""}</div></form>`, {
    onMount: (m) => {
      const f = m.querySelector("form");
      m.querySelectorAll("[data-close]").forEach((b) => (b.onclick = closeModal));
      m.querySelector('[data-x="setup"]')?.addEventListener("click", () => openOutlookSetup());
      f.onsubmit = (ev) => {
        ev.preventDefault();
        const ids = cals.filter((c, i) => f[`c${i}`].checked).map((c) => c.id);
        S.settings.olImportIds = ids;
        save("settings"); closeModal(); backupNowQuiet();
        toast("Saved. Your meetings will update within a couple of minutes.");
      };
    },
  });
}

// Today page list of meetings not logged yet
function outlookCardHTML() {
  if (!olOn()) return "";
  const today = todayStr();
  const list = olEventsOn(today);
  const updated = OL_EVENTS.savedAt ? new Date(OL_EVENTS.savedAt).toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit", hour12: false }) : "";
  const body = !OL_EVENTS.savedAt
    ? `<div class="empty" style="padding:18px">Your Outlook meetings will show here once the Outlook sync is set up.<div class="row" style="justify-content:center;margin-top:8px"><button class="btn sm" data-act="outlook-setup">Set Up</button><button class="btn sm ghost" data-act="ol-status">Check Status</button></div></div>`
    : list.length
      ? list.map((ev) => { const t = olTimes(ev); const on = OLSEL.has(ev.key); return `<label class="row entry-line ol-row ${on ? "sel" : ""}" style="gap:10px">
          <input type="checkbox" data-act="ol-toggle" data-key="${esc(ev.key)}" ${on ? "checked" : ""} style="width:16px;height:16px">
          <div style="flex:1;min-width:0"><div class="ellipsis" style="font-weight:600">${esc(ev.subject || "No subject")}</div><div class="small muted">${t.start}-${t.end}${ev.cal ? `  ${esc(ev.cal)}` : ""}</div></div>
          <span class="num small">${h2((toMin(t.end) - toMin(t.start)) / 60)}</span></label>`; }).join("")
      : `<div class="empty" style="padding:18px">All of today's meetings are logged.</div>`;
  return `<section class="card" id="ol-card">
    <div class="card-head"><h2>From Outlook</h2>${updated ? `<span class="small muted" title="Last updated from Outlook">${updated}</span>` : ""}<span class="spacer"></span>
      ${OL_EVENTS.savedAt ? syncBtnHTML("btn sm ghost") : ""}
      ${list.length ? `<button class="btn sm ${OLSEL.size ? "primary" : ""}" data-act="ol-log" ${OLSEL.size ? "" : "disabled"}>Log Selected</button>` : ""}</div>
    <div>${body}</div>
  </section>`;
}

/* ================= Sync Now button ================= */
// The app can't reach the background script directly, so it saves a "sync now" request in the backup
// file. The script checks that file every few seconds, updates Outlook and saves your meetings again.
let SYNC_REQ = 0;
let SYNCING = false;
const syncBtnHTML = (cls = "btn sm") => `<button class="${cls}" data-act="ol-sync" ${SYNCING ? "disabled" : ""} title="Sync with Outlook now">${ic("sync", `sm ${SYNCING ? "spin" : ""}`)}${SYNCING ? "Syncing" : "Sync"}</button>`;
async function forceOutlookSync() {
  if (SYNCING) return;
  if (!folderHandle) { openOutlookSetup(); return; }
  SYNCING = true;
  SYNC_REQ = Date.now();
  renderView();
  const before = OL_EVENTS.savedAt;
  const t0 = SYNC_REQ;
  if (!(await backupNowQuiet())) {
    SYNCING = false; renderView();
    toast("Please allow access to your backup folder first");
    return;
  }
  const fresh = () => OL_EVENTS.savedAt && OL_EVENTS.savedAt !== before && new Date(OL_EVENTS.savedAt).getTime() >= t0 - 2000;
  while (Date.now() - t0 < 75000 && !fresh()) {
    await new Promise((r) => setTimeout(r, 3000));
    await loadOutlookEvents(false);
  }
  SYNCING = false;
  refresh();
  if (fresh()) toast(OL_EVENTS.status && OL_EVENTS.status.lastError ? "Synced, but there was a problem, click Sync Status for details" : "Synced with Outlook");
  else openSyncStatus();
}

/* ================= Sync status check ================= */
// Walks through each link in the chain so people (and whoever supports them) can see what is missing.
const fmtWhen = (ts) => {
  const d = new Date(ts);
  const hm = d.toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit", hour12: false });
  return dateStr(d) === todayStr() ? `at ${hm}` : `on ${fmtDay(dateStr(d))} at ${hm}`;
};
async function openSyncStatus() {
  const rows = [];
  const add = (ok, title, detail, action = "") => rows.push({ ok, title, detail, action });
  if (!folderHandle) {
    add(false, "Backup folder", "No backup folder chosen yet. The sync reads your time from there.", `<button class="btn sm primary" data-x="folder">Choose Folder</button>`);
  } else {
    add(true, "Backup folder", esc(folderHandle.name));
    let perm = "prompt";
    try { perm = await folderHandle.queryPermission({ mode: "readwrite" }); } catch {}
    if (perm !== "granted") {
      add(false, "Folder access", "The browser needs your OK to use the backup folder each time the app opens.", `<button class="btn sm primary" data-x="allow">Allow</button>`);
    } else {
      add(true, "Folder access", "Allowed");
      let hist = null, ev = null, data = null;
      try { hist = await (await folderHandle.getFileHandle("BTS-Tracker-history.json")).getFile(); } catch {}
      add(!!hist, "Backup file", hist ? `Saved ${fmtWhen(hist.lastModified)}` : "Not saved yet.", hist ? "" : `<button class="btn sm primary" data-x="allow">Save Now</button>`);
      try { ev = await (await folderHandle.getFileHandle("BTS-Outlook-Events.json")).getFile(); data = JSON.parse((await ev.text()).replace(/^﻿/, "")); } catch {}
      if (!ev) {
        add(false, "Background sync", "Not heard from it yet. The setup may not have been run, classic Outlook may be closed, or it cannot find your backup folder.", `<button class="btn sm primary" data-x="setup">Run Setup</button>`);
      } else {
        const fresh = Date.now() - ev.lastModified < 10 * 60000;
        add(fresh, "Background sync", fresh ? `Running, last checked in ${fmtWhen(ev.lastModified)}` : `Last checked in ${fmtWhen(ev.lastModified)}. Please make sure classic Outlook is open.`);
        if (!data || !data.version || data.version < 4) add(false, "Update needed", "The background sync on this PC is an older version, please run the setup again.", `<button class="btn sm primary" data-x="setup">Run Setup</button>`);
        else {
          if (data.status && data.status.lastError) add(false, "Last problem", esc(data.status.lastError));
          if (data.status && data.status.backupFile) add(true, "Backup file the sync reads", `<span class="mono" style="word-break:break-all">${esc(data.status.backupFile)}</span>`);
          if (S.settings.outlook === "on") {
            const want = S.entries.filter((e) => e.date >= addDays(todayStr(), -OUTLOOK_DAYS_BACK)).length;
            const st = data.status || {};
            add(!!st.lastPush, "My Logged Time calendar", st.lastPush ? `Updated ${fmtWhen(st.lastPush)}, ${st.pushCount ?? "?"} blocks (the app has ${want} from the last ${OUTLOOK_DAYS_BACK} days)` : "Not updated yet.");
          }
          if (olOn()) add(true, "Meetings", `${olNorm(data.events).length} meetings from ${olNorm(data.calendars).length} calendars`);
        }
      }
    }
  }
  const allOk = rows.every((r) => r.ok);
  openModal(`<div class="modal-head"><h2>Sync Status</h2><span class="spacer"></span><button class="icon-btn" data-x="close">${ic("x")}</button></div>
    <div class="modal-body">
      <div class="stack" style="gap:0">${rows.map((r) => `<div class="status-row">
        <span class="status-ic ${r.ok ? "ok" : "bad"}">${ic(r.ok ? "check" : "x", "sm")}</span>
        <div style="flex:1;min-width:0"><b>${r.title}</b><div class="small muted">${r.detail}</div></div>${r.action}</div>`).join("")}</div>
      ${allOk ? `<div class="small muted">Everything looks fine. Changes show in Outlook within a few seconds while Outlook is open.</div>`
        : `<div class="small muted">Still stuck? The background sync keeps a log at <span class="mono">%LOCALAPPDATA%\\BTSTracker\\sync.log</span>, please send it to whoever looks after this app. <button class="btn sm" data-x="copylog">${ic("copy", "sm")}Copy Path</button></div>`}
    </div>
    <div class="modal-foot"><button class="btn" data-x="again">${ic("sync", "sm")}Check Again</button><span class="spacer"></span><button class="btn primary" data-x="close">Done</button></div>`, {
    onMount: (m) => {
      m.addEventListener("click", async (e) => {
        const b = e.target.closest("[data-x]");
        if (!b) return;
        const x = b.dataset.x;
        if (x === "close") closeModal();
        else if (x === "again") openSyncStatus();
        else if (x === "folder") { if (await pickFolder()) openSyncStatus(); }
        else if (x === "allow") { await backupNowQuiet(); openSyncStatus(); }
        else if (x === "setup") openOutlookSetup();
        else if (x === "copylog") { if (await copyText("%LOCALAPPDATA%\\BTSTracker\\sync.log")) toast("Copied, paste it into File Explorer's address bar"); }
      });
    },
  });
}
