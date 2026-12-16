<p align="center">
  <img src="docs/images/splash.png" alt="Remry: AI memory you can browse and manage." width="400">
</p>

# Remry

**AI memory you can browse and manage.** You carry a lot in your head: who reports to whom, where
each goal stands, what you promised after the last 1:1. Remry files what you tell Claude under the right person, project or goal, on your own computer.

Remry is browsable, structured memory for Claude, kept in a local notebook it writes to over MCP.
It's ready to use: no templates to build.

> **Get it:** [Mac (Apple silicon)](https://github.com/remry-ai/remry/releases/latest/download/Remry-macos-arm64.dmg) ·
> [Windows](https://github.com/remry-ai/remry/releases/latest/download/Remry-windows-x64-setup.exe),
> then connect Claude with [docs/INSTALL.md](docs/INSTALL.md).
> Remry is free; [Remry Pro](#remry-pro) adds sync docs, AI assist in the app, unlimited drawings, branding and opening it on other devices.
> More at [remry.ai](https://remry.ai).

![A tour: telling Claude about a new hire, a note and a todo on her page, a blocked project, the projects timeline and a peek, a goal check-in, a wiki page, and a doc with charts](docs/images/demo.gif)

## Why I built it

I took on four new teams and was drowning in information. Who owned what, why we'd picked that
vendor. None of the tools I tried worked for me, so I built one.

## How it works

**Just tell Claude.** Say "Dana moved from Platform to Payments" and Claude updates her page. No
more forms to fill out, and the app doesn't need to be open.

**Find it months later.** Ask "what do I know about Dana?" and you get your own notes back, in your
own words.

**Everything's linked.** People have managers, projects have owners and goals have check-ins, so
Claude can work out what depends on the payments API.

**Your notebook stays on your computer.** It lives in a folder on your Mac or PC. When Claude reads
something to answer you, that goes to Anthropic like the rest of your chat.

## What using it looks like

### An org change

> **You:** Dana Park joined as a senior engineer, on Platform, reporting to Priya.

Claude adds Dana, sets her lead and team. For a reorg, edit the org chart by hand.

![The org chart: Alice Johnson's reports, with Dana Park and Tom Reid under Priya Shah](docs/images/org-map.png)

### After a 1:1

> **You:** Note that Dana wants to lead the migration. She'd change the on-call rotation first.
> Remind me to book a 1:1.

You'll see both beside Dana's page: your note with its date, and the todo above it.

![Dana's page: her title, lead and groups, with the todo "Book 1:1 with Dana" and a dated note in the right panel](docs/images/person.png)

### Projects

> **You:** The search rewrite is blocked on the new index. Note it, and remind me to chase Tom.

Each project has a status: proposed, committed, in progress, blocked, done or abandoned. The
projects list puts every project on one timeline, coloured by status, and a peek shows a project in
the side panel without leaving the list.

### Goals and check-ins

> **You:** Platform's H2 goal is p95 latency under 200ms, from 480. We're at 310 now.

Every check-in is kept, so you can see how the goal got here. `2026-H2` means July to December, so
the chart shows the pace you need. If it's falling behind, it's marked "Behind pace".

![The goal page: progress against the target and the period, a chart of check-ins against the pace, and the check-in history](docs/images/goal.png)

### A wiki that links up

> **You:** We pay Datadog $40k a year for 40 seats; it renews in March. Platform uses it for
> alerting.

A page's details go in a list at the top. Anything can link to anything, and mentioning a project in
a page adds a "Mentioned in" link to the project.

![The Datadog page: vendor, cost and renewal in a list, with Platform linked to it](docs/images/wiki-page.png)

### A brief from several sources

> **You:** Make a Checkout brief from the PRD, the Linear project and the pricing sheet. Flag where
> they disagree.

Claude writes one view of the project, notes where each point came from, and lists where the
sources disagree: "Launch date. PRD: 12 Nov. Linear: 30 Oct."

This is a sync doc: the project's one brief, pinned at the top of its docs. The project keeps a
prompt saying what to take from each source, and which of its links are the sources, each showing
when it was last read. Ask Claude to refresh it and it rewrites it the same way. Only a sync writes
it, so it never mixes with your own edits; to change it, change the prompt or the sources. Sync docs
are part of Remry Pro, and **Sync now** refreshes one from the app.

![A sync doc on the New checkout project: its prompt, three synced sources (a Notion PRD, a Linear project and a pricing sheet), Sync now, and the brief ending in a list of discrepancies](docs/images/sync-brief.png)

### Spreadsheets and drawings

> **You:** Put our software in a sheet: owner, seats, annual cost and cost per seat.

Any wiki page or doc can be a spreadsheet, for many records of one shape: formulas, number and
currency formats, and a full-screen view. Ask Claude what you spend and it reads the totals.

![A Software spreadsheet: tools, owners, seats, annual cost and a per-seat formula, with a total row](docs/images/sheet.png)

> **You:** Draw the checkout architecture.

A page or doc can also be an [Excalidraw](https://excalidraw.com) drawing. Claude lays out the
shapes and arrows; open the drawing to move things around, full screen. Open `.excalidraw` files and Excalidraw links,
and share one as a link (encrypted, only when you ask). Each notebook has 3 free drawings; Remry Pro
removes the limit.

![A hand-drawn Excalidraw diagram of the checkout architecture: web and mobile, API gateway, checkout service, payments, fraud scoring, orders DB and Stripe](docs/images/drawing.png)

### Writing up the quarter

> **You:** Write up Platform's quarter as a doc: delivery and reliability, with charts.

Claude builds it from what's already in the notebook. Docs are markdown with charts drawn from
figures you give Claude, and like wiki pages, a doc can also be a spreadsheet or a drawing. Paste or drop images into a doc or wiki page, and export either to PDF
(branded with Remry Pro).

![A doc on the Platform team: a bar chart of committed against delivered story points](docs/images/doc-charts.png)

## The app

In Notion or Obsidian you start on a blank page and build the templates, databases and plugins
yourself. Remry has people, teams, projects, goals and docs built in, already linked. The app is
mostly for reading, in a browser pane beside Claude or as a desktop app.

- **Home:** open todos, recent changes, and a graph of everything linked to one thing.
- **Org:** the org chart, or each owner's projects and goals.
- **Projects:** every project on one timeline, with late stretches in red. Peek at one without
  leaving the list.
- **A page for everything:** each person, project, goal and page gets one: docs in the middle,
  todos and notes in the panel on the right, finished todos under Done.
- **Find anything:** press ⌘K and type a name. `/search budget review` searches the full text, and
  with Remry Pro, `/ask who owns billing?` asks your local Claude and answers with links.
- **Docs and pages:** text with charts, a spreadsheet, an Excalidraw drawing, or a checklist (a grocery
  or packing list to tick off), on any person, team, project or goal.
- **Ask about this page** (Remry Pro): the side panel's Chat tab asks your local Claude about the
  page you're on.

![The home dashboard: open todos and a feed of the latest updates](docs/images/home.png)

Remry sits beside your other tools. Linear and Notion hold the team's version of things; Remry
holds yours. Ask Claude to bring a project in and it copies what matters to you, links back to the
source, and updates the same entry next time.

Work and home are separate notebooks, and nothing links across them. A work notebook knows titles,
leads, teams and goals; a home notebook knows birthdays and who is whose partner, parent or sibling.

Archiving takes a thing out of every list but keeps it and its history. Deleting removes everything
attached to it, so Claude offers to archive first.

## How is this different from…

**…your assistant's own memory?** It decides what's worth keeping and summarizes it. Remry keeps
your actual notes, and you can open them up and read them.

**…a memory server, like Basic Memory?** Those give Claude a general-purpose store of linked notes.
Remry comes with org charts, project status and goal check-ins built in, so it can answer "which
goals are behind pace?" from the data.

**…Obsidian, Notion or Apple Notes with an assistant connected?** Claude can file things there too,
but you design the structure first and keep it tidy. In Remry the structure is built in.

**…Linear, Notion or Lattice?** Those hold the team's shared version. Remry holds yours, privately,
and links back to them.

## Privacy

- **Local only.** Notebooks are files on your computer, with hourly backups. No cloud sync.
- **No accounts.** Nothing to sign up for or log in to.
- **No AI keys.** Claude works on it from outside. The AI features in the app (Chat, `/ask`,
  Sync now) run your own Claude Code, Copilot or IBM Bob on your computer; the app holds no keys.
  Whatever your assistant reads goes to its provider.
- **What goes over the network.** Remry has no analytics and sends nothing about you. The desktop app
  checks GitHub for updates, which you can turn off. A note that links to an image on the web loads
  that image. The rest happen only when you ask for them, such as sharing a drawing or using the AI
  features. [docs/security.md](docs/security.md#outbound-network) lists every one.
- **Offline license key.** A Pro key is checked on your computer. No license server.

## Getting started

1. **Download the app** for [Mac (Apple silicon)](https://github.com/remry-ai/remry/releases/latest/download/Remry-macos-arm64.dmg)
   or [Windows](https://github.com/remry-ai/remry/releases/latest/download/Remry-windows-x64-setup.exe)
   ([all releases](https://github.com/remry-ai/remry/releases)). It brings everything it needs and
   updates itself.
2. **Connect Claude.** On a Mac, add the Remry plugin in Cowork's Customize panel. On Windows, use
   the app's **Connect** menu. It works on a Mac too, but gives Claude the tools without the skill.
   [docs/INSTALL.md](docs/INSTALL.md) has every route, Claude Code included.
3. **Tell Claude about your team.** Then open Remry and look.

More: [docs/CLI.md](docs/CLI.md) covers the `remry` command and the tools Claude uses;
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) covers running from a clone and how releases work.

## Opening it from another device

Remry only answers on your computer. To open it from your phone or another laptop, use
[Tailscale](https://tailscale.com): your devices reach each other privately, with nothing opened to
the internet.

1. Install Tailscale on your computer and your phone, signed in to the same account.
2. In Remry, open the notebook menu → **Other devices** and choose **Turn on**. Remry checks that
   Tailscale is connected and has HTTPS certificates turned on (and says what to fix if not), shares
   itself on your tailnet with `tailscale serve`, and shows the address, like
   `https://my-mac.tail1234.ts.net/app`. Claude can do the same with `remoteAccess.set --tailscale true`.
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

Full-text search, spreadsheets, PDF export and everything else you do through Claude stay free.

It costs **$50 CAD a year** ($40 USD). That's the founding price, locked in while you renew; it goes
to $80 CAD / $60 USD later. **[Buy Remry Pro →](https://buy.stripe.com/bJefZg54rbNLa0H1sb0Jq01)**

Stripe runs the checkout, sales tax and receipts. Your license key is shown after you pay and
emailed to you; each renewal emails a new one. To activate it, choose **License** from the notebook
menu (the chevron beside the notebook name) and paste the key, or ask Claude to.

- **When a license lapses,** those features lock. Nothing else changes and no data is lost: your
  drawings stay editable (you just can't add a fourth), your sync docs stay and Claude can still
  refresh them (you just can't start one or use Sync now), and a renewed key brings it all back.
- **The key is checked offline,** on your computer. Remry never contacts a license server.
- **Refunds:** ask within 30 days of buying. The refunded key stops working with the next update.
- **Lost your key?** Use the [contact form](https://jweatherby.dev/contact) with the email you
  bought it with.

## Status

I'm [Jamie](https://jweatherby.dev), and I make Remry. I manage engineering teams in Toronto, and I
run my work and home life out of it. The code is public, and it changes often.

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
