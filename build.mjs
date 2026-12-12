// Builds index.html and ics/*.ics from data.json.
// Usage: node build.mjs
import { readFileSync, writeFileSync, readdirSync, unlinkSync } from "node:fs";

const data = JSON.parse(readFileSync(new URL("./data.json", import.meta.url), "utf8"));
const SITE_TZ = "Africa/Lagos";

const esc = (s = "") =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function parseDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d, dow: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}
const longDate = (iso) => { const p = parseDate(iso); return `${p.d} ${MONTHS_LONG[p.m - 1]} ${p.y}`; };
const shortDate = (iso) => { const p = parseDate(iso); return `${DAYS[p.dow]} ${p.d} ${MONTHS[p.m - 1]} ${p.y}`; };

// Reminders are 09:00-09:30 Lagos time (UTC+1, no DST) = 08:00-08:30 UTC.
function gcalLink(s) {
  const d = s.remind.date.replace(/-/g, "");
  const details = `${s.name}\n${s.when}\n${s.link}`;
  let url =
    "https://calendar.google.com/calendar/render?action=TEMPLATE" +
    `&text=${encodeURIComponent(s.remind.title)}` +
    `&dates=${d}T090000/${d}T093000&ctz=${SITE_TZ}` +
    `&details=${encodeURIComponent(details)}`;
  if (s.remind.rrule) url += `&recur=${encodeURIComponent("RRULE:" + s.remind.rrule)}`;
  return url;
}

const icsEsc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
function fold(line) {
  const out = [];
  let buf = Buffer.from(line, "utf8");
  while (buf.length > 75) {
    let cut = 75;
    while ((buf[cut] & 0xc0) === 0x80) cut--;
    out.push(buf.subarray(0, cut).toString("utf8"));
    buf = Buffer.concat([Buffer.from(" "), buf.subarray(cut)]);
  }
  out.push(buf.toString("utf8"));
  return out.join("\r\n");
}
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
function vevent(s) {
  const d = s.remind.date.replace(/-/g, "");
  const lines = [
    "BEGIN:VEVENT",
    `UID:${s.id}-${d}@scholarship-tracker`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${d}T080000Z`,
    `DTEND:${d}T083000Z`,
    `SUMMARY:${icsEsc(s.remind.title)}`,
    `DESCRIPTION:${icsEsc(`${s.when}\n${s.link}`)}`,
    `URL:${s.link}`,
  ];
  if (s.remind.rrule) lines.push(`RRULE:${s.remind.rrule}`);
  lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEsc(s.remind.title)}`, "TRIGGER:-PT0M", "END:VALARM", "END:VEVENT");
  return lines;
}
const calendar = (events) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Scholarship Tracker//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", ...events.flat(), "END:VCALENDAR"]
    .map(fold).join("\r\n") + "\r\n";

const remindNote = (s) =>
  s.remind.rrule ? `${s.remind.repeatText}, starting ${shortDate(s.remind.date)}, 9am` : `${shortDate(s.remind.date)}, 9am`;

function daysLeft(deadline) {
  const today = new Date(new Date().toLocaleString("en-US", { timeZone: SITE_TZ }));
  const t = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const p = parseDate(deadline);
  return Math.round((Date.UTC(p.y, p.m - 1, p.d) - t) / 86400000);
}

function details(s) {
  return `
      <details>
        <summary>Who qualifies and how to prepare</summary>
        <div class="details-body">
          <h4>Who qualifies</h4>
          <ul>${s.who.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>
          <h4>What you get</h4>
          <p>${esc(s.worth)}</p>
          <h4>How to prepare</h4>
          <ol>${s.prep.map((p) => `<li>${esc(p)}</li>`).join("")}</ol>
          ${s.caution ? `<p class="caution">${esc(s.caution)}</p>` : ""}
          <p class="alt-cal ics-only">Other ways to save the reminder: <a href="${esc(gcalLink(s))}" target="_blank" rel="noopener">Google Calendar</a> or <a href="remind-${s.id}.ics">calendar file for iPhone and Samsung</a>.</p>
        </div>
      </details>`;
}

