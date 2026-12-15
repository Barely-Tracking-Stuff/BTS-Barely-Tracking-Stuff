/* Menu (hamburger) and the first time guide. Depends on app.js and ui.js. */
"use strict";

/* ================= Menu ================= */
const MENU_ROUTES = ["projects", "codes", "settings"];
function renderMenu() {
  const r = route();
  const item = (href, icon, label, on) => `<a class="menu-item ${on ? "on" : ""}" href="${href}">${ic(icon, "sm")}${label}</a>`;
  const btn = (act, icon, label) => `<button class="menu-item" data-act="${act}">${ic(icon, "sm")}${label}</button>`;
  $("#menu").innerHTML =
    item("#/projects", "folder", "Projects", r === "projects") +
    item("#/codes", "list", "Response Codes", r === "codes") +
    item("#/settings", "gear", "Settings", r === "settings") +
    `<div class="menu-sep"></div>` +
    btn("ol-status", "sync", "Sync Status") +
    btn("shortcuts", "kbd", "Keyboard Shortcuts") +
    btn("tour", "help", "Quick Tour");
  $("#menu-btn").classList.toggle("on", MENU_ROUTES.includes(r));
}
function toggleMenu(open) {
  const m = $("#menu");
  const show = open ?? m.classList.contains("hidden");
  if (show) renderMenu();
  m.classList.toggle("hidden", !show);
  $("#menu-btn").setAttribute("aria-expanded", show ? "true" : "false");
}
document.addEventListener("click", (e) => {
  if (!e.target.closest("#menu") && !e.target.closest("#menu-btn")) toggleMenu(false);
  else if (e.target.closest("#menu a, #menu button")) setTimeout(() => toggleMenu(false), 0);
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") toggleMenu(false); });
window.addEventListener("hashchange", () => toggleMenu(false));

/* ================= First time guide ================= */
// A short walkthrough that highlights each part of the screen. Runs after setup, and from the menu.
const TOUR_STEPS = [
  { route: "dashboard", sel: "#timerbar .inner", title: "Start a Timer", text: "Type what you are working on, pick the project and code, then click Start. Click Stop when you are done and the time is logged for you. You can also press S." },
  { route: "dashboard", sel: '#timerbar [data-act="mini-open"]', title: "Floating Timer", text: "This pops out a small timer that stays on top of your other windows, so you can start and stop it without coming back here. Settings has an option to pop it out every time you start a timer." },
  { route: "dashboard", sel: '.page-head [data-act="entry-new"]', title: "Log Time Yourself", text: "Forgot to start the timer? Click Add Time (or press N), say what you did, when, then tag it with the project and response code." },
  { route: "dashboard", sel: ".kpis", title: "Your Numbers", text: "Your hours for today against your goal, split into billed and non-billed, plus your week so far and anything not exported yet." },
  { route: "dashboard", sel: ".day-card", title: "Your Day", text: "Your logged time across the day, coloured by project. Click a dashed gap to log it, use Quick Start to time something you do often, or mark the day as leave." },
  { route: "dashboard", sel: "[data-board]", title: "Tasks", text: "Add what you plan to do today. Tick a task when it is done to log the time, or press play to time it. You can switch to the Eisenhower or Kanban view if you prefer." },
  { route: "dashboard", sel: "#ol-card", title: "From Outlook", text: "Your Outlook meetings show here once the Outlook sync is set up. Tick the ones you went to and click Log Selected, then pick the project and code." },
  { route: "dashboard", sel: '.page-head [data-act="export-open"]', title: "Export", text: "When you are ready to put your time into ECRI-AIMS, click Export. Your time is copied for you, and a pop up shows you where to paste it in BNA." },
  { route: "time", sel: '#tabs a[href="#/time"]', title: "Time Log", text: "Every bit of time you have logged. Click an entry to change it, or tick a few to change them all at once." },
  { route: "calendar", sel: '#tabs a[href="#/calendar"]', title: "Calendar", text: "Your week at a glance. Drag across an empty spot to add time, drag a block to move it, and click your grey Outlook meetings to log them." },
  { route: "projects", sel: '[data-act="project-new"]', title: "Add Your Projects", text: "Add each project with its work order number, and pick a default code and colour. Click the star on a project to pin it to the top of every list." },
  { route: "codes", sel: "main .card", title: "Pick Your Codes", text: "Only the codes turned on show in your lists. Click All to see the hidden ones and turn on any you need, or turn off codes you never use." },
  { route: "settings", sel: "main .card", title: "Make It Yours", text: "Your name and employee number go here for the export. Further down you can set your work hours and goals, add leave and public holidays, and pick a colour scheme." },
  { route: "dashboard", sel: "#menu-btn", title: "Find It Again", text: "Projects, Response Codes and Settings live in this menu, along with Sync Status, Keyboard Shortcuts and this tour if you would like to see it again." },
];
let tourIdx = 0;
function startTour() {
  closeModal();
  toggleMenu(false);
  tourIdx = 0;
  if (route() !== "dashboard") location.hash = "#/dashboard";
  setTimeout(() => showTourStep(0), 150);
}
function endTour() {
  const was = !!$("#tour");
  $("#tour")?.remove();
  if (was && route() !== "dashboard") location.hash = "#/dashboard";
  window.removeEventListener("resize", placeTour);
  if (!S.settings.tourDone) { S.settings.tourDone = true; save("settings"); }
}
function showTourStep(i, dir = 1) {
  if (i < 0) i = 0;
  if (i >= TOUR_STEPS.length) return endTour();
  const step = TOUR_STEPS[i];
  if (step.route && route() !== step.route) { location.hash = "#/" + step.route; return setTimeout(() => showTourStep(i, dir), 150); }
  const el = $(step.sel);
  if (!el || !el.getClientRects().length) return showTourStep(i + dir, dir); // skip anything not on screen
  tourIdx = i;
  el.scrollIntoView({ block: "center", behavior: "instant" in document.documentElement.style ? "instant" : "auto" });
  let t = $("#tour");
  if (!t) {
    t = document.createElement("div");
    t.id = "tour";
    t.innerHTML = `<div class="tour-shade"></div><div class="tour-shade"></div><div class="tour-shade"></div><div class="tour-shade"></div><div class="tour-spot"></div><div class="tour-card" role="dialog" aria-live="polite"></div>`;
    document.body.appendChild(t);
    t.addEventListener("click", (e) => {
      const b = e.target.closest("[data-tour]");
      if (!b) return;
      const x = b.dataset.tour;
      if (x === "next") showTourStep(tourIdx + 1, 1);
      else if (x === "back") showTourStep(tourIdx - 1, -1);
      else endTour();
    });
    window.addEventListener("resize", placeTour);
  }
  const last = i === TOUR_STEPS.length - 1;
  t.querySelector(".tour-card").innerHTML = `<div class="small muted">${i + 1} of ${TOUR_STEPS.length}</div>
    <h3 style="margin:2px 0 6px;font-size:16px">${step.title}</h3>
    <p style="margin:0 0 12px">${step.text}</p>
    <div class="row"><button class="btn sm ghost" data-tour="skip">${last ? "Close" : "Skip Tour"}</button><span class="spacer"></span>
      ${i > 0 ? `<button class="btn sm" data-tour="back">Back</button>` : ""}
      <button class="btn sm primary" data-tour="next">${last ? "Finish" : "Next"}</button></div>`;
  placeTour();
  t.querySelector('[data-tour="next"]').focus();
}
function placeTour() {
  const t = $("#tour");
  if (!t) return;
  const el = $(TOUR_STEPS[tourIdx].sel);
  if (!el) return;
  const r = el.getBoundingClientRect(), pad = 6;
  const spot = t.querySelector(".tour-spot"), card = t.querySelector(".tour-card");
  Object.assign(spot.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px" });
  // Four dark panels around the highlighted area
  const L = Math.max(0, r.left - pad), T = Math.max(0, r.top - pad), R = Math.min(window.innerWidth, r.right + pad), B = Math.min(window.innerHeight, r.bottom + pad);
  const [s1, s2, s3, s4] = t.querySelectorAll(".tour-shade");
  Object.assign(s1.style, { left: 0, top: 0, width: "100%", height: T + "px" });
  Object.assign(s2.style, { left: 0, top: B + "px", width: "100%", bottom: 0, height: "auto" });
  Object.assign(s3.style, { left: 0, top: T + "px", width: L + "px", height: B - T + "px" });
  Object.assign(s4.style, { left: R + "px", top: T + "px", right: 0, width: "auto", height: B - T + "px" });
  const cw = Math.min(340, window.innerWidth - 24), ch = card.offsetHeight || 170;
  let top = r.bottom + 14;
  if (top + ch > window.innerHeight - 12) top = Math.max(12, r.top - ch - 14);
  let left = Math.min(Math.max(12, r.left + r.width / 2 - cw / 2), window.innerWidth - cw - 12);
  Object.assign(card.style, { width: cw + "px", left: left + "px", top: top + "px" });
}
document.addEventListener("keydown", (e) => {
  if (!$("#tour")) return;
  if (e.key === "Escape") endTour();
  else if (e.key === "ArrowRight") showTourStep(tourIdx + 1, 1);
  else if (e.key === "ArrowLeft") showTourStep(tourIdx - 1, -1);
});
