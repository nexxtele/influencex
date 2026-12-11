/**
 * Standalone searchable help HTML for the influencer Worker.
 * Served at GET /help (and /help/) — not via SPA Assets, so HashRouter cannot swallow it.
 *
 * Content distilled from docs/USER_GUIDE.md + docs/USER_MANUAL.md + cloudflare/README.md demo notes.
 */

export function helpHtmlResponse() {
  return new Response(HELP_HTML, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=300',
      'x-content-type-options': 'nosniff',
    },
  });
}

const HELP_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>InfluenceX Help — Step-by-step guide</title>
  <meta name="description" content="Searchable InfluenceX user help: login, demo account, Conductor, Pipeline, Content Studio, Calendar, Connections, Analytics."/>
  <style>
    :root {
      --bg: #f6f3ee;
      --bg-elev: #fffcf7;
      --ink: #1a2421;
      --muted: #5a6762;
      --line: #d7d0c4;
      --accent: #0f6b5c;
      --accent-soft: #d7efe9;
      --warn: #8a4b12;
      --warn-bg: #f8ead8;
      --ok: #1b5e3b;
      --ok-bg: #e3f3ea;
      --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      --sans: "Segoe UI", "Helvetica Neue", Arial, sans-serif;
      --serif: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
      --radius: 10px;
      --shadow: 0 1px 0 rgba(26,36,33,.04), 0 12px 32px rgba(26,36,33,.06);
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      color: var(--ink);
      font-family: var(--sans);
      background:
        radial-gradient(1200px 500px at 10% -10%, #e7f4ef 0%, transparent 55%),
        radial-gradient(900px 420px at 100% 0%, #f3ebe0 0%, transparent 50%),
        var(--bg);
      line-height: 1.55;
    }
    a { color: var(--accent); }
    code, kbd {
      font-family: var(--mono);
      font-size: .9em;
      background: #efeae2;
      padding: .1em .35em;
      border-radius: 4px;
    }
    kbd { border: 1px solid var(--line); }
    .top {
      position: sticky; top: 0; z-index: 20;
      backdrop-filter: blur(10px);
      background: rgba(246,243,238,.92);
      border-bottom: 1px solid var(--line);
    }
    .top-inner {
      max-width: 1100px; margin: 0 auto;
      padding: .85rem 1.25rem;
      display: grid; gap: .75rem;
      grid-template-columns: 1fr;
    }
    @media (min-width: 860px) {
      .top-inner { grid-template-columns: auto 1fr auto; align-items: center; }
    }
    .brand {
      font-family: var(--serif);
      font-size: 1.25rem;
      letter-spacing: -.02em;
      text-decoration: none;
      color: var(--ink);
      font-weight: 700;
    }
    .brand span { color: var(--accent); font-weight: 600; margin-left: .35rem; font-size: .85rem; font-family: var(--sans); }
    .search-wrap { position: relative; }
    #q {
      width: 100%;
      border: 1px solid var(--line);
      background: var(--bg-elev);
      border-radius: 999px;
      padding: .7rem 1rem .7rem 2.5rem;
      font: inherit;
      color: var(--ink);
      outline: none;
      box-shadow: inset 0 1px 0 rgba(255,255,255,.7);
    }
    #q:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
    .search-wrap::before {
      content: "⌕";
      position: absolute; left: .95rem; top: 50%; transform: translateY(-50%);
      color: var(--muted); font-size: 1rem;
    }
    .meta-links { display: flex; gap: .75rem; flex-wrap: wrap; font-size: .92rem; }
    .meta-links a { text-decoration: none; }
    .layout {
      max-width: 1100px; margin: 0 auto;
      padding: 1.25rem;
      display: grid; gap: 1.25rem;
    }
    @media (min-width: 920px) {
      .layout { grid-template-columns: 240px 1fr; align-items: start; }
    }
    nav.toc {
      position: sticky; top: 5.25rem;
      background: var(--bg-elev);
      border: 1px solid var(--line);
      border-radius: var(--radius);
      padding: 1rem;
      box-shadow: var(--shadow);
      max-height: calc(100vh - 6rem);
      overflow: auto;
    }
    nav.toc h2 {
      margin: 0 0 .6rem;
      font-size: .75rem;
      text-transform: uppercase;
      letter-spacing: .08em;
      color: var(--muted);
      font-weight: 700;
    }
    nav.toc a {
      display: block;
      text-decoration: none;
      color: var(--ink);
      padding: .35rem .4rem;
      border-radius: 6px;
      font-size: .92rem;
    }
    nav.toc a:hover { background: var(--accent-soft); }
    nav.toc a.hidden { display: none; }
    main { min-width: 0; }
    .hero {
      background: var(--bg-elev);
      border: 1px solid var(--line);
      border-radius: calc(var(--radius) + 2px);
      padding: 1.4rem 1.5rem;
      box-shadow: var(--shadow);
      margin-bottom: 1rem;
    }
    .hero h1 {
      margin: 0 0 .4rem;
      font-family: var(--serif);
      font-size: clamp(1.6rem, 3vw, 2.1rem);
      letter-spacing: -.02em;
      line-height: 1.2;
    }
    .hero p { margin: 0; color: var(--muted); max-width: 46rem; }
    .callout {
      margin: 1rem 0 0;
      padding: .85rem 1rem;
      border-radius: var(--radius);
      border: 1px solid #cfe3dc;
      background: var(--accent-soft);
      color: var(--ink);
    }
    .callout.warn { background: var(--warn-bg); border-color: #e6d0b0; color: var(--warn); }
    .callout.ok { background: var(--ok-bg); border-color: #b9dfc8; color: var(--ok); }
    .callout strong { display: block; margin-bottom: .25rem; }
    article.section {
      background: var(--bg-elev);
      border: 1px solid var(--line);
      border-radius: var(--radius);
      padding: 1.25rem 1.35rem 1.4rem;
      margin-bottom: 1rem;
      box-shadow: var(--shadow);
    }
    article.section.hidden { display: none; }
    article.section h2 {
      margin: 0 0 .75rem;
      font-family: var(--serif);
      font-size: 1.35rem;
      letter-spacing: -.015em;
    }
    article.section h3 {
      margin: 1.1rem 0 .45rem;
      font-size: 1.02rem;
    }
    .step {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: .65rem 0.85rem;
      margin: .65rem 0;
      padding: .65rem .75rem;
      border-left: 3px solid var(--accent);
      background: #faf7f1;
      border-radius: 0 var(--radius) var(--radius) 0;
    }
    .step .n {
      width: 1.6rem; height: 1.6rem;
      border-radius: 999px;
      background: var(--accent);
      color: #fff;
      display: grid; place-items: center;
      font-size: .8rem; font-weight: 700;
      margin-top: .1rem;
    }
    .step p { margin: 0; }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: .94rem;
      margin: .6rem 0 0;
    }
    th, td {
      text-align: left;
      padding: .55rem .45rem;
      border-bottom: 1px solid var(--line);
      vertical-align: top;
    }
    th { color: var(--muted); font-weight: 600; font-size: .8rem; text-transform: uppercase; letter-spacing: .04em; }
    .pill {
      display: inline-block;
      padding: .15rem .5rem;
      border-radius: 999px;
      background: #efeae2;
      font-size: .8rem;
      color: var(--muted);
    }
    .empty {
      display: none;
      padding: 2rem;
      text-align: center;
      color: var(--muted);
      border: 1px dashed var(--line);
      border-radius: var(--radius);
      background: var(--bg-elev);
    }
    .empty.show { display: block; }
    mark {
      background: #ffe08a;
      color: inherit;
      padding: 0 .1em;
      border-radius: 2px;
    }
    footer {
      max-width: 1100px; margin: 0 auto 2rem;
      padding: 0 1.25rem;
      color: var(--muted);
      font-size: .88rem;
    }
    @media (max-width: 919px) {
      nav.toc { position: static; max-height: none; }
    }
  </style>
</head>
<body>
  <header class="top">
    <div class="top-inner">
      <a class="brand" href="/help">InfluenceX <span>Help</span></a>
      <div class="search-wrap">
        <label for="q" class="visually-hidden" style="position:absolute;left:-9999px">Search help</label>
        <input id="q" type="search" placeholder="Search steps, modules, login…" autocomplete="off" enterkeyhint="search"/>
      </div>
      <div class="meta-links">
        <a href="/#/login">Open app login</a>
        <a href="/readyz">API ready</a>
      </div>
    </div>
  </header>

  <div class="layout">
    <nav class="toc" aria-label="Table of contents">
      <h2>On this page</h2>
      <a href="#login" data-toc="login">1. Login &amp; demo account</a>
      <a href="#first-30" data-toc="first-30">2. First 30 minutes</a>
      <a href="#nav" data-toc="nav">3. Navigation map</a>
      <a href="#conductor" data-toc="conductor">4. Conductor (Build Plan)</a>
      <a href="#pipeline" data-toc="pipeline">5. Pipeline &amp; outreach</a>
      <a href="#studio" data-toc="studio">6. Content Studio</a>
      <a href="#publish" data-toc="publish">7. Connections &amp; Calendar</a>
      <a href="#analytics" data-toc="analytics">8. Analytics &amp; ROI</a>
      <a href="#team" data-toc="team">9. Team &amp; invites</a>
      <a href="#workers" data-toc="workers">10. Workers demo limits</a>
      <a href="#faq" data-toc="faq">11. FAQ</a>
    </nav>

    <main>
      <div class="hero">
        <h1>Easy step-by-step help</h1>
        <p>
          Distilled from the product user guide and user manual.
          Use the search box above — sections filter live. No account required to read this page.
        </p>
        <div class="callout ok">
          <strong>Workers demo login (this deployment)</strong>
          Email <code>demo@influencex.dev</code> · Password <code>demo1234</code> · then open
          <a href="/#/login">/#/login</a>. Invite-only on production; public signup returns 410.
        </div>
      </div>

      <div id="no-results" class="empty">No sections match that search. Try “pipeline”, “calendar”, or “invite”.</div>

      <article class="section" id="login" data-keywords="login sign in demo password google invite register signup workers">
        <h2>1. Login &amp; demo account</h2>
        <p>InfluenceX is <strong>invite-only</strong>. On this Cloudflare Worker you can use the seeded demo user.</p>
        <div class="step"><div class="n">1</div><div><p>Open <a href="/#/login"><code>/#/login</code></a>.</p></div></div>
        <div class="step"><div class="n">2</div><div><p>Enter <code>demo@influencex.dev</code> / <code>demo1234</code> and sign in.</p></div></div>
        <div class="step"><div class="n">3</div><div><p>You land in a workspace (often Pipeline or Conductor depending on whether campaigns exist).</p></div></div>
        <h3>Other ways in (production)</h3>
        <ul>
          <li><strong>Invite code</strong> — Sign up with invite → paste <code>INFLX-…</code> → create account.</li>
          <li><strong>Invite email</strong> — open <code>/#/accept-invite?token=…</code> → set name + password.</li>
          <li><strong>Existing user</strong> — email/password or Continue with Google.</li>
        </ul>
        <div class="callout warn">
          <strong>Locked out?</strong>
          Five wrong passwords lock the account for 15 minutes. Invite codes can expire, hit max uses, or be revoked — ask an admin for a new one.
        </div>
      </article>

      <article class="section" id="first-30" data-keywords="quick start first campaign kol pipeline content calendar thirty minutes beginner">
        <h2>2. First 30 minutes (recommended path)</h2>
        <div class="step"><div class="n">1</div><div><p><strong>Connections</strong> — connect Gmail (or SMTP) if you will send outreach. Optional on demo.</p></div></div>
        <div class="step"><div class="n">2</div><div><p><strong>Campaigns</strong> → New Campaign → name + description (+ budget/dates) → Save.</p></div></div>
        <div class="step"><div class="n">3</div><div><p><strong>KOL Database</strong> — paste a creator URL and Add, or use Agents → discovery, or ask Conductor to find KOLs.</p></div></div>
        <div class="step"><div class="n">4</div><div><p><strong>Pipeline</strong> — start outreach → wait for <em>review</em> → edit email → Approve to send.</p></div></div>
        <div class="step"><div class="n">5</div><div><p><strong>Content Studio</strong> — pick format, write a brief, Generate, save.</p></div></div>
        <div class="step"><div class="n">6</div><div><p><strong>Calendar</strong> — schedule to a platform/time (needs Connections OAuth for direct publish).</p></div></div>
        <div class="step"><div class="n">7</div><div><p><strong>Analytics / ROI</strong> — check spend, funnel, and content performance.</p></div></div>
      </article>

      <article class="section" id="nav" data-keywords="navigation sidebar conductor studio calendar connections analytics community ads translate agents pipeline campaigns roi contacts data kol users">
        <h2>3. Navigation map</h2>
        <table>
          <thead><tr><th>Nav</th><th>Path</th><th>What it does</th></tr></thead>
          <tbody>
            <tr><td>Conductor</td><td><code>/#/conductor</code></td><td>Natural-language goal → multi-agent plan</td></tr>
            <tr><td>Content Studio</td><td><code>/#/studio</code></td><td>Text / image / voice / video drafts</td></tr>
            <tr><td>Calendar</td><td><code>/#/calendar</code></td><td>Scheduled publishes</td></tr>
            <tr><td>Connections</td><td><code>/#/connections</code></td><td>Social + mailbox OAuth / API keys</td></tr>
            <tr><td>Analytics</td><td><code>/#/analytics</code></td><td>Usage &amp; content aggregates</td></tr>
            <tr><td>Community</td><td><code>/#/inbox</code></td><td>Replies &amp; comments inbox</td></tr>
            <tr><td>Pipeline</td><td><code>/#/pipeline</code></td><td>scrape → write → review → send → monitor</td></tr>
            <tr><td>Campaigns</td><td><code>/#/campaigns</code></td><td>KOL campaign containers</td></tr>
            <tr><td>ROI</td><td><code>/#/roi</code></td><td>Outreach funnel ROI</td></tr>
            <tr><td>Contacts</td><td><code>/#/contacts</code></td><td>Email threads &amp; send queue</td></tr>
            <tr><td>KOL Database</td><td><code>/#/kol-database</code></td><td>Reusable creator library</td></tr>
          </tbody>
        </table>
        <p style="margin:.8rem 0 0;color:var(--muted)">Header: campaign switcher, EN/ZH language, workspace switcher, user menu (role + sign out).</p>
      </article>

      <article class="section" id="conductor" data-keywords="conductor build plan goal dag approve run stub workers sse">
        <h2>4. Conductor — Build Plan</h2>
        <p>Describe a goal in plain language. InfluenceX proposes a step DAG (research → strategy → draft → outreach…).</p>
        <div class="step"><div class="n">1</div><div><p>Open <a href="/#/conductor"><code>/#/conductor</code></a>.</p></div></div>
        <div class="step"><div class="n">2</div><div><p>Pick a preset or type a custom goal (example: “Find 30 beauty KOLs and draft first-round outreach”).</p></div></div>
        <div class="step"><div class="n">3</div><div><p>Click <strong>Build Plan</strong>. Progress streams when SSE is available; otherwise the UI polls.</p></div></div>
        <div class="step"><div class="n">4</div><div><p>Review steps, approval gates, and rationale → <strong>Approve &amp; Run</strong> when ready.</p></div></div>
        <div class="callout">
          <strong>On this Worker</strong>
          Build Plan persists a structured <em>stub</em> plan to D1 (no LLM keys required) so the button does not 501.
          Full agent execution still needs the Node/Containers runtime.
        </div>
      </article>

      <article class="section" id="pipeline" data-keywords="pipeline outreach scrape write review send monitor approve email kol contact hunter">
        <h2>5. Pipeline &amp; outreach</h2>
        <p>Every KOL outreach job walks five stages. The system always stops at <strong>review</strong> until a human Approves.</p>
        <table>
          <thead><tr><th>Stage</th><th>Who</th><th>Your action</th></tr></thead>
          <tbody>
            <tr><td>scrape</td><td>System</td><td>Wait while public profile data is fetched</td></tr>
            <tr><td>write</td><td>System + LLM</td><td>Wait for draft email</td></tr>
            <tr><td>review</td><td>You</td><td>Edit subject/body → Approve / Reject</td></tr>
            <tr><td>send</td><td>Queue worker</td><td>Wait for delivery</td></tr>
            <tr><td>monitor</td><td>Webhooks</td><td>Watch delivered / opened / replied</td></tr>
          </tbody>
        </table>
        <h3>Start a run</h3>
        <div class="step"><div class="n">1</div><div><p>Pipeline → select KOL + Campaign → Start outreach.</p></div></div>
        <div class="step"><div class="n">2</div><div><p>When stage = review, edit the email (templates / A-B variants optional).</p></div></div>
        <div class="step"><div class="n">3</div><div><p>Approve → job queues <code>email.send</code>. Replies appear in Community Inbox / Contacts.</p></div></div>
        <div class="callout warn">
          <strong>Workers note</strong>
          Discovery scrapers and email send are Containers-only (honest 501). Lists and status reads work on D1.
        </div>
      </article>

      <article class="section" id="studio" data-keywords="content studio generate brief twitter linkedin blog image video voice brand voice preset quality">
        <h2>6. Content Studio</h2>
        <div class="step"><div class="n">1</div><div><p>Open Studio → choose format (Twitter, LinkedIn, Blog, Email, Caption, YouTube Short, Image…).</p></div></div>
        <div class="step"><div class="n">2</div><div><p>Write a concrete brief: audience + key facts + desired tone.</p></div></div>
        <div class="step"><div class="n">3</div><div><p>Optional: Quality tier (<code>fast</code> / <code>quality</code>), Brand Voice, Save as preset.</p></div></div>
        <div class="step"><div class="n">4</div><div><p>Generate → edit Hook / Body / Hashtags / CTA → Schedule or Publish.</p></div></div>
        <p class="pill">Tip: specific briefs beat vague ones. Save winning briefs as presets for the team.</p>
      </article>

      <article class="section" id="publish" data-keywords="connections calendar schedule publish oauth twitter linkedin youtube tiktok platforms intent">
        <h2>7. Connections &amp; Calendar</h2>
        <h3>Connections</h3>
        <ul>
          <li><strong>OAuth direct post</strong>: X, LinkedIn, Instagram Business, YouTube, TikTok, Facebook, Threads, Pinterest, Reddit…</li>
          <li><strong>API key</strong>: Medium, Ghost, WordPress</li>
          <li><strong>Intent URL fallback</strong>: platforms without API — opens the official compose window</li>
        </ul>
        <div class="step"><div class="n">1</div><div><p>Connections → Connect on a card → finish OAuth or paste API key.</p></div></div>
        <div class="step"><div class="n">2</div><div><p>Calendar shows scheduled_publishes (pending / running / complete / error / cancelled).</p></div></div>
        <div class="step"><div class="n">3</div><div><p>Cancel or reschedule from the item drawer. Transient failures retry with backoff.</p></div></div>
        <div class="callout">
          <strong>On this Worker</strong>
          Platform catalog + scheduled-publish list/create/delete load from D1. OAuth connect and publish tick stay 501.
        </div>
      </article>

      <article class="section" id="analytics" data-keywords="analytics usage roi funnel spend agents platforms presets content">
        <h2>8. Analytics &amp; ROI</h2>
        <ul>
          <li><strong>Analytics</strong> — agent spend, platforms, presets, content aggregates; Usage ledger by month.</li>
          <li><strong>ROI</strong> — funnel scrape → contact → sent → opened → replied → signed (per campaign).</li>
        </ul>
        <p>Empty/zero data is normal on a fresh demo workspace — pages should load, not crash.</p>
      </article>

      <article class="section" id="team" data-keywords="workspace members invite code admin editor viewer brand voice settings rbac">
        <h2>9. Team, workspaces &amp; invites</h2>
        <ul>
          <li>Each workspace is an isolated data sandbox. Switch from the sidebar workspace name.</li>
          <li>Roles: <strong>Admin</strong> / <strong>Editor</strong> / <strong>Viewer</strong> (RBAC permissions).</li>
          <li>Users page: invite by email (existing user joins; new user gets invite link).</li>
          <li>Platform admins can mint reusable <code>INFLX-…</code> invite codes (max uses + expiry).</li>
          <li>Workspace Settings → Brand Voices: paste sample copy so Studio can match tone.</li>
        </ul>
        <p><span class="pill">Billing / Stripe is removed</span> — invited users get features without a payment flow.</p>
      </article>

      <article class="section" id="workers" data-keywords="workers d1 cloudflare 501 containers bullmq apify stub demo limits">
        <h2>10. What works on this Worker</h2>
        <p>This deployment is a Cloudflare Workers + D1 cut for post-login SPA usability — not full Express.</p>
        <table>
          <thead><tr><th>Works here</th><th>Needs Node / Containers</th></tr></thead>
          <tbody>
            <tr><td>Login, workspaces, campaigns CRUD</td><td>Discovery scrape / Apify search</td></tr>
            <tr><td>Pipeline / contacts / KOL list reads</td><td>Email send &amp; approve side-effects</td></tr>
            <tr><td>Calendar list + create/delete</td><td>Publish tick / OAuth connect</td></tr>
            <tr><td>Connections platform catalog</td><td>Live social API publish</td></tr>
            <tr><td>Analytics / usage empty-safe</td><td>Full LLM agent runs</td></tr>
            <tr><td>Conductor Build Plan stub</td><td>BullMQ / Redis / schedulers</td></tr>
          </tbody>
        </table>
        <p>Live app: <a href="https://influencer.sweet-rain-dc64.workers.dev/">influencer.sweet-rain-dc64.workers.dev</a>
          · Help: <a href="/help">/help</a>
          · Health: <a href="/readyz">/readyz</a></p>
      </article>

      <article class="section" id="faq" data-keywords="faq stuck pipeline spam cancel export llm key failed review">
        <h2>11. FAQ</h2>
        <h3>Pipeline stuck?</h3>
        <p>If stage is <code>review</code>, it is waiting on you. If <code>scrape</code>/<code>write</code> hangs, wait for retry. If <code>failed</code>, read the error → Edit &amp; retry.</p>
        <h3>Need my own LLM key?</h3>
        <p>Hosted production uses shared keys. Self-host and this Worker stub need keys (or accept stub plans) for real generation.</p>
        <h3>Cancel a scheduled post?</h3>
        <p>Calendar → open the item → Cancel (or Reschedule).</p>
        <h3>Email landing in spam?</h3>
        <p>Use a domain mailbox with SPF/DKIM, keep daily new outreach modest (~30/sender), avoid spammy wording and link stuffing.</p>
      </article>
    </main>
  </div>

  <footer>
    Sources: <code>docs/USER_GUIDE.md</code>, <code>docs/USER_MANUAL.md</code>, <code>cloudflare/README.md</code>.
    Search runs entirely in your browser — nothing is sent to the server.
  </footer>

  <script>
    (function () {
      const input = document.getElementById('q');
      const sections = Array.from(document.querySelectorAll('article.section'));
      const tocLinks = Array.from(document.querySelectorAll('nav.toc a[data-toc]'));
      const empty = document.getElementById('no-results');

      function norm(s) {
        return String(s || '').toLowerCase().normalize('NFKD');
      }

      function apply() {
        const q = norm(input.value).trim();
        const terms = q ? q.split(/\\s+/).filter(Boolean) : [];
        let visible = 0;
        for (const el of sections) {
          const hay = norm(el.id + ' ' + (el.dataset.keywords || '') + ' ' + el.textContent);
          const ok = terms.every((t) => hay.includes(t));
          el.classList.toggle('hidden', !ok);
          if (ok) visible++;
          const link = tocLinks.find((a) => a.getAttribute('data-toc') === el.id);
          if (link) link.classList.toggle('hidden', !ok);
        }
        empty.classList.toggle('show', visible === 0);
      }

      input.addEventListener('input', apply);
      input.addEventListener('search', apply);

      // Deep-link: /help#pipeline or ?q=calendar
      const params = new URLSearchParams(location.search);
      if (params.get('q')) {
        input.value = params.get('q');
        apply();
      }
      if (location.hash) {
        const target = document.querySelector(location.hash);
        if (target) target.scrollIntoView();
      }
    })();
  </script>
</body>
</html>`;
