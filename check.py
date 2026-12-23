#!/usr/bin/env python3
"""Check the built site. Run it after any content change, before going live:

    npm run check

Verifies what the audit of the old site flagged (title, description,
structured data, favicon, heading outline, alt text, one phone number)
plus the basics that are easy to break by accident. Exits non-zero on any
failure, so it can gate a deploy."""
import io, json, os, re, sys
from html.parser import HTMLParser

ROOT = sys.argv[2] if len(sys.argv) > 2 else os.getcwd()
DIST = os.path.join(ROOT, "dist")

results = []
def ok(c, m):   results.append(("PASS" if c else "FAIL", m))
def note(m):    results.append(("NOTE", m))


class Scan(HTMLParser):
    def __init__(self):
        super().__init__()
        self.headings, self.imgs, self.links = [], [], []
        self.inputs, self.labels = [], []
        self.h, self.buf = None, []
        self.title, self.in_title = None, False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self.h, self.buf = int(tag[1]), []
        elif tag == "img":
            self.imgs.append(a)
        elif tag == "a":
            self.links.append(a)
        elif tag in ("input", "select", "textarea"):
            self.inputs.append((tag, a))
        elif tag == "label":
            self.labels.append(a)
        elif tag == "title" and self.title is None:
            # svg <title> elements are accessible names, not the page title
            self.in_title = True

    def handle_endtag(self, tag):
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6") and self.h:
            self.headings.append((self.h, re.sub(r"\s+", " ", "".join(self.buf)).strip()))
            self.h = None
        elif tag == "title":
            self.in_title = False

    def handle_data(self, d):
        if self.h:
            self.buf.append(d)
        if self.in_title:
            self.title = (self.title or "") + d


