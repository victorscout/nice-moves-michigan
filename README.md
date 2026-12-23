# Nice Moves Michigan, website

Four finished designs. One is live at a time; switching between them is one
word in a settings file. The business's own facts — phone, rates, license
numbers, reviews — live in a separate file that a non-technical person edits
through a web form, so nobody has to touch HTML to change a price.

```
content/site.json     every fact on the page. This is the only file that changes day to day.
.pages.yml            turns that file into a web form with labeled boxes.
templates/            the four designs. Leave alone unless you are redesigning.
img/                  the photographs.
build.mjs             puts content into a design and writes dist/.
dist/                 what gets served. Generated — never edit, never commit.
```

---

## Before anything else: two lines to change

In `content/site.json`:

```json
"url":   "https://nicemovesmichigan.com",
"email": "Nicemoves25@gmail.com",
```

The URL is a placeholder for a domain nobody owns yet; the email is Carlos's real one. The URL feeds the
sitemap, the canonical tag and the Google listing data, so a wrong one
quietly costs search ranking. Set the email in step 2 below, once the
mailbox actually exists.

---

## Putting it live

The order matters more than it looks. Done in the wrong one you publish a
site with a dead form, an email address that bounces, and missing carrier
numbers, and you cannot take those back from anyone who saw them.

