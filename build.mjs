#!/usr/bin/env node
/**
 * Builds the live site from content/site.json + templates/<design>.html.
 *
 * Run `npm run build` locally, or let Cloudflare Pages run it on every save
 * from the editor. Output goes to dist/, which is what gets served.
 *
 * Nothing here has a fallback value on purpose: a missing or misspelt field
 * stops the build with the field named, rather than quietly publishing a
 * page with a hole in it.
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync, rmSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const DIST = join(ROOT, "dist");

const DESIGNS = {
  "build-sheet":  "The Build Sheet",
  "pad-strap":    "Pad & Strap",
  "inventory":    "The Inventory",
  "soft-landing": "Soft Landing",
};

/* Tokens that land inside the calculator's JavaScript. They must be numbers,
   or the page would ship with a syntax error that no test would catch. */
const NUMERIC = new Set(["rate_2", "rate_3", "rate_4", "min_hours", "deposit_pct", "deposit_flat_num",
  "per_mile", "per_cuft", "pack_partial", "pack_full", "peak_uplift"]);

/* Fields the business may legitimately not have yet. Left empty they render
   as the ruled blank the design draws, which reads as "to be filled in"
   rather than as a broken page. Everything else is required. */
const OPTIONAL = new Set([
  "rate_caveat", "social_note", "rev1_detail", "rev2_detail", "rev3_detail", "rates_are_estimates",
  "usdot", "mc", "state_reg", "fv_deductible", "fv_per_1000",
  "late_minutes", "late_credit", "claim_ack_days", "claim_settle",
  "faq_2bed_low", "faq_2bed_high", "deposit_amount", "reply_hours",
  "moves_completed", "years_running",
  "crew_1_name", "crew_2_name", "crew_3_name",
]);

/* Fields where the surrounding sentence already supplies the label or unit. */
/* Empty means "leave nothing behind", not "draw a ruled blank". */
const SILENT = new Set(["rate_caveat", "social_note", "rev1_detail", "rev2_detail", "rev3_detail"]);

const STRIP = new Set([
  "usdot", "mc", "state_reg", "fv_deductible", "fv_per_1000",
  "late_minutes", "claim_ack_days", "reply_hours",
]);

const BLANK = '<span class="blank">&nbsp;</span>';

/* These three blanks sit inside an <h3>. Left as a bare rule the heading has
   no accessible name, so a screen reader announces "heading level 3" and
   nothing else, and search engines see an empty heading. The ruled blank
   still draws; the words beside it are read aloud but never shown. */
const HEADING_BLANKS = new Set(["crew_1_name", "crew_2_name", "crew_3_name"]);
const HIDDEN_LABEL = '<span class="vh">Name to be added</span>';
const VISUALLY_HIDDEN_CSS =
  "\n.vh{position:absolute;width:1px;height:1px;margin:-1px;padding:0;" +
  "overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}\n" +
  /* The designs give rows a class with display:flex or display:grid, and a
     class beats the browser's own [hidden] rule. Without this, every
     `el.hidden = true` in the estimator silently does nothing and a stale
     distance stays on screen next to "we do not have that one on file". */
  "[hidden]{display:none !important}\n";

/* 07:00 -> 7am, 20:00 -> 8pm, 13:30 -> 1:30pm */
const hhmm = (t) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t));
  if (!m) die(`Opening hours must look like 07:00. Got "${t}".`);
  const h = +m[1], mi = +m[2];
  if (h > 23 || mi > 59) die(`"${t}" is not a real time.`);
  const suffix = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return mi ? `${h12}:${m[2]}${suffix}` : `${h12}${suffix}`;
};

const esc = (v) =>
  String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;")
           .replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function die(msg) {
  console.error("\n  Build stopped: " + msg + "\n");
  process.exit(1);
}

// ---------------------------------------------------------------- content
/* Trim every string on the way in. A trailing space pasted into the editor
   used to reach canonical, og:url, the sitemap and the JSON-LD. */
const trimDeep = (v) =>
  typeof v === "string" ? v.trim()
  : Array.isArray(v) ? v.map(trimDeep)
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trimDeep(x)]))
  : v;
const content = trimDeep(JSON.parse(readFileSync(join(ROOT, "content/site.json"), "utf8")));
const { design, site, business, rates, social, fields, forms, photos } = content;

for (const [key, val] of Object.entries({ site, business, rates, social, fields, forms, photos }))
  if (!val || typeof val !== "object")
    die(`content/site.json is missing the "${key}" section, or it is not an object.`);

if (!Array.isArray(business.areas_served) || !business.areas_served.length)
  die(`"business.areas_served" has to be a list of town names; Google reads it.`);

if (!/^https:\/\/[^\s/]+\/?$/.test(site.url))
  die(`"Website address" should be just the domain, like https://nicemovesmichigan.com, got "${site.url}"`);