function actions(s) {
  return `
      <div class="actions">
        <a class="btn btn-go" href="${esc(s.link)}" target="_blank" rel="noopener">${esc(s.linkLabel)}</a>
        <a class="btn btn-remind" href="${esc(gcalLink(s))}" data-gcal="${esc(gcalLink(s))}" data-ics="remind-${s.id}.ics" target="_blank" rel="noopener">Remind me</a>
      </div>
      <p class="remind-note">Reminder: ${esc(remindNote(s))}</p>`;
}

function openCard(s) {
  const n = daysLeft(s.deadline);
  return `
    <article class="item s-open${n <= 7 ? " urgent" : ""}" id="${s.id}" data-deadline="${s.deadline}">
      <p class="countdown"><span class="num">${Math.max(n, 0)}</span> <span class="unit">${n === 1 ? "day" : "days"} left</span></p>
      <h3>${esc(s.name)}</h3>
      <p class="when">${esc(s.when)}</p>
      <p class="fit">${esc(s.fit)}</p>${actions(s)}${details(s)}
    </article>`;
}

function card(s, cls) {
  return `
    <article class="item ${cls}" id="${s.id}">
      <h3>${esc(s.name)}</h3>
      <p class="when">${esc(s.when)}</p>
      <p class="fit">${esc(s.fit)}</p>${actions(s)}${details(s)}
    </article>`;
}

const S = data.scholarships;
const open = S.filter((s) => s.status === "open").sort((a, b) => a.deadline.localeCompare(b.deadline));
const watch = S.filter((s) => s.status === "watch");
const upcoming = S.filter((s) => s.status === "upcoming").sort((a, b) => a.expect.localeCompare(b.expect));
const later = S.filter((s) => s.status === "later");

const byMonth = [];
for (const s of upcoming) {
  const last = byMonth[byMonth.length - 1];
  if (last && last.key === s.expect) last.items.push(s);
  else byMonth.push({ key: s.expect, items: [s] });
}
const monthLabel = (key) => { const [y, m] = key.split("-").map(Number); return `<span class="m">${MONTHS[m - 1]}</span><span class="y">${y}</span>`; };

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(data.title)}</title>
<meta name="claude:search" content="A one-page scholarship tracker for a medical student: what is open now with a countdown, what could open soon, and what reopens later in the year. Each scholarship has the official link, eligibility, preparation steps and a button that saves a calendar reminder. It looks like a clean mobile checklist with colour-coded status bars.">
<meta name="description" content="${esc(data.intro)}">
<meta name="theme-color" content="#000000">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&family=DM+Serif+Display&display=swap" rel="stylesheet">
<style>
:root{
  --black:#000; --ink:#121212; --paper:#FFFFFF; --soft:#F5F6FA; --line:#E2E4EA; --muted:#5A5F6B;
  --blue:#1747D6; --blue-deep:#0F2F94; --yellow:#FFD23F; --gold:#C9A227; --gold-ink:#8A6D12; --urgent:#C0261A;
  --radius-lg:16px; --radius-sm:10px;
  --serif:"DM Serif Display",Georgia,"Times New Roman",serif;
}
*{box-sizing:border-box;min-width:0}
.visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--paper);color:var(--ink);overflow-x:clip;
  font:17px/1.55 "Atkinson Hyperlegible",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--blue);text-underline-offset:3px}
