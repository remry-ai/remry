<p align="center">
  <img src="docs/images/splash.png" alt="Remry: Local AI memory you can browse and manage." width="400">
</p>

# Remry

**Local AI memory you can browse and manage.** Information moves faster than ever, and it's hard to
keep up. Use a single prompt to file information against the right person, project or goal.
Private, local, and no account needed.

Doesn't your agent already have memory? It does, but it decides what's worth keeping and summarizes
it. Remry keeps your actual notes, and you can open them up and read them. Docs and diagrams stay
editable, in tried and true formats: Markdown, spreadsheets and Excalidraw.

> **Get it:** [Mac (Apple silicon)](https://github.com/remry-ai/remry/releases/latest/download/Remry-macos-arm64.dmg) ·
> [Windows](https://github.com/remry-ai/remry/releases/latest/download/Remry-windows-x64-setup.exe),
> then connect your agent with [docs/INSTALL.md](docs/INSTALL.md).
> Works best with Claude desktop, Cowork and Claude Code.
> Remry is free; [Remry Pro](#remry-pro) adds sync docs, AI assist in the app, unlimited drawings, branding and opening it on other devices.
> More at [remry.ai](https://remry.ai).

![Five prompts to your agent and what each changes in Remry: a new hire in the org chart, a todo and a note from a 1:1, a blocked project, a goal check-in, and a doc with charts](docs/images/demo.gif)

## Why I built it

I took on four new teams and was drowning in information. Who owned what, why we'd picked that
vendor. None of the tools I tried worked for me, so I built one. The longer story is in
[Why I built Remry](https://blog.jweatherby.dev/p/why-i-built-remry) on [the blog](https://blog.jweatherby.dev).

## How it works

Built for managers and leads in any function, and ready in minutes: download, connect your agent,
and tell it about your team. No templates, no plugins, no DIY.

**Prompt once, file anywhere.** Say "Dana moved from Marketing to Sales" and your agent updates
her page, her team and the org chart. No forms to fill out, and the app doesn't need to be open.

**Easy to find and recall, for you and your agent.** Ask "what do I know about Dana?" and get your
notes back in your own words, or open her page and read them yourself.

**Links everywhere, in and out of Remry.** Add links between todos, people, projects, wiki pages and
goals, or out to sources like Linear and Notion. People have managers, projects have owners and
goals have check-ins, so your agent can work out what depends on the brand guidelines.

**Follow anything relevant to you** (Remry Pro). Link a project or wiki page to its PRD, tracker and
spreadsheets. Your agent writes one brief, flags where they disagree, and refreshes it when they
change. See [A brief from several sources](#a-brief-from-several-sources).

## What using it looks like

### An org change

> **You:** Dana Park joined as our events manager, on Marketing, reporting to Priya.

Your agent adds Dana, sets her lead and team. For a reorg, edit the org chart by hand.

![The org chart: Alice Johnson's reports, with Dana Park and Tom Reid under Priya Shah](docs/images/org-map.png)

### After a 1:1

> **You:** Note that Dana wants to lead the customer research. She'd change the sign-up survey
> first. Remind me to book a 1:1.

You'll see both beside Dana's page: your note with its date, and the todo above it.

![Dana's page: her title, lead and groups, with the todo "Book 1:1 with Dana" and a dated note in the right panel](docs/images/person.png)

### Projects

> **You:** The website redesign is blocked on the brand guidelines. Note it, and remind me to
> chase Tom.

Each project has a status: proposed, committed, in progress, blocked, done or abandoned. The
projects list puts every project on one timeline, coloured by status, and a peek shows a project in
the side panel without leaving the list.

### Goals and check-ins

> **You:** Marketing's H2 goal is growing the newsletter to 20,000, from 8,000. We're at 14,200 now.

Every check-in is kept, so you can see how the goal got here. `2026-H2` means July to December, so
the chart shows the pace you need. If it's falling behind, it's marked "Behind pace".

![The goal page: progress against the target and the period, a chart of check-ins against the pace, and the check-in history](docs/images/goal.png)

### A wiki that links up

> **You:** We pay HubSpot $24k a year for 10 seats; it renews in March. Marketing runs the
> newsletter on it.

A page's details go in a list at the top. Anything can link to anything, and mentioning a project in
a page adds a "Mentioned in" link to the project.

![The HubSpot page: vendor, cost and renewal in a list, and what Marketing uses it for](docs/images/wiki-page.png)

### A brief from several sources

> **You:** Make a Checkout brief from the PRD, the Linear project and the pricing sheet. Flag where
> they disagree.

Your agent writes one view of the project, notes where each point came from, and lists where the
sources disagree: "Launch date. PRD: 12 Nov. Linear: 30 Oct."

This is a sync doc: the project's one brief, pinned at the top of its docs. The project keeps a
prompt saying what to take from each source, and which of its links are the sources, each showing
when it was last read. Ask your agent to refresh it and it rewrites it the same way. Only a sync writes
it, so it never mixes with your own edits; to change it, change the prompt or the sources. Sync docs
are part of Remry Pro, and **Sync now** refreshes one from the app.

![A sync doc on the New checkout project: its prompt, three synced sources (a Notion PRD, a Linear project and a pricing sheet), Sync now, and the brief ending in a list of discrepancies](docs/images/sync-brief.png)

### Spreadsheets and drawings

> **You:** Put our software in a sheet: owner, seats, annual cost and cost per seat.

Any wiki page or doc can be a spreadsheet, for many records of one shape: formulas, number and
currency formats, and a full-screen view. Ask your agent what you spend and it reads the totals.

![A Software spreadsheet: tools, owners, seats, annual cost and a per-seat formula, with a total row](docs/images/sheet.png)

> **You:** Draw our customer journey.

A page or doc can also be an [Excalidraw](https://excalidraw.com) drawing. Your agent lays out the
shapes and arrows; open the drawing to move things around, full screen. Open `.excalidraw` files and Excalidraw links,
and share one as a link (encrypted, only when you ask). Each notebook has 3 free drawings; Remry Pro
removes the limit.

![A hand-drawn Excalidraw diagram of the customer journey: ads and social, the newsletter and webinars lead to the website, then a free trial, a sales call or a product demo, and on to a customer](docs/images/drawing.png)

### Writing up the quarter

> **You:** Write up Marketing's quarter as a doc: campaigns and audience, with charts.

Your agent builds it from what's already in the notebook. Docs are markdown with charts drawn from
figures you give your agent, and like wiki pages, a doc can also be a spreadsheet or a drawing. Paste or drop images into a doc or wiki page, and export either to PDF
(branded with Remry Pro).

![A doc on the Marketing team: a bar chart of leads against target for each month](docs/images/doc-charts.png)

## The app

In Notion or Obsidian you start on a blank page and build the templates, databases and plugins
yourself. Remry has people, teams, projects, goals and docs built in, already linked. The app is
mostly for reading, in a browser pane beside your agent or as a desktop app.

- **Home:** open todos, recent changes, and a graph of everything linked to one thing.
- **Org:** the org chart, or each owner's projects and goals.
- **Projects:** every project on one timeline, with late stretches in red. Peek at one without
  leaving the list.
- **A page for everything:** each person, project, goal and page gets one: docs in the middle,
  todos and notes in the panel on the right, finished todos under Done.
- **Find anything:** press ⌘K and type a name. `/search budget review` searches the full text, and
  with Remry Pro, `/ask who owns billing?` asks your own agent and answers with links.
- **Docs and pages:** text with charts, a spreadsheet, an Excalidraw drawing, or a checklist (a grocery
  or packing list to tick off), on any person, team, project or goal.
- **Ask about this page** (Remry Pro): the side panel's Chat tab asks your own agent about the
  page you're on.

![The home dashboard: open todos and a feed of the latest updates](docs/images/home.png)

Remry sits beside your other tools. Linear and Notion hold the team's version of things; Remry
holds yours. Ask your agent to bring a project in and it copies what matters to you, links back to the
source, and updates the same entry next time.

Work and home are separate notebooks, and nothing links across them. In each, you choose what the
People page shows and in what order (the org chart, teams, departments, vendors, clients, family,
friends, services, or kinds of your own), and whether it has projects and goals.

Archiving takes a thing out of every list but keeps it and its history. Deleting removes everything
attached to it, so your agent offers to archive first.

## Private by design

- **Local only.** Notebooks are files on your computer, with hourly backups. No cloud sync.
- **No accounts.** Nothing to sign up for or log in to.
- **No AI keys.** Your agent calls Remry, not the other way around. The AI features in the app
  (Chat, `/ask`, Sync now) run your own Claude Code, Copilot or IBM Bob on your computer; the app
  holds no keys. Whatever your agent reads goes to its provider, like the rest of your chat.
- **No analytics, and nothing sent about you.** The desktop app checks GitHub for updates, which you
  can turn off. A note that links to an image on the web loads that image. The rest happen only when
  you ask for them, such as sharing a drawing or using the AI features.
  [docs/security.md](docs/security.md#outbound-network) lists every one.

The Pro license key is checked on your computer, with no license server; see [Remry Pro](#remry-pro).

## Getting started

1. **Download the app** for [Mac (Apple silicon)](https://github.com/remry-ai/remry/releases/latest/download/Remry-macos-arm64.dmg)
   or [Windows](https://github.com/remry-ai/remry/releases/latest/download/Remry-windows-x64-setup.exe)
   ([all releases](https://github.com/remry-ai/remry/releases)). It brings everything it needs and
   updates itself.
2. **Connect your agent.** On a Mac, add the Remry plugin in Cowork's Customize panel. On Windows,
   use the app's **Connect** menu, which works on a Mac too, but gives Claude the tools without the
   skill. [docs/INSTALL.md](docs/INSTALL.md) has every route: Claude Code, ChatGPT, Codex CLI and
   IBM Bob included.
3. **Tell your agent about your team.** Then open Remry and look.

More: [docs/CLI.md](docs/CLI.md) covers the `remry` command and the tools your agent uses;
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) covers running from a clone and how releases work.

## Questions

**How is this different from a memory server, like Basic Memory?** Those give your agent a
general-purpose store of linked notes. Remry comes with org charts, project status and goal
check-ins built in, so it can answer "which goals are behind pace?" from the data.

**How is this different from Obsidian, Notion or Apple Notes with an agent connected?** Your agent
can file things there too, but you design the structure first and keep it tidy. In Remry the
structure is built in.

**How is this different from Linear, Notion or Lattice?** Those hold the team's shared version.
Remry acts as your notebook: it holds what's relevant to you, privately, and keeps it up to date from
the source.

**Which agents does it work with?** "Your agent" means any of these: Claude desktop (Chat and
Cowork), Claude Code, the ChatGPT desktop app, Codex CLI and IBM Bob. Remry is built for Claude
first: the others can connect, but they don't get the skill that teaches Claude how the notebook
works. Run Cowork sessions on your computer, not in the cloud, so Claude can reach your notebook.
The AI features inside the app (Pro) run Claude Code, GitHub Copilot CLI or IBM Bob.

**Where is my data?** `~/Library/Application Support/Remry/` on a Mac, `%LOCALAPPDATA%\Remry\` on
Windows. It stays there if you uninstall.

**Can I use it at my company?** Yes. Remry is designed with security and privacy built in, and you
can send your security team its [security details](docs/security.md) to review. They list what
Remry stores, every request it makes to the internet, what it listens on, and how it's built and
signed, with links to the code. To report a vulnerability, see [SECURITY.md](SECURITY.md). For IT:
turn off the update check with `"checkForUpdates": false` in Remry's `settings.json`, check each
download against the release's `SHA256SUMS`, and run `remry uninstall` to remove what Remry set up.
Uninstalling leaves your notebooks in place.

**Who is using Remry?** Managers and leads in any function, and anybody who deals with a lot of
information or stakeholders. Follow along on [the blog](https://blog.jweatherby.dev).

## Opening it from another device

Remry only answers on your computer. To open it from your phone or another laptop, use
[Tailscale](https://tailscale.com): your devices reach each other privately, with nothing opened to
the internet.

1. Install Tailscale on your computer and your phone, signed in to the same account.
2. In Remry, open the notebook menu → **Other devices** and choose **Turn on**. Remry checks that
   Tailscale is connected and has HTTPS certificates turned on (and says what to fix if not), shares
   itself on your tailnet with `tailscale serve`, and shows the address, like
   `https://my-mac.tail1234.ts.net/app`. Your agent can do the same with `remoteAccess.set --tailscale true`.
3. Open that address on your phone.

Remry answers only that name, never public Funnel traffic. Every device on your tailnet can open
it, so use Tailscale's access rules if others share it. **Turn off** on the same page stops it.
Your computer has to be awake; turn on **Start at login** there (macOS) so Remry starts in the
background when you log in, with no window. Tailscale needs to open at login too.

## Backups

Remry copies each notebook every hour when something changed, and restoring saves your current
data first, so you can undo it. `remry backup install` keeps the copies running while nothing else
is open. Copies stay on this disk; Time Machine covers them against losing the disk.

## Remry Pro

Remry is free. **Remry Pro** is a yearly license that adds:

- **AI assist in the app:** the Chat tab, `/ask` in the finder, and Convert with Claude, all run
  by your own Claude Code (or Copilot, or IBM Bob).
- **Sync docs:** briefs and pages you can refresh from their sources (Notion, Linear, files) in
  one click, with **Sync now**.
- **Unlimited drawings:** each notebook has 3 free; Pro removes the limit.
- **Branding:** your organization's colours and icon, on screen and in PDFs.
- **Other devices:** open Remry on your phone or another computer over Tailscale.

Full-text search, spreadsheets, PDF export and everything else you do through your agent stay free.

It costs **$50 CAD a year** ($40 USD). That's the founding price, locked in while you renew; it goes
to $80 CAD / $60 USD later. **[Buy Remry Pro →](https://buy.stripe.com/bJefZg54rbNLa0H1sb0Jq01)**

Stripe runs the checkout, sales tax and receipts. Your license key is shown after you pay and
emailed to you; each renewal emails a new one. To activate it, choose **License** from the notebook
menu (the chevron beside the notebook name) and paste the key, or ask your agent to.

- **When a license lapses,** those features lock. Nothing else changes and no data is lost: your
  drawings stay editable (you just can't add a fourth), your sync docs stay and your agent can still
  refresh them (you just can't start one or use Sync now), and a renewed key brings it all back.
- **The key is checked offline,** on your computer. Remry never contacts a license server.
- **Refunds:** ask within 30 days of buying. The refunded key stops working with the next update.
- **Lost your key?** Use the [contact form](https://jweatherby.dev/contact) with the email you
  bought it with.

## Status

I'm [Jamie](https://jweatherby.dev), and I make Remry. I manage engineering teams in Toronto, and I
run my work and home life out of it. The code is public, and it changes often. I write about it on
[the blog](https://blog.jweatherby.dev).

The desktop app runs on Apple silicon Macs and Windows (x64), and both are code-signed: the Mac app
is notarized by Apple, and the Windows installer is signed by me, James Weatherby. To open
your notebook from your phone or another computer, turn on Tailscale sharing; see
[Opening it from another device](#opening-it-from-another-device).

## License

Remry is under the [Functional Source License, Version 1.1, MIT Future License](LICENSE.md)
(FSL-1.1-MIT), copyright 2026 jweatherby.dev. You may use, copy, modify and share it for any
purpose except offering a competing commercial product or service. Each release also becomes
available under the MIT license two years after it's published. Remry Pro keys are separate: the
license above covers the code, and a key unlocks Pro features in the app.