/* A rate of 0 is not a rate. The old code divided deposit_percent by 100
   before checking it, and "" / 100 is 0 in JavaScript, so clearing the box
   published a $0 deposit without a word of complaint. */
const num = (v, label, { min = 0, max = Infinity, integer = false } = {}) => {
  if (typeof v !== "number" || !Number.isFinite(v))
    die(`"${label}" has to be a number. Got ${JSON.stringify(v)}.`);
  if (v <= min) die(`"${label}" has to be more than ${min}. Got ${v}.`);
  if (v > max) die(`"${label}" cannot be more than ${max}. Got ${v}.`);
  if (integer && !Number.isInteger(v)) die(`"${label}" has to be a whole number. Got ${v}.`);
  return v;
};
num(rates.two_movers_hourly,   "Two movers and a truck, per hour");
num(rates.three_movers_hourly, "Three movers and a truck, per hour");
num(rates.four_movers_hourly,  "Four movers and a truck, per hour");
num(rates.minimum_hours,       "Minimum hours charged", { max: 24 });
for (const [key, label] of [["title", "Browser tab and Google headline"],
                            ["description", "Google description"],
                            ["business_name", "Business name"]])
  if (!String(site[key] || "").trim())
    die(`"${label}" is empty. Google shows it, so the page cannot go out without it.`);

num(rates.long_distance_per_mile,       "Long distance: per mile");
num(rates.long_distance_per_cubic_foot, "Long distance: per cubic foot of furniture");
num(rates.packing_kitchen_percent,      "Packing just the kitchen, percent added", { max: 100 });
num(rates.packing_full_percent,         "Packing everything, percent added", { max: 200 });
if (typeof rates.peak_season_percent !== "number" || rates.peak_season_percent < 0 || rates.peak_season_percent > 100)
  die(`"Busy season, percent added" has to be a number from 0 to 100. Got ${JSON.stringify(rates.peak_season_percent)}.`);

if (!["percent", "flat"].includes(rates.deposit_type))
  die(`"How the deposit is worked out" must be either percent or flat. Got "${rates.deposit_type}".`);
if (rates.deposit_type === "flat") {
  /* The calculator multiplies, so it needs the number, not the words. "$150"
     used to reach it as a 0 percent deposit and every quote said "Deposit $0"
     under an FAQ promising $150. */
  const flat = Number(String(rates.deposit_flat || "").replace(/[$,\s]/g, ""));
  if (!Number.isFinite(flat) || flat <= 0)
    die(`The deposit is set to a flat amount, so "Deposit, flat amount" has to be a dollar figure like $150. Got "${rates.deposit_flat}".`);
} else {
  num(rates.deposit_percent, "Deposit, as a percentage", { max: 100 });
}

/* The old site published two different phone numbers, one in the copy and a
   different one behind the call button. Two fields here could recreate that
   exactly, so they have to agree. */
const digits = (v) => String(v).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
if (digits(business.phone_display) !== digits(business.phone_e164))
  die(`"Phone, as written on the page" (${business.phone_display}) and ` +
      `"Phone, for the tap-to-call button" (${business.phone_e164}) are different numbers. ` +
      `That is the bug the old site had.`);
if (!/^\+1\d{10}$/.test(business.phone_e164))
  die(`"Phone, for the tap-to-call button" must look like +15863356990. Got "${business.phone_e164}".`);

for (const [key, entry] of Object.entries(social)) {
  if (!entry.live) continue;
  if (!/^https:\/\/\S+$/.test(entry.url || ""))
    die(`The ${key} profile is ticked live but its link is "${entry.url}". ` +
        `It has to start with https:// or it will not work.`);
}

const formSends = forms.netlify === true || !!forms.endpoint;
if (forms.netlify === true && forms.endpoint)
  die(`Pick one place for quote requests: tick "Use Netlify's built-in forms" or fill in a form endpoint, not both.`);
if (!site.noindex && !formSends)
  die(`The site is set to appear on Google, but the quote form has nowhere to send. ` +
      `Set up the form (README, "Making the form send") before unticking "Keep out of Google".`);

if (formSends && !forms.netlify && !forms.subject)
  die(`"Subject line on the email you receive" cannot be empty once a form endpoint is set.`);

if (!DESIGNS[design])
  die(`"design" is "${design}". It has to be one of: ${Object.keys(DESIGNS).join(", ")}`);

const tmplPath = join(ROOT, "templates", `${design}.html`);
let tpl;
try { tpl = readFileSync(tmplPath, "utf8"); }
catch { die(`no template at templates/${design}.html`); }

const depositFlat = rates.deposit_type === "flat"
  ? Number(String(rates.deposit_flat).replace(/[$,\s]/g, "")) : 0;