def check(design):
    global results
    results = []
    html = io.open(os.path.join(DIST, "index.html"), encoding="utf-8").read()
    s = Scan(); s.feed(html)

    # ---------- document basics -------------------------------------
    ok(html.startswith("<!doctype html>"), "doctype first")
    ok('<html lang="en">' in html, "lang declared on <html>")
    ok(html.index("<meta charset") < 1024, "charset in the first 1024 bytes")
    ok('name="viewport"' in html, "viewport meta present")

    # ---------- the things the audit flagged -------------------------
    t = (s.title or "").strip()
    ok(bool(t), "title present")
    ok(len(t) <= 65, f"title fits a search result ({len(t)} chars)")
    ok("Clinton Township" in t or "Michigan" in t, "title names the service area")

    m = re.search(r'<meta name="description" content="([^"]*)"', html)
    d = m.group(1) if m else ""
    ok(bool(d), "meta description present")
    ok(120 <= len(d) <= 165, f"description is a usable length ({len(d)} chars)")

    ok('rel="canonical"' in html, "canonical URL set")
    ok('rel="icon"' in html, "favicon declared")
    ok(os.path.exists(os.path.join(DIST, "favicon.svg")), "favicon file exists")
    ok(os.path.getsize(os.path.join(DIST, "favicon.svg")) < 4096,
       f"favicon is a vector, not a photo ({os.path.getsize(os.path.join(DIST,'favicon.svg'))} bytes)")

    for p in ["og:title", "og:description", "og:image", "og:url", "og:type"]:
        ok(f'property="{p}"' in html, f"social preview: {p}")
    ok('name="twitter:card"' in html, "social preview: twitter card")

    ok(os.path.exists(os.path.join(DIST, "robots.txt")), "robots.txt written")
    ok(os.path.exists(os.path.join(DIST, "sitemap.xml")), "sitemap.xml written")
    r = io.open(os.path.join(DIST, "robots.txt")).read()
    ok("Sitemap:" in r, "robots.txt points at the sitemap")
    ok("Disallow: /\n" not in r, "robots.txt does not block the whole site")

    # ---------- structured data --------------------------------------
    jm = re.search(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
    ok(bool(jm), "structured data present")
    if jm:
        try:
            j = json.loads(jm.group(1))
            ok(j.get("@type") == "MovingCompany", "structured data types the business correctly")
            for f in ["name", "telephone", "address", "url", "areaServed", "openingHoursSpecification"]:
                ok(f in j, f"structured data has {f}")
            ok("aggregateRating" not in j,
               "no invented star rating in structured data")
            ok(j["address"].get("addressLocality") and j["address"].get("postalCode"),
               "structured address is complete")
        except json.JSONDecodeError as e:
            ok(False, f"structured data is valid JSON ({e})")

    # ---------- headings ----------------------------------------------
    h1s = [x for x in s.headings if x[0] == 1]
    ok(len(h1s) == 1, f"exactly one H1 ({len(h1s)} found)")
    skips = [(a[0], b[0]) for a, b in zip(s.headings, s.headings[1:]) if b[0] - a[0] > 1]
    ok(not skips, f"no skipped heading levels ({skips[:3] if skips else ''})")
    blankhead = [t for lv, t in s.headings if not t.strip().strip("\xa0")]
    ok(not blankhead, f"no heading is left without a name ({len(blankhead)})")

    # ---------- images --------------------------------------------------
    content_imgs = [i for i in s.imgs if i.get("src", "").startswith("img/")]
    noalt = [i["src"] for i in content_imgs if i.get("alt") is None]
    ok(not noalt, f"every photo has alt text ({len(noalt)} missing)")
    emptyalt = [i["src"] for i in content_imgs
                if i.get("alt") == "" and i.get("aria-hidden") != "true"]
    ok(not emptyalt, f"no content photo has empty alt ({emptyalt})")
    decorative = [i for i in content_imgs if i.get("aria-hidden") == "true"]
    ok(all(i.get("alt") == "" for i in decorative),
       "decorative duplicates are hidden from screen readers")
    nodim = [i["src"] for i in content_imgs if not (i.get("width") and i.get("height"))]
    ok(not nodim, f"every photo declares width+height, so nothing jumps while loading ({nodim})")
    for i in content_imgs:
        p = os.path.join(DIST, i["src"])
        if not os.path.exists(p):
            ok(False, f"image referenced but not shipped: {i['src']}")
    # The hero is whichever photo the editor names, so read it from there:
    # a literal file name here failed the check the day the owner swapped it.
    hero_file = json.load(open(os.path.join(ROOT, "content", "site.json")))["photos"]["hero"]["file"]
    eager = [i["src"] for i in content_imgs if i.get("loading") != "lazy"]
    ok(eager and all(s_ == hero_file for s_ in eager),
       f"only the hero loads eagerly; everything else is lazy ({eager})")

    # ---------- links and contact ---------------------------------------
    tel = {a["href"] for a in s.links if a.get("href", "").startswith("tel:")}
    ok(len(tel) == 1, f"one phone number across the whole page ({tel})")
    anchors = {a["href"][1:] for a in s.links if a.get("href", "").startswith("#") and len(a["href"]) > 1}
    ids = set(re.findall(r'\sid="([^"]+)"', html))
    broken = sorted(anchors - ids)
    ok(not broken, f"every in-page link lands somewhere ({broken})")
    empty = [a for a in s.links if a.get("href") == ""]
    ok(not empty, f"no empty links ({len(empty)})")
    dead = [a for a in s.links if a.get("href") == "#" and a.get("aria-disabled") != "true"]
    ok(not dead, f"no link goes nowhere without being marked not-live ({len(dead)})")

    # ---------- forms ----------------------------------------------------
    fields = [(t, a) for t, a in s.inputs
              if a.get("type") not in ("hidden",) and a.get("id")]
    labelled = {l.get("for") for l in s.labels if l.get("for")}
    unl = [a["id"] for _, a in fields if a["id"] not in labelled]
    # radios/checkboxes are wrapped in their label, which has no "for"
    unl = [i for i in unl if not re.search(r'id="%s"[^>]*type="(radio|checkbox)"' % re.escape(i), html)]
    ok(not unl, f"every form field has a label ({unl})")

    # A single missing comma in the place table takes out the whole script:
    # no estimator, no form prefill, no menu, and the page still looks fine
    # in a screenshot. Nothing else here would notice, so parse it for real.
    import subprocess, tempfile
    blocks = re.findall(r"<script>([\s\S]*?)</script>", html)
    ok(len(blocks) == 1, f"one inline script block ({len(blocks)})")
    if blocks:
        with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False) as fh:
            fh.write(blocks[0]); tmp = fh.name
        r = subprocess.run(["node", "--check", tmp], capture_output=True, text=True)
        os.unlink(tmp)
        first = (r.stderr.strip().split("\n") or [""])[-1][:90]
        ok(r.returncode == 0, f"the page script parses ({first if r.returncode else 'clean'})")

    # ---------- weight ----------------------------------------------------
    page = os.path.getsize(os.path.join(DIST, "index.html"))
    imgs = sum(os.path.getsize(os.path.join(DIST, "img", f))
               for f in os.listdir(os.path.join(DIST, "img")))
    hero = os.path.getsize(os.path.join(DIST, hero_file))
    # Every host this page will sit behind (GitHub Pages, Cloudflare) serves
    # it compressed, so the raw byte count is not what anyone downloads. The
    # page is one request with its CSS, JS and the place table inlined; the
    # number that matters to someone on a phone is the compressed one.
    import gzip as _gzip
    with open(os.path.join(DIST, "index.html"), "rb") as fh:
        wire = len(_gzip.compress(fh.read(), 9))
    ok(wire < 60_000, f"page is {wire//1024} KB over the wire ({page//1024} KB raw)")
    ok(page < 250_000, f"raw HTML is {page//1024} KB")
    ok(hero < 500_000, f"hero photo is {hero//1024} KB")
    note(f"all images on disk total {imgs//1024} KB; only the hero loads up front")

    # ---------- things a human still has to do -----------------------------
    blanks = html.count('<span class="blank">')
    if blanks:
        note(f"{blanks} figures still show as ruled blanks (USDOT, guarantees, etc.)")
    if "github.io" in html:
        note("canonical still points at the github.io preview")

    # A mistyped ARIA attribute fails silently: the browser ignores it and the
    # control just has no name. aria-labeledby (one l) cost this page four
    # accessible names before anyone noticed, so it is asserted by name.
    misspelled = [a for a in ("aria-labeledby", "aria-describeby", "aria-lablledby",
                              "aria-checked-by", "role=\"radiogroup\" aria-label=\"\"")
                  if a in html]
    ok(not misspelled, f"no misspelled ARIA attributes ({misspelled})")
    ids = set(re.findall(r'\sid="([^"]+)"', html))
    for group in re.findall(r'<[^>]*role="radiogroup"[^>]*>', html):
        lb = re.search(r'aria-labelledby="([^"]+)"', group)
        named = bool(re.search(r'aria-label="[^"]+"', group)) or bool(lb and all(x in ids for x in lb.group(1).split()))
        ok(named, f"every radiogroup has an accessible name that exists ({group[:60]})")
    # Every id an ARIA attribute points at has to exist, or the reference
    # silently does nothing.
    dangling = sorted({x for attr in re.findall(r'aria-(?:labelledby|describedby|controls)="([^"]+)"', html)
                       for x in attr.split() if x not in ids})
    ok(not dangling, f"every ARIA reference points at an element that exists ({dangling})")

    # Without this the browser scrolls an anchor target flush to the viewport
    # top, which on mobile puts the heading behind the sticky header.
    ok("scroll-padding-top" in html,
       "in-page jumps clear the sticky header (scroll-padding-top)")

    # The FAQ answers are on the page; the schema is generated from them. If it
    # is present it must parse and must not carry a half-filled answer.
    faq = re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
    faq_blocks = []
    for b in faq:
        try:
            faq_blocks.append(json.loads(b))
        except Exception:
            ok(False, "every ld+json block parses")
    ok(len(faq_blocks) == len(faq), "every ld+json block parses")
    fp = [b for b in faq_blocks if b.get("@type") == "FAQPage"]
    ok(bool(fp) == bool(re.search(r'<details', html)),
       "the FAQ on the page is published as FAQPage structured data")
    if fp:
        qs = fp[0].get("mainEntity", [])
        ok(all(q.get("name") and q.get("acceptedAnswer", {}).get("text") for q in qs),
           f"every FAQ entry has a question and an answer ({len(qs)})")
        ok(not any("\xa0" in q["acceptedAnswer"]["text"] or "  " in q["acceptedAnswer"]["text"]
                   for q in qs), "no FAQ answer carries a ruled blank")

    # A ruled blank is fine for a pending figure. It is not fine next to a
    # claim: "USDOT ____ Licensed for interstate work" reads as a licence the
    # business does not hold. Those blocks carry data-needs and should have
    # been dropped at build time.
    claim_blanks = re.findall(
        r'(USDOT|MC|MPSC|comes off the bill|settle it or explain)[^<]{0,40}<span class="blank">',
        html)
    ok(not claim_blanks,
       f"no licence or guarantee claim is left with an empty blank ({claim_blanks[:3]})")
    ok("data-needs" not in html,
       "no data-needs markers survive into the published page")

    # The build appends a block that copies the calculator's answers into the
    # quote form, and it bails out if window.NM is missing. A design whose
    # script is wrapped in an IIFE keeps NM inside that closure, so the
    # carry-over dies silently and the office gets a form with no context.
    if "!window.NM" in html:
        script = html[html.rfind("<script>"):]
        wrapped = script[:60].lstrip("<script>\n").startswith("(function(")
        ok(("window.NM =" in html) or ("window.NM=" in html) or not wrapped,
           "the calculator is reachable by the form prefill (window.NM)")

    # the one that loses money if it is missed
    form = re.search(r'<form[^>]*id="(?:rqForm|quoteForm)"[^>]*>', html)
    ok(bool(form), "quote form present")
    if form and ('action="https' in form.group(0) or 'data-netlify="true"' in form.group(0)):
        ok('NM_send(form, sent)' in html, "the form posts to its endpoint")
        if 'data-netlify="true"' in form.group(0):
            ok('name="form-name" value="quote"' in html and 'name="From the price calculator"' in html,
               "Netlify sees every field when it publishes (form-name and the calculator summary are in the HTML)")
        ok('That did not send' in html, "the form tells the visitor if the send fails")
        ok("design demonstration" not in html, "demo wording replaced")
    else:
        note("THE QUOTE FORM SENDS NOWHERE. Tick Netlify forms or set forms.endpoint before going live.")

    fails = [m for lvl, m in results if lvl == "FAIL"]
    print(f"\n{'='*66}\n  {design}\n{'='*66}")
    for lvl, m in results:
        print(f"  {'✓' if lvl=='PASS' else '✗' if lvl=='FAIL' else '·'} {m}")
    return fails


design = sys.argv[1]
sys.exit(1 if check(design) else 0)