a:focus-visible,summary:focus-visible,input:focus-visible{outline:3px solid var(--yellow);outline-offset:3px;border-radius:4px}
.wrap{max-width:660px;margin:0 auto;padding:0 20px}
header.top{background:var(--black);color:#fff;padding:40px 0 34px;border-bottom:4px solid var(--gold)}
header.top .mark{font-family:var(--serif);font-weight:400;font-size:46px;line-height:1;margin:0;color:var(--gold);letter-spacing:-.01em}
header.top h1{font-family:var(--serif);font-weight:400;font-size:34px;line-height:1.08;margin:2px 0 16px;color:#fff}
header.top p{margin:0;color:#D9DCE4;max-width:54ch}
header.top .updated{margin-top:14px;font-size:15px;color:#9EA4B2}
main section{padding:34px 0 6px}
h2{font-family:var(--serif);font-weight:400;font-size:28px;line-height:1.15;margin:0 0 6px;color:var(--black)}
.section-lead{margin:0 0 18px;color:var(--muted)}
.item{background:var(--paper);border:1px solid var(--line);border-radius:var(--radius-lg);padding:20px 20px 16px;margin:0 0 16px}
.item h3{font-size:19px;line-height:1.3;margin:0 0 4px;color:var(--black)}
.when{margin:0 0 8px;font-weight:700;color:var(--blue)}
.s-watch .when{color:var(--gold-ink)}
.s-upcoming .when,.s-later .when{color:var(--muted)}
.fit{margin:0 0 16px}
/* the open scheme is the one loud thing on the page */
.s-open{background:var(--blue);border-color:var(--blue);color:#fff;padding-top:24px}
.s-open h3{color:#fff}
.s-open .when{color:var(--yellow)}
.s-open .fit{color:#E4EAFF}
.s-open .remind-note{color:#C9D5FF}
.s-open details{border-top-color:rgba(255,255,255,.25)}
.s-open a{color:#fff}
.s-open .caution{background:rgba(0,0,0,.25);color:#fff}
.s-open .btn-go{background:var(--yellow);color:var(--black)}
.s-open .btn-remind{background:transparent;color:#fff;border-color:#fff}
.s-open.urgent{background:var(--black);border-color:var(--black)}
.countdown{margin:0 0 8px;color:var(--yellow);line-height:1}
.countdown .num{font-family:var(--serif);font-size:76px;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.countdown .unit{font-size:20px;font-weight:700;margin-left:4px}
.actions{display:flex;flex-wrap:wrap;gap:10px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:10px 18px;
  border-radius:var(--radius-sm);font-weight:700;text-decoration:none;font-size:16px;flex:1 1 auto;text-align:center}
.btn-go{background:var(--black);color:#fff}
.btn-remind{background:#fff;color:var(--blue);border:2px solid var(--blue)}
.btn:active{transform:translateY(1px)}
.remind-note{margin:8px 0 0;font-size:14px;color:var(--muted)}
details{margin-top:14px;border-top:1px solid var(--line);padding-top:10px}
summary{cursor:pointer;font-weight:700;padding:6px 0;list-style:none}
summary::-webkit-details-marker{display:none}
summary::before{content:"+";display:inline-block;width:1.2em;font-weight:700}
details[open] summary::before{content:"\\2212"}
.details-body h4{font-size:16px;margin:14px 0 4px}
.details-body ul,.details-body ol{margin:0;padding-left:22px}
.details-body li{margin:3px 0}
.caution{background:#FFF6D6;border-radius:var(--radius-sm);padding:10px 12px;margin:14px 0 0}
.alt-cal{font-size:14px;color:var(--muted);margin:14px 0 4px}
.android-tip,.ios-all{display:none;margin:0 0 12px}
.is-android .android-tip,.is-ios .ios-all{display:block}
/* timeline of upcoming windows */
.timeline{list-style:none;margin:0;padding:0}
.month{display:grid;grid-template-columns:56px minmax(0,1fr);gap:12px;position:relative;padding-bottom:6px}
.month::before{content:"";position:absolute;left:27px;top:52px;bottom:0;width:2px;background:var(--gold);opacity:.45}
.month:last-child::before{display:none}
.month .label{text-align:center;padding-top:16px;line-height:1.05}
.month .label .m{display:block;font-family:var(--serif);font-size:22px;color:var(--black)}
.month .label .y{display:block;font-size:13px;color:var(--gold-ink);font-weight:700}
.row{background:none;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:14px 0 16px;margin:0}
.month > div > .row:last-child{border-bottom:0}
.row h3{font-size:18px}
.row .actions .btn{flex:0 1 auto;min-height:44px;padding:8px 14px;font-size:15px}
.plain{list-style:none;margin:0;padding:0}
.plain li{padding:12px 0;border-bottom:1px solid var(--line)}
.plain li:last-child{border-bottom:0}
.plain strong{display:block;color:var(--black)}
#kit-section{background:var(--soft);margin:30px -20px 0;padding:30px 20px 18px;border-radius:var(--radius-lg)}
.kit{list-style:none;margin:0;padding:0}
.kit li{border-bottom:1px solid var(--line)}
.kit li:last-child{border-bottom:0}
.kit label{display:flex;gap:12px;align-items:flex-start;padding:12px 0;cursor:pointer}
.kit input{width:22px;height:22px;margin:2px 0 0;accent-color:var(--blue);flex:none}
.kit input:checked + span{color:var(--muted);text-decoration:line-through}
.kit-count{font-weight:700;color:var(--blue)}
.rules li{margin:6px 0}
footer{background:var(--black);color:#9EA4B2;margin-top:40px;padding:30px 0 48px;font-size:15px;border-top:4px solid var(--gold)}
footer h2{font-size:22px;color:var(--gold)}
footer a{color:#fff}
footer ul{padding-left:20px}
@media (min-width:700px){header.top .mark{font-size:56px} header.top h1{font-size:42px} .btn{flex:0 0 auto} #kit-section{margin-left:0;margin-right:0}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
</style>
</head>
<body>
<header class="top">
  <div class="wrap">
    <p class="mark" aria-hidden="true">Nickie's</p>
    <h1><span class="visually-hidden">Nickie's </span>Scholarship Board</h1>
    <p>${esc(data.intro)}</p>
    <p class="updated">Last updated ${longDate(data.updated)}. Checked again every 3 days.</p>
  </div>
</header>
<main class="wrap">
  <section id="now" aria-labelledby="h-now">
    <h2 id="h-now">Open now</h2>
    ${open.length ? open.map(openCard).join("") : `<p>Nothing is open right now. The next windows are below.</p>`}
  </section>

  <section id="watch" aria-labelledby="h-watch">
    <h2 id="h-watch">Could open any week</h2>
    <p class="section-lead">These have no fixed date. Set the reminder and get your documents ready now.</p>
    ${watch.map((s) => card(s, "s-watch")).join("")}
  </section>

  <section id="coming" aria-labelledby="h-coming">
    <h2 id="h-coming">Coming up</h2>
    <p class="section-lead">Each one reopens yearly at about the same time. The reminder fires a little before the usual window.</p>
    <ol class="timeline">
      ${byMonth.map((g) => `<li class="month"><div class="label">${monthLabel(g.key)}</div><div>${g.items.map((s) => card(s, "s-upcoming row")).join("")}</div></li>`).join("")}
    </ol>
  </section>

  <section id="later" aria-labelledby="h-later">
    <h2 id="h-later">Later in med school</h2>
    ${later.map((s) => card(s, "s-later")).join("")}
  </section>

  <section id="kit-section" aria-labelledby="h-kit">
    <h2 id="h-kit">Your document kit</h2>
    <p class="section-lead">Most portals ask for the same files. Scan each one once as a clear PDF and keep them in one folder. <span class="kit-count" aria-live="polite"></span></p>
    <ul class="kit">
      ${data.kit.map((k, i) => `<li><label><input type="checkbox" data-kit="${i}"><span>${esc(k)}</span></label></li>`).join("")}
    </ul>
  </section>

  <section aria-labelledby="h-closed">
    <h2 id="h-closed">Closed or not for you</h2>
    <ul class="plain">
      ${[...data.closed, ...data.skip].map((c) => `<li><strong>${esc(c.name)}</strong>${esc(c.note)}</li>`).join("")}
    </ul>
  </section>

  <section aria-labelledby="h-rem">
    <h2 id="h-rem">About the reminders</h2>
    <p>Each reminder is a 30-minute event at 9am, so your calendar notifies you that morning.</p>
  <p class="android-tip">On Android, <strong>Remind me</strong> opens Google Calendar with the event filled in, so just tap Save. If the Calendar app opens without the event, press and hold <strong>Remind me</strong>, choose Open in new tab, then tap Save.</p>
  <p class="ios-all">On iPhone, <strong>Remind me</strong> opens Add to Calendar. To save every reminder in one go, tap <a href="remind-all.ics">Add all reminders</a>.</p>
  </section>

  <section aria-labelledby="h-rules">
    <h2 id="h-rules">Ground rules</h2>
    <ul class="rules">
      <li>Every scheme here is free. If anyone asks you for money, an agent fee or a "CBT PIN", it's a scam.</li>
      <li>Apply only through the official links here or the sponsor's own advert, never a forwarded WhatsApp link.</li>
      <li>Apply to as many as you can. Check the rules before you accept: Renaissance bars anyone already holding an oil and gas scholarship, and an FSB award can't be held alongside another one.</li>
    </ul>
  </section>
</main>
<footer>
  <div class="wrap">
  <h2>Sources</h2>
  <ul>${data.sources.map(([t, u]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a></li>`).join("")}</ul>
  </div>
</footer>
<script>
(function(){
  var ua = navigator.userAgent || "";
  var ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var android = /Android/i.test(ua);
  // Inside a Claude page frame, calendar files can't open, so every phone gets the Google Calendar link there.
  var framed = false; try { framed = window.self !== window.top; } catch (e) { framed = true; }
  document.documentElement.className += (ios && !framed) ? " is-ios" : android ? " is-android" : "";
  if (framed) document.querySelectorAll(".ics-only").forEach(function(el){ el.remove(); });
  if (ios && !framed) {
    document.querySelectorAll(".btn-remind").forEach(function(a){
      a.setAttribute("href", a.getAttribute("data-ics"));
      a.removeAttribute("target");
    });
  }
  // Live countdown, in Lagos time, so the page stays right between updates.
  var fmt = new Intl.DateTimeFormat("en-CA", {timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit"});
  var parts = fmt.format(new Date()).split("-").map(Number);
  var today = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  document.querySelectorAll("[data-deadline]").forEach(function(el){
    var d = el.getAttribute("data-deadline").split("-").map(Number);
    var n = Math.round((Date.UTC(d[0], d[1] - 1, d[2]) - today) / 86400000);
    var cd = el.querySelector(".countdown");
    if (n < 0) { cd.innerHTML = '<span class="unit">Closed</span>'; el.classList.remove("urgent"); return; }
    cd.querySelector(".num").textContent = n;
    cd.querySelector(".unit").textContent = n === 0 ? "Closes today" : (n === 1 ? "day left" : "days left");
    if (n === 0) cd.querySelector(".num").textContent = "";
    if (n <= 7) el.classList.add("urgent");
  });
  // Document kit ticks stay on this phone.
  var KEY = "scholarship-kit";
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) {}
  var boxes = document.querySelectorAll("[data-kit]");
  var count = document.querySelector(".kit-count");
  function update(){
    var done = 0; boxes.forEach(function(b){ if (b.checked) done++; });
    count.textContent = done + " of " + boxes.length + " ready.";
  }
  boxes.forEach(function(b){
    b.checked = !!saved[b.getAttribute("data-kit")];
    b.addEventListener("change", function(){
      saved[b.getAttribute("data-kit")] = b.checked;
      try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (e) {}
      update();
    });
  });
  update();
})();
</script>
</body>
</html>
`;

writeFileSync(new URL("./index.html", import.meta.url), html);

// Calendar files sit beside index.html as remind-<id>.ics so the folder stays flat.
const root = new URL("./", import.meta.url);
for (const f of readdirSync(root)) if (/^remind-.*\.ics$/.test(f)) unlinkSync(new URL(f, root));
const withRemind = S.filter((s) => s.remind && !(s.status === "open" && daysLeft(s.deadline) < 0));
for (const s of withRemind) writeFileSync(new URL(`remind-${s.id}.ics`, root), calendar([vevent(s)]));
writeFileSync(new URL("remind-all.ics", root), calendar(withRemind.map(vevent)));

console.log(`Built index.html and ${withRemind.length + 1} calendar files.`);