const depositWords = rates.deposit_type === "flat"
  ? `$${depositFlat.toLocaleString("en-US")}` : `${rates.deposit_percent} percent`;

const notLive = Object.keys(social).filter((k) => !(social[k].live && social[k].url));

/* Digits only, whatever the owner typed: the page prints "USDOT" itself, and
   Google's copy of the number has to match the page's. */
const cleanId = (v) => String(v || "").trim().replace(/^(usdot|mc|dot|mpsc)\s*[#:]?\s*/i, "");
for (const k of ["usdot", "mc", "state_reg"]) if (k in fields) fields[k] = cleanId(fields[k]);
for (const n of [1, 2, 3]) fields[`rev${n}_initial`] = String(fields[`rev${n}_name`] || "").trim().charAt(0).toUpperCase();

/* One flat lookup for every {{token}} in the templates. */
const values = {
  phone_display: business.phone_display,
  phone_e164:    business.phone_e164,
  email:         business.email,
  addr_street:   business.address_street,
  addr_city:     business.address_city,
  /* Opening hours used to be written into the markup AND into the structured
     data, so editing one left Google disagreeing with the page. */
  hours_line:    `${hhmm(business.opens)} to ${hhmm(business.closes)}`,
  /* The FAQ used to carry its own deposit wording, which could contradict the
     calculator on the same page. It is derived now. */
  /* Written once, read by the questions section and the calculator, so a
     flat deposit and a percentage can never end up contradicting each other
     on the same page. */
  deposit_amount: depositWords,
  /* Shown only while the business is still running on market estimates.
     Tick "these are my own rates" in the editor and it disappears, instead
     of a disclaimer that contradicts the price forever. */
  /* Each photograph and the words that describe it, so swapping a stock
     frame for one of the crew's own also updates what a screen reader and
     Google are told it shows. */
  ...Object.fromEntries(Object.entries(photos).flatMap(([role, p]) => [
    [`photo_${role}`, p.file],
    [`photo_${role}_alt`, p.alt],
  ])),
  headline:      site.headline,
  intro:         site.intro,
  rate_caveat:   rates.are_estimates
                   ? "The figures here are Metro Detroit market rates, not a quote for your move. "
                   : "",
  rates_are_estimates: rates.are_estimates ? "yes" : "",
  /* Replaces a sentence that told the customer which profile the owner
     ought to claim first. It disappears on its own once any profile is up. */
  social_note:   notLive.length === Object.keys(social).length ? "We are setting these up now." : "",
  rate_2:        rates.two_movers_hourly,
  rate_3:        rates.three_movers_hourly,
  rate_4:        rates.four_movers_hourly,
  min_hours:     rates.minimum_hours,
  deposit_pct:   rates.deposit_type === "flat" ? 0 : rates.deposit_percent / 100,
  deposit_flat_num: depositFlat,
  per_mile:      rates.long_distance_per_mile,
  per_cuft:      rates.long_distance_per_cubic_foot,
  pack_partial:  rates.packing_kitchen_percent / 100,
  pack_full:     rates.packing_full_percent / 100,
  peak_uplift:   rates.peak_season_percent / 100,
  ...fields,
};

/* A block marked data-needs="usdot" is removed outright when that field is
   empty, instead of printing a ruled blank. A blank is right for a figure the
   reader can see is pending ("$____ per $1,000"); it is wrong for a claim,
   because "USDOT ____  Licensed for interstate work" reads as a licence the
   business does not have. Fill the field in the editor and the block returns
   by itself. Several names means every one has to be filled. */
function dropUnfilled(src, attr = "data-needs", isEmpty = null) {
  const empty = isEmpty || ((n) => {
    const v = values[n];
    return v === "" || v === null || v === undefined;
  });
  let out = src;
  for (let guard = 0; ; guard++) {
    if (guard > 400) die(`${attr}: ran away, most likely an unclosed tag`);
    const m = new RegExp(`<([a-z]+)\\b[^>]*?\\s${attr}="([^"]*)"[^>]*>`, "i").exec(out);
    if (!m) return out;
    const [full, tag, list] = m;
    const names = list.trim().split(/\s+/).filter(Boolean);
    if (attr === "data-needs") {
      const bad = names.filter((n) => !(n in values));
      if (bad.length) die(`data-needs asks for fields site.json does not have: ${bad.join(", ")}`);
    }
    if (full.endsWith("/>")) die(`${attr} on a self-closing <${tag}> has nothing to remove`);

    if (names.some(empty)) {
      const token = new RegExp(`<${tag}\\b|</${tag}>`, "gi");
      token.lastIndex = m.index;
      let depth = 0, end = -1, hit;
      while ((hit = token.exec(out))) {
        if (hit[0][1] === "/") { if (--depth === 0) { end = hit.index + hit[0].length; break; } }
        else depth++;
      }
      if (end < 0) die(`${attr} on <${tag}> never closes`);
      out = out.slice(0, m.index) + out.slice(end);
    } else {
      out = out.slice(0, m.index) +
            full.replace(new RegExp(`\\s*${attr}="[^"]*"`), "") +
            out.slice(m.index + full.length);
    }
  }
}
/* A header chip marked data-social="google" is removed until that profile is
   ticked live in the editor. The footer can afford to list a profile that is
   not up yet, next to a line saying so; the header cannot, because five
   href="#" chips next to the phone number read as a broken site. Tick it live
   and the chip appears in the header by itself. */
const tplReady = dropUnfilled(
  dropUnfilled(tpl),
  "data-social",
  (key) => !(social[key] && social[key].live && social[key].url),
);
const tplFinal = dropUnfilled(tplReady, "data-social-off",
  (key) => !!(social[key] && social[key].live && social[key].url));

// ------------------------------------------------------------ substitution
const missing = [];
const unknown = [];

let page = tplFinal
  .replace(/\{\{social:(\w+)\}\}/g, (_, key) => {
    const entry = social[key];
    if (!entry) { missing.push(`social.${key}`); return ""; }
    // A profile that does not exist yet stays visibly not-live rather than
    // becoming a link to nowhere.
    return entry.live && entry.url
      ? `href="${esc(entry.url)}" target="_blank" rel="noopener"`
      /* No href: an anchor without one is skipped by Tab, so a keyboard user
         is never sent to "#" (the top of the page) by a profile not set up. */
      : 'aria-disabled="true"';
  })
  /* {{name|the design's own wording}} lets a field be optional WITHOUT
     leaving a hole: empty falls back to what the template already said.
     That is how the hero headline stays different on each design until the
     business decides it wants one line of its own everywhere. */
  .replace(/\{\{(~?)([a-z0-9_]+)\|([^}]*)\}\}/g, (_, optional, name, fallback) => {
    const raw = values[name];
    const empty = raw === "" || raw === null || raw === undefined;
    return empty ? fallback : esc(raw);
  })
  .replace(/\{\{(~?)([a-z0-9_]+)\}\}/g, (_, optional, name) => {
    if (!(name in values)) { unknown.push(name); return ""; }
    const raw = values[name];
    const empty = raw === "" || raw === null || raw === undefined;

    if (empty) {
      // prose that simply disappears when it does not apply
      if (SILENT.has(name)) return "";
      if (optional || OPTIONAL.has(name))
        return HEADING_BLANKS.has(name) ? BLANK + HIDDEN_LABEL : BLANK;
      missing.push(name);
      return "";
    }
    /* The template already prints "USDOT", the dollar sign and the word
       "minutes". Somebody filling the form in will naturally type them too,
       so strip them rather than publish "USDOT USDOT 3918274". */
    if (STRIP.has(name)) {
      const cleaned = String(raw).trim()
        .replace(/^(usdot|mc|dot)\s*[#:]?\s*/i, "")
        .replace(/^\$\s*/, "")
        .replace(/\s*(minutes|minute|mins|min|hours|hour|hrs|business days|days|day)\.?$/i, "")
        .trim();
      if (!cleaned) { missing.push(name); return ""; }
      return esc(cleaned);
    }
    if (NUMERIC.has(name)) {
      if (typeof raw !== "number" || !Number.isFinite(raw))
        die(`"${name}" has to be a number, got ${JSON.stringify(raw)}. ` +
            `It is used inside the price calculator.`);
      return String(raw);
    }
    return esc(raw);
  });

if (unknown.length)
  die(`the template asks for fields that site.json does not have: ${[...new Set(unknown)].join(", ")}`);
if (missing.length)
  die(`these fields are required and are empty: ${[...new Set(missing)].join(", ")}`);

const leftover = page.match(/\{\{[^}]*\}\}/g);
if (leftover) die(`tokens were left unreplaced: ${[...new Set(leftover)].join(", ")}`);


// ------------------------------------------------------------- the form
/* The designs ship the quote form with validation and a success panel but
   no destination. Give it one in content/site.json and it posts for real;
   leave it empty and the page keeps saying plainly that nothing was sent,
   which is the only honest thing to show. A form that looks like it worked
   and quietly drops the lead is worse than no form at all. */
const FIELD_NAMES = {
  qname: "Name", qphone: "Phone", qemail: "Email",
  qfrom: "Moving from", qto: "Moving to", qsize: "Home size",
  qdate: "Move date", qheavy: "Heavy, fragile or awkward",
};

for (const [id, label] of Object.entries(FIELD_NAMES)) {
  const re = new RegExp(`(<(?:input|select|textarea)\\b)([^>]*\\bid="${id}")`, "g");
  const before = page;
  page = page.replace(re, `$1 name="${label}"$2`);
  if (page === before) die(`the form field "${id}" was not found in ${design}`);
}
// Formspree and most endpoints treat a field called _gotcha as the spam trap.
page = page.replace('id="qcap" name="captcha"', 'id="qcap" name="_gotcha"');

/* Give the form a method even when it has nowhere to go. Without one, a
   submit that escapes the JavaScript handler reloads the page with the
   visitor's name and phone number in the address bar. */
page = page.replace(/(<form[^>]*\bid="(?:rqForm|quoteForm)")(?![^>]*\bmethod=)/,
  '$1 method="POST"');

const SUCCESS_LINE =
  /form\.style\.display\s*=\s*'none';\s*sent\.classList\.add\('show'\);\s*sent\.focus\(\);/;

/* The calculator summary is filled in by script, but it has to exist in the
   HTML as built: Netlify reads the form's fields when the site is published
   and silently drops any field it did not see then. */
page = page.replace(/(<form[^>]*\bid="(?:rqForm|quoteForm)"[^>]*>)/,
  `$1<input type="hidden" name="From the price calculator" value="">`);

if (formSends) {
  if (forms.netlify === true) {
    /* Netlify finds this form when it publishes the site, stores each request
       and emails it to the address set under Forms > notifications. */
    page = page.replace(/(<form[^>]*\bid="(?:rqForm|quoteForm)")/,
      `$1 name="quote" action="/" data-netlify="true" netlify-honeypot="_gotcha"`);
    page = page.replace(/(<form[^>]*\bid="(?:rqForm|quoteForm)"[^>]*>)/,
      `$1<input type="hidden" name="form-name" value="quote">`);
  } else {
    if (!/^https:\/\/\S+$/.test(forms.endpoint))
      die(`forms.endpoint must be an https address, got "${forms.endpoint}"`);
    page = page.replace(/(<form[^>]*\bid="(?:rqForm|quoteForm)")/,
      `$1 action="${esc(forms.endpoint)}"`);
    page = page.replace(/(<form[^>]*\bid="(?:rqForm|quoteForm)"[^>]*>)/,
      `$1<input type="hidden" name="_subject" value="${esc(forms.subject)}">`);
  }

  if (!SUCCESS_LINE.test(page)) die(`could not find the form's success step in ${design}`);
  page = page.replace(SUCCESS_LINE, "NM_send(form, sent);");

  const FAIL_HTML = '<h3>That did not send.</h3><p>Something went wrong at our end, and we would rather tell you than lose your details. Call or text <a href="tel:' + esc(business.phone_e164) + '">' + esc(business.phone_display) + '</a>, or go back and try again. Everything you typed is still there.</p><p><button type="button" class="ghost-btn" data-retry>Back to the form</button></p>';
  page = page.replace("</script>", `
function NM_send(form, sent){
  var restore = sent.innerHTML;
  form.style.display = 'none';
  sent.classList.add('show');
  sent.innerHTML = '<h3>Sending your details</h3>';
  sent.focus();
  var netlify = form.hasAttribute('data-netlify') || !!form.querySelector('input[name="form-name"]');
  fetch(netlify ? '/' : form.action, netlify ? {
    method: 'POST',
    body: new URLSearchParams(new FormData(form)).toString(),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
  } : {
    method: 'POST',
    body: new FormData(form),
    headers: { 'Accept': 'application/json' }
  }).then(function(r){
    if (!r.ok) throw new Error('HTTP ' + r.status);
    sent.innerHTML = restore;
  }).catch(function(){
    sent.innerHTML = ${JSON.stringify(FAIL_HTML).replace(/</g, "\\u003c")};
    sent.querySelector('[data-retry]').addEventListener('click', function(){
      sent.classList.remove('show');
      sent.innerHTML = restore;
      form.style.display = '';
      var first = form.querySelector('input:not([type=hidden]):not([tabindex="-1"])');
      if (first) first.focus();
    });
  });
}
</script>`);

  page = page.replace(
    "This is a design demonstration, so nothing was actually sent. On the live site you would get a text back with your price.",
    "We have it. You will get a text or call back on the number you gave us, with your price.");
  page = page.replace(
    "This is a design demonstration, so nothing was sent anywhere. On the live site this is where the confirmation would appear.",
    "We have it. You will get a text or call back on the number you gave us, with your price.");
} else {
  console.warn(
    "\n  WARNING: no form service is set (Netlify forms or an endpoint), so the quote form sends nowhere.\n" +
    "  The page says so in as many words, but do not go live like this.\n" +
    "  See 'Making the form send' in the README.\n");
}


/* Carry the calculator's answers into the quote form.
   Somebody spends two minutes telling the estimator where they are moving,
   how big the place is, whether there are stairs and what is heavy, then
   clicks through to the form and is asked to type it all again. Most people
   do not. The form also never asked about stairs or packing at all, so the
   business lost the two answers that move a price the most. */
page = page.replace("</script>", `
(function(){
  var form = document.getElementById('rqForm') || document.getElementById('quoteForm');
  if (!form || !window.NM) return;

  var summary = form.querySelector('input[name="From the price calculator"]');

  function labelOf(list, id){
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].label;
    return '';
  }

  /* Don't go back to "fill only empty fields". The calculator updates on
     every keystroke, so the first letter of "Sterling Heights" landed in the
     form and froze there as "S", and a changed origin or size never reached
     it. Each field follows the calculator for as long as it still holds what
     was last put there; once the visitor types over it, it is theirs. */
  var auto = {};
  function follow(el, value){
    if (!el || !value) return;
    var mine = auto[el.id];
    if (el.value === '' || el.value === mine){ el.value = value; auto[el.id] = value; }
  }

  function fill(){
    if (!engaged) return;
    var S = NM.state;
    follow(document.getElementById('qfrom'), NM.find(S.from) || S.from);
    follow(document.getElementById('qto'), NM.find(S.to) || S.to);
    follow(document.getElementById('qdate'), S.date);

    /* The calculator says "3 bedroom", the dropdown says "Three bedroom".
       Matched on plain text, not a regex: a regex here lives inside a
       template literal, where \\b is a backspace, and the word boundaries
       silently became control characters. Keep these in step with the
       dropdown's options and with NM.SIZES. */
    var SIZE_MATCH = {
      studio: 'studio', '1bed': 'one bedroom', '2bed': 'two bedroom',
      '3bed': 'three bedroom', '4bed': 'four bedroom', office: 'office'
    };
    var sel = document.getElementById('qsize');
    if (sel && S.size && SIZE_MATCH[S.size]){
      for (var j = 0; j < sel.options.length; j++){
        if (sel.options[j].text.toLowerCase().indexOf(SIZE_MATCH[S.size]) === 0){
          follow(sel, sel.options[j].value); break;
        }
      }
    }

    var bits = [];
    var q = NM.quote();
    if (q && q.from && q.to) bits.push('Route: ' + q.from + ' to ' + q.to + ' (' + Math.round(q.dist) + ' miles)');
    if (S.size)   bits.push('Size: ' + labelOf(NM.SIZES, S.size));
    if (S.access) bits.push('Access: ' + labelOf(NM.ACCESS, S.access));
    /* The radio labels answer "do you want us to pack?" in the customer's
       voice, so "No, we will pack" means the customer is packing. Reused
       as-is in this summary it reads to whoever quotes the job as though
       Nice Moves is packing, which is the opposite. Say it from the
       office's side instead. Keep the ids in step with NM.PACK. */
    var PACK_FOR_OFFICE = {
      none: 'Customer packs', part: 'We pack the kitchen', all: 'We pack everything'
    };
    if (S.pack)   bits.push('Packing: ' + (PACK_FOR_OFFICE[S.pack] || labelOf(NM.PACK, S.pack)));
    if (S.heavy && S.heavy.length)
      bits.push('Heavy: ' + S.heavy.map(function(h){ return labelOf(NM.HEAVY, h); }).join(', '));
    if (q && q.mid) bits.push('Estimate shown: ' + NM.money(q.low) + ' to ' + NM.money(q.high));
    summary.value = bits.join(' | ');
  }

  /* Run it whenever the calculator changes, not only when the form is
     touched. fill() never overwrites something already typed, so this is
     safe to call often, and it means the answers are waiting however the
     visitor reaches the form: clicking the button, scrolling, or tabbing. */
  /* nm:change fires after every recalculation, including the ones a click
     causes (a suggestion picked from the list, a size button in the hero),
     which raise no input event. The submit listener is on document in the
     capture phase so it runs before the form's own handler reads the form. */
  /* Nothing is carried until the visitor has actually used the calculator.
     Its starting values (our own town as "from", ground floor, no packing)
     are defaults, not answers, and arrived in the form as if they were. */
  var engaged = false;
  ['input', 'change', 'click'].forEach(function(type){
    document.addEventListener(type, function(e){
      if (e.target.closest && e.target.closest('#estimate, .sizepick')) engaged = true;
    }, true);
  });
  document.addEventListener('nm:change', fill);
  document.addEventListener('change', fill);
  document.addEventListener('submit', fill, true);
  fill();
})();
</script>`);

// --------------------------------------------------------- document shell
/* The templates carry their own <title>, <style>, font <link>s and <script>
   inline, in that order. Split them out so the result is a valid document
   with a real <head>, instead of metadata stranded in the body. */
const styleAt = page.indexOf("<style>");
const styleEnd = page.indexOf("</style>") + "</style>".length;
const scriptAt = page.indexOf("<script>");
if (styleAt < 0 || scriptAt < 0) die("template is missing its <style> or <script> block");

const preamble = page.slice(0, styleAt);
const css      = page.slice(styleAt, styleEnd)
                     .replace("</style>", VISUALLY_HIDDEN_CSS + "</style>");
const body     = page.slice(styleEnd, scriptAt);
const script   = page.slice(scriptAt);

let fontLinks = [...preamble.matchAll(/<link [^>]*>/g)].map((m) => m[0]).join("\n  ");
/* The designs preconnect to fonts.gstatic.com (where the font files live) but
   not to fonts.googleapis.com (where the render-blocking stylesheet lives), so
   the first, blocking request still pays a full connection setup. */
if (fontLinks.includes("fonts.googleapis.com") && !fontLinks.includes('preconnect" href="https://fonts.googleapis.com')) {
  fontLinks = '<link rel="preconnect" href="https://fonts.googleapis.com">\n  ' + fontLinks;
}
const themeMatch = preamble.match(/<meta name="theme-color" content="([^"]+)">/);
const themeColor = themeMatch ? themeMatch[1] : "#16181A";

const url = site.url.replace(/\/+$/, "");

/* Structured data. Google reads this to build the local listing. There is
   deliberately no aggregateRating: inventing one is a manual-action risk,
   and the reviews on the page are not posted anywhere independent yet. */
const jsonld = {
  "@context": "https://schema.org",
  "@type": "MovingCompany",
  name: site.business_name,
  description: site.description,
  url: url + "/",
  telephone: business.phone_e164,
  email: business.email,
  /* Follows whichever photograph is set as the hero, so swapping it also
     changes the picture Google and every chat app show. */
  image: `${url}/${photos.hero.file}`,
  logo: `${url}/apple-touch-icon.png`,
  priceRange: "$$",
  address: {
    "@type": "PostalAddress",
    streetAddress: business.address_street,
    addressLocality: business.address_locality,
    addressRegion: business.address_region,
    postalCode: business.address_postal_code,
    addressCountry: "US",
  },
  areaServed: business.areas_served.map((name) => ({ "@type": "City", name })),
  openingHoursSpecification: [{
    "@type": "OpeningHoursSpecification",
    dayOfWeek: ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"],
    opens: business.opens,
    closes: business.closes,
  }],
};
if (fields.usdot) jsonld.identifier = `USDOT ${fields.usdot}`;
const sameAs = Object.values(social).filter((p) => p.live && p.url).map((p) => p.url);
if (sameAs.length) jsonld.sameAs = sameAs;

/* The FAQ answers already sit on the page as <details>/<summary>. Reading them
   back out of the finished body, rather than keeping a second copy here, is
   what stops the structured data and the visible text drifting apart. An
   answer still showing a ruled blank is left out: publishing "we reply within
   [blank] hours" as a machine-readable fact is worse than publishing nothing.
   Google stopped showing FAQ rich results for ordinary businesses, so this is
   here to be read by assistants and answer engines, not for a snippet. */
const faqEntries = [...body.matchAll(/<details[^>]*>\s*<summary[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)]
  .map(([, q, a]) => {
    const clean = (s) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ")
      .replace(/\s+/g, " ").trim();
    return { question: clean(q), answer: clean(a), incomplete: /class="blank"/.test(a) };
  })
  .filter((e) => e.question && e.answer && !e.incomplete);

const faqLd = faqEntries.length ? {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqEntries.map((e) => ({
    "@type": "Question",
    name: e.question,
    acceptedAnswer: { "@type": "Answer", text: e.answer },
  })),
} : null;

/* JSON.stringify leaves "<" alone, so a value containing </script> would end
   the block early and spill the rest of the JSON into the page as markup.
   Escaping it keeps the JSON valid and the element closed. */
const ldSafe = (o) => JSON.stringify(o, null, 2)
  .replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
const jsonldSafe = ldSafe(jsonld);
const faqSafe = faqLd ? ldSafe(faqLd) : null;

const doc = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(site.title)}</title>
  <meta name="description" content="${esc(site.description)}">
  <link rel="canonical" href="${esc(url)}/">${site.noindex ? `
  <meta name="robots" content="noindex, nofollow">` : ""}
  <meta name="theme-color" content="${esc(themeColor)}">
  <link rel="icon" href="favicon.svg" type="image/svg+xml">
  <link rel="icon" href="favicon-48.png" sizes="48x48" type="image/png">
  <link rel="apple-touch-icon" href="apple-touch-icon.png">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="en_US">
  <meta property="og:site_name" content="${esc(site.business_name)}">
  <meta property="og:title" content="${esc(site.title)}">
  <meta property="og:description" content="${esc(site.description)}">
  <meta property="og:url" content="${esc(url)}/">
  <meta property="og:image" content="${esc(url)}/${esc(photos.hero.file)}">
  <meta property="og:image:alt" content="${esc(photos.hero.alt)}">
  <meta name="twitter:card" content="summary_large_image">
  ${fontLinks}
  <script type="application/ld+json">${jsonldSafe}</script>${faqSafe ? `
  <script type="application/ld+json">${faqSafe}</script>` : ""}
  ${css}
</head>
<body>
${body.trim()}
${script}
</body>
</html>
`;

// ------------------------------------------------------------------ write
rmSync(DIST, { recursive: true, force: true });
mkdirSync(join(DIST, "img"), { recursive: true });
writeFileSync(join(DIST, "index.html"), doc);

/* The editor can delete and rename files in img/. Without this the build
   happily ships a page whose hero photo 404s. */
const wanted = [...new Set([...page.matchAll(/src="(img\/[^"]+)"/g)].map((m) => m[1]))];
const absent = wanted.filter((p) => !existsSync(join(ROOT, p)));
if (absent.length)
  die(`the page needs images that are not in the img folder: ${absent.join(", ")}. ` +
      `If they were renamed or deleted in the editor, put them back.`);

for (const f of readdirSync(join(ROOT, "img"), { withFileTypes: true })) {
  if (!f.isFile() || f.name.startsWith(".")) continue;
  copyFileSync(join(ROOT, "img", f.name), join(DIST, "img", f.name));
}

copyFileSync(join(ROOT, "favicons", `${design}.svg`), join(DIST, "favicon.svg"));
copyFileSync(join(ROOT, "favicons", `${design}-48.png`), join(DIST, "favicon-48.png"));
copyFileSync(join(ROOT, "favicons", `${design}-180.png`), join(DIST, "apple-touch-icon.png"));

/* While the site is parked somewhere that is not its real address, or is
   still missing its carrier numbers, keeping it out of search is the point.
   An indexed preview competes with the business's own listing and sends
   people to a form that goes nowhere. */
writeFileSync(join(DIST, "robots.txt"), site.noindex
  ? `User-agent: *\nDisallow: /\n`
  : `User-agent: *\nAllow: /\n\nSitemap: ${url}/sitemap.xml\n`);

writeFileSync(join(DIST, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  `  <url><loc>${url}/</loc><changefreq>monthly</changefreq><priority>1.0</priority></url>\n` +
  `</urlset>\n`);

/* A plain-text summary for AI assistants and agents that fetch the site.
   Worth being straight about this: it is not a ranking factor and the major
   search crawlers ignore it. What actually gets a business quoted by an AI
   answer is on the page already — real headings, the structured data above,
   and questions answered in full sentences. This costs nothing and some
   agents do read it. */
const r = content.rates;
writeFileSync(join(DIST, "llms.txt"),
`# ${site.business_name}

> ${site.description}

Movers based in ${business.address_locality}, ${business.address_region}. \
Local moves charged by the hour; long-distance priced on distance and volume.

## Contact
- Phone and text: ${business.phone_display} (${business.phone_e164})
- Email: ${business.email}
- Address: ${business.address_street}, ${business.address_city}
- Crews work ${business.opens} to ${business.closes}; phone answered any hour

## Rates
- Two movers and a truck: $${r.two_movers_hourly} per hour
- Three movers and a truck: $${r.three_movers_hourly} per hour
- Four movers and a truck: $${r.four_movers_hourly} per hour
- Minimum ${r.minimum_hours} hours, travel to you included
- Deposit ${depositWords}, taken off the final bill
- Long distance: $${r.long_distance_per_mile.toFixed(2)} a mile plus $${r.long_distance_per_cubic_foot.toFixed(2)} a cubic foot; between 100 and 200 miles the price blends from hourly to long distance
- Included: truck, fuel, quilted pads, shrink wrap, straps, dollies, floor
  protection, beds dismantled and rebuilt, a written inventory signed at both ends

## Areas served
${business.areas_served.join(", ")}

## Services
Local moves, out-of-state moves, packing and unpacking, safes and pianos,
single heavy items, furniture assembly, storage between closings, car hauling,
move-out cleaning.

## Notes
${r.are_estimates ? "- Prices shown are market estimates for Metro Detroit, not yet the business's own.\n" : ""}- ${url}/
`);



if (site.noindex)
  console.log("\n  NOTE: this build is set to stay out of search (site.noindex).\n" +
              "  Turn it off in the editor when the real domain is live.\n");

const kb = (s) => (Buffer.byteLength(s) / 1024).toFixed(0) + " KB";
console.log(`
  Built "${DESIGNS[design]}"  ->  dist/
    index.html    ${kb(doc)}
    images        ${readdirSync(join(DIST, "img")).length} files
    extras        favicon.svg + PNG icons, robots.txt, sitemap.xml, llms.txt
    live at       ${url}/
`);