**1. Buy the domain.** [Cloudflare Registrar](https://dash.cloudflare.com)
sells at cost with free WHOIS privacy and no renewal price jump. Porkbun is
the good alternative.

**2. Email (optional for now).** The site uses Carlos's Gmail, Nicemoves25@gmail.com, which works as it is. If he later wants an address on the domain: Google Workspace or
Fastmail. Add the SPF, DKIM and DMARC records they give you at the same time.
Skip those three and the quotes this business sends will land in Gmail's spam
folder, which is a slow and invisible way to lose work. Then set
`business.email` in `content/site.json` to the address you just created.

**3. Put this folder in a GitHub repository.** Private is fine.

```bash
git init && git add . && git commit -m "Website"
gh repo create nice-moves-michigan --private --source=. --push
```

**4. Connect Cloudflare Pages.** Workers & Pages → Create → Pages → Connect to
Git. Then:

| Setting | Value |
| --- | --- |
| Framework preset | None |
| Build command | `npm run build` |
| Build output directory | `dist` |

You get a `*.pages.dev` address. **Turn on build notifications now** (the
project's Settings → Builds → Notifications), because from here on a bad
edit in the editor shows the owner a green "Saved" while the deploy quietly
fails and the old page stays up.

**5. Wire the form and send a real test lead** at that `*.pages.dev` address,
not on the live domain. Sign up at [formspree.io](https://formspree.io),
paste the endpoint into `forms.endpoint`, submit the form once, and confirm
the email arrives at the mailbox from step 2. Formspree verifies that address
on the first send, which is why the mailbox has to exist first.

**6. Fill in the carrier numbers.** USDOT and MC, through the editor. The
site advertises moves to six states, and a household goods carrier
advertising interstate work is required to show its USDOT number. Do this
before the domain is pointing at anything, not after.

**7. Now point the domain at it.** Pages → your project → Custom domains. Add
**both** `nicemovesmichigan.com` and `www.nicemovesmichigan.com`, then add a Redirect
Rule on the zone sending `www` to the bare domain with a 301. Without the
`www` entry, anyone who types it gets nothing; with both and no redirect, you
have the same site on two addresses competing with each other in search.

**8. Tell Google it exists.** Add the domain in
[Search Console](https://search.google.com/search-console), submit
`sitemap.xml`, and check the structured data is read without errors.

**9. Claim the Google Business Profile.** This outranks everything else here
for a local mover, and it takes days to verify, so start it as early as you
can even though it finishes last.

> **Check the address first.** The site carries `21366 Hall Rd, Unit 4166`.
> If that unit is a mailbox at a shipping store rather than a yard with
> trucks and a sign, do **not** list it as a storefront: Google does not
> allow mailbox addresses as business locations, movers are a category it
> scrutinizes hard, and a suspension takes weeks to appeal. In that case set
> the profile up as a service-area business with the address hidden. Either
> way the registered business name has to match the name on the listing.

**10. Hand it over.** Add the owner as a repo collaborator and point him at
pagescms.org.


## Making the form send

**Do this before you go live.** Out of the box the quote form validates and
shows a success panel but posts nowhere, and the build prints a warning
saying so. A form that looks like it worked and quietly drops the lead is
worse than no form.

1. Sign up at [formspree.io](https://formspree.io), create a form, and copy
   the endpoint. It looks like `https://formspree.io/f/abcdwxyz`.
2. Paste it into `forms.endpoint` in `content/site.json` (it is a box in the
   editor too, so the owner can change where leads go without you).
3. Submit the form once on the live site to confirm the first email arrives.
   Formspree asks you to verify the destination address on the first send.

Free covers 50 submissions a month, which is plenty for a mover. Basin and
Web3Forms work identically if you prefer one of those.

The build then does the rest: it names each field so the email reads "Moving
from: Sterling Heights" rather than "qfrom", renames the honeypot to the
`_gotcha` field spam filters expect, sets a subject line, and swaps the demo
wording for a real confirmation. If the send fails the panel says so and
gives the visitor the phone number, rather than pretending it worked.

Want the leads to go somewhere other than email, or no third party in the
middle? That is a Cloudflare Pages Function posting to Resend or Postmark,
about thirty lines, and `forms.endpoint` points at it instead.

## Giving the owner the editor

Go to **[pagescms.org](https://pagescms.org)**, sign in with GitHub, grant it
access to this one repository, and open it. It reads `.pages.yml` and shows
labeled boxes — "Two movers and a truck, per hour", "USDOT number", "Review
1: what they said". Saving commits to the repo, Cloudflare rebuilds, and the
change is live in about a minute.

Nothing to install, nothing to host, no cost.

Add the owner as a collaborator on the GitHub repo and he can use the same
editor with his own login. He never sees code.

If you would rather not use a third-party service, the same `content/site.json`
works with [Sveltia CMS](https://github.com/sveltia/sveltia-cms) self-hosted.
It needs a GitHub OAuth app, which is about twenty minutes of setup.

### What he can change

**The facts.** Phone, email, address, the three hourly rates, minimum hours,
the long-distance rates (per mile and per cubic foot), the packing and busy-season
percentages, the deposit (a percentage or a flat amount, his choice; the calculator
uses whichever he picks), USDOT and MC
numbers, the guarantee figures, the two-bedroom estimate, crew names,
the three reviews, and which social profiles are live. Ticking Google live
also removes the note saying the reviews are not on Google yet.

**The photographs.** All eleven, through an upload tab. Swapping a stock
frame for a picture of his own crew and trucks is the most valuable change
he can make to this site, so it is not locked away. Each photo has a
description beside it, which is what a blind visitor hears and what Google
reads, and the build will not publish a photo without one.

**The front-page headline and the line under it.** Left empty, each design
keeps its own wording. Type something and it replaces it on every design.

**Which of the four designs is running.**

### What he cannot change

The order of the sections and the body copy inside them. A bespoke page is
easy to wreck by retyping a paragraph at midnight, and none of that text
goes stale on its own. Those come back to you.

### Nothing in here can quietly go wrong

Every box is validated. Clearing a rate, breaking the phone format, ticking
a profile live without a proper link, deleting a photograph the page uses,
or leaving a photo without a description all stop the build with a message
naming the box in the words the editor uses. A stopped build leaves the
previous site up, untouched. That is why the build notifications in step 4
matter: without them a failed deploy is silent.

---

## Switching the design

Change one line in `content/site.json`:

```json
"design": "soft-landing"
```

Valid values: `build-sheet`, `pad-strap`, `inventory`, `soft-landing`. All
four carry the same facts, the same calculator and the same photographs.

---

## Running it locally

```bash
npm run build     # writes dist/
npm run serve     # builds, then serves at http://localhost:8080
npm run check     # builds, then validates the result
```

No dependencies to install. Node 18 or newer (plus python3 for `check`,
which every Mac already has).

`npm run check` runs 48 assertions over the built page: title and description
length, canonical, favicon, structured data, one H1 and no gaps in the
heading outline, alt text on every photo, width and height on every image,
one phone number throughout, no link pointing nowhere, every form field
labeled. It exits non-zero on failure, so it can gate a deploy. Worth
running after the owner edits anything.

---

## How the content gets in

`build.mjs` replaces `{{tokens}}` in the chosen template:

- `{{phone_display}}` and friends are required. Empty stops the build and
  names the field, rather than publishing a page with a hole in it.
- `{{~usdot}}` and the other tilde ones are optional. Empty renders the ruled
  blank the design draws, which reads as "not filled in yet".
- `{{social:google}}` becomes a real link only when that profile is ticked
  live. Otherwise it stays visibly grayed out instead of linking nowhere.

**The rates go into two places at once** — the printed rate card and the price
calculator's own rate table. That is deliberate: if they were separate, an
edit to one would leave the page quoting a figure the calculator contradicts.
Don't split them.

The build also writes `robots.txt`, `sitemap.xml`, `llms.txt`, a favicon
matching the live design, and Schema.org `MovingCompany` data that Google
reads to build the local listing.

`llms.txt` is a plain-text summary for AI assistants that fetch the site. Be
straight about what it is worth: it is not a ranking factor and the major
search crawlers ignore it. What actually gets a business quoted in an AI
answer is already on the page — real headings, the structured data, and
questions answered in full sentences. The file costs nothing and some agents
do read it.

There is **no `aggregateRating` in that data on purpose.** Publishing a star
rating you cannot evidence is a manual-action risk, and the reviews on the
page are not posted anywhere independent yet. Add it once the Google profile
has real reviews — not before.

---

## Things not to "tidy"

**`h3.sub` in the stylesheets.** Three designs used `<h4>` for the estimator
questions, the rate card and the four-week checklist, directly under the
section's `<h2>`. That left a hole in the document outline that screen
readers navigate by. They are `<h3 class="sub">` now, and `h3.sub` inherits
its font back so it renders exactly as the `h4` did — verified pixel for
pixel. Collapsing that rule into the plain `h3` rule would restyle every one
of them.

**The plain-text size matching in the form prefill.** The calculator says
"3 bedroom" and the form's dropdown says "Three bedroom", so the two are
mapped by hand. An earlier version matched them with a regular expression,
which lives inside a JavaScript template literal where `\b` means backspace,
not a word boundary. It silently never matched. If you change either list,
change the map.

**The hidden text beside an empty crew name.** An `<h3>` containing only a
ruled blank has no accessible name, so a screen reader announces "heading
level 3" and nothing else. The build adds a visually hidden "Name to be
added" alongside the blank. It disappears the moment a real name is entered.

## Still to fill in

Empty fields behave in one of two ways, and which one is deliberate.

**The block disappears.** Anything that states a licence or makes a promise is
removed from the page entirely while its field is empty, because a half-written
claim is worse than no claim: "USDOT ____  Licensed for interstate work" reads
as a licence the business does not hold. Fill the field in the editor and the
block comes back by itself, in the right place. These are:

- USDOT and MC numbers — the trust bar at the top, the footer line, and one
  sentence inside "Are you licensed and insured?". Type digits only; the page
  writes the word in front. Until they are filled, that answer talks about the
  Michigan permit alone, which is the one that covers moves inside the state.
- If we are late: the threshold in minutes, and what comes off the bill
- If we break something: days to acknowledge, time to settle
- The hours you promise to reply in

**A ruled blank shows.** A figure a reader can see is pending, sitting in a
table or a sentence that still makes sense around it:

- Full value protection: deductible, and cost per $1,000
- The two-bedroom estimate range in the questions section
- Moves completed, years in business (two designs)
- Three crew names (the other three designs only; Pad & Strap shows the crew photos without names)

Michigan MPSC permit 333629337 is already in. Worth one check with Carlos before
launch: that number is nine digits, which is an EIN's shape rather than a
USDOT's, so confirm it is the permit and not the tax ID before it stays public.

The FAQ structured data is built from the questions on the page, and an answer
still holding a blank is left out of it. Filling the two-bedroom range adds that
question to what assistants can quote. Nothing to do by hand.

The three reviews came from the old site and are not posted anywhere independent yet, and the
page says so in as many words. Claim the Google Business Profile first — for a
local mover that matters more than this website does.

---

## One upgrade worth doing later

The price calculator works out distance from a built-in table of about 210
Michigan towns and US cities. A typed state is respected (Warren, OH is not
Warren, MI), and a town it does not know asks the customer to call rather than guess. It needs no API key and costs
nothing, which is why it is built that way.

On a real domain you can swap in Google's Distance Matrix API for exact road
miles. It is one function — `miles()` near the top of the page script. Worth
doing only if people start moving to towns the table does not know.
