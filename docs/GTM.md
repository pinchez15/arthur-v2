# Truefield go-to-market plan

**Version:** 1, 2026-12-06. Companion to `docs/PRD.md` v2. Prices and targets below are hypotheses to test, set at a monthly review once pilot data exists (PRD §7.12).

## 1. The one-line version

**Your AI already makes charts. Truefield makes them say something.**

Truefield is the chart engine that makes any chart (built by hand, by a student, or by Claude or ChatGPT) follow the storytelling-with-data method every time: gray by default, one accent on what matters, no clutter, a headline that states the takeaway, and a story check that says what to fix. It runs in the browser with nothing to install, and agents can call it directly.

## 2. Why this works now

| Shift | What it means for Truefield |
|---|---|
| General AI makes charts on request, but they come out average, because models learned from the internet's charts and most of those are bad. | The gap isn't making a chart, it's making a good one, the same way every time. Truefield owns design with deterministic rules, so better models only feed it better content. |
| Tableau Creator costs about $75 per user per month, billed annually, and installs on a desktop. Power BI Pro is about $14 per user per month on an annual plan. | Room for a browser tool billed monthly that does one job well: the chart for the deck. |
| Students are phone-literate but struggle to install desktop software. Teachers can't tell whose judgment a submission shows once agents can drive software. | Browser-only, free for courses, and a human-only mode per assignment. |
| Consultants and analysts paste AI charts into client decks and spend time restyling them to the brand. | A team brand kit applied by the engine to every chart from every seat and every agent. |

## 3. Who we sell to, in order

1. **Boutique consulting and strategy firms (5 to 50 people).** Analysts build client decks every week. They feel the pain (generic, off-brand charts), they already pay for tools, and one firm is several seats. This is the **Team** plan and the main revenue target.
2. **Individual consultants, analysts and operators.** Same pain, single seat, decide on a card. **Individual** plan. They come mostly through content and agent directories.
3. **Data and statistics instructors.** Free **Education** plan. Not revenue now; it's distribution and the long-term pipeline: students who learn on Truefield keep using it at work. First pilot: the Providence College data course run by the head of AI.
4. **Agent power users** (people who live in Claude or ChatGPT). They find Truefield in connector directories and hit the free render cap. They convert to Individual.

Segments we don't chase now: enterprises (procurement and SSO before product-market fit), BI teams replacing Tableau or Power BI (Truefield isn't a dashboard tool), and K-12.

## 4. Positioning

**Category:** a chart engine for presentations, not a BI platform.

**Against the alternatives**

| Alternative | What it does well | Where Truefield wins |
|---|---|---|
| Ask Claude or ChatGPT for a chart | Fast, already open | Output follows the method every time and comes with a check, inside the same AI through the connector |
| Excel or Google Sheets charts | Already there | Good defaults instead of bad ones; headline and focus built in |
| Tableau | Deep analysis, dashboards | Monthly billing, nothing to install, made for the one chart in the deck |
| Power BI | Cheap with Microsoft 365 | Same; plus story-first output and agent access |
| Datawrapper, Flourish | Clean publishing defaults | Story method beyond style (brief, focus, takeaway headlines, check), agent access, classroom mode |

**Messages by audience**

- Consultants: "Every chart in the deck makes its point and looks like your firm made it, whether an analyst or an AI built it."
- Analysts: "Stop restyling AI charts. Send the data and the point; get back the chart."
- Instructors: "Teach the method, then decide per assignment whether AI is allowed. See whose judgment you're grading."
- Agent users: "Add Truefield to Claude or ChatGPT and your charts stop looking like everyone else's."

**Naming rule:** cite Cole Nussbaumer Knaflic's book as the method's public reference; never use "Storytelling with Data" as a product name, tagline or ad keyword.

## 5. Packaging and pricing (hypotheses)

| Plan | For | Includes | Price hypothesis to test |
|---|---|---|---|
| Free | Everyone | Browser app, local mode, story style, story check; monthly cap on agent renders; "Made with Truefield" credit on exports | $0 |
| Individual | One person | Unlimited renders, no credit, server projects within quotas, slide presets | $10 to $20 per month, monthly, cancel anytime |
| Team | Firms | Individual for every seat, plus the brand kit applied to every chart from every seat and agent | Per seat per month, monthly; test against Individual × 1.5 to 2 |
| Education | Courses | Free for teachers and students; assignments, AI toggle, authenticity record | $0; students get a graduation discount on Individual |

Test the Individual price with two cohorts in beta (one at $10, one at $20) before the public launch, and pick at the monthly review.

## 6. How people find Truefield

### 6.1 Makeovers: the main content engine

The pitch is one image: **the same data, the AI's chart beside Truefield's.**

- **Format.** A public dataset, the chart a general AI makes from a plain prompt, and the Truefield chart with the same brief, side by side. One line on which rule made the difference (focus, declutter, takeaway headline). Link to remake it yourself.
- **Where.** LinkedIn first. Nate's network (consulting, PE operators, healthcare and life sciences strategy) is the Team buyer. Then short posts on X and a weekly gallery page on the site.
- **Cadence.** Three a week through the beta.
- **Proof first.** The blind test (PRD §11) is the first post: reviewers picked between unlabeled pairs, with the result reported whatever it is.
- **Reader challenge.** Readers send a chart they're stuck on; the best ones become makeovers (with permission, data anonymized).

### 6.2 Agent directories

- Publish the MCP server in the Claude connector directory and the ChatGPT apps directory once §7.10 ships, plus a free skill file that tells agents when to call Truefield.
- The listing copy is the makeover: one before/after image and the line "Your AI's charts, made to make a point."
- Free render cap brings people in; hitting the cap is the upgrade moment.

### 6.3 Campus

- **First course:** the Providence College data course (head of AI). Offer: free classroom use for a semester, help setting up the first assignment, and the human-only toggle.
- **What we need from them:** two assignments run on Truefield, a short instructor interview at mid-term and end of term, and permission to describe the pilot.
- **Expansion:** the instructor's peers at other schools (conference talks, instructor communities). Every graduating student gets an invitation to keep their projects on the free plan and a discount on Individual.

### 6.4 Founder-led sales to firms

- Start with ten boutique firms from Nate's network (management consulting, strategy, PE portfolio operations, healthcare and life sciences advisory).
- **Offer:** a 30-day Team pilot. Truefield sets up their brand kit, makes over three charts from a recent client deck (with their permission), and their analysts use it on live work.
- **Close:** convert at the end of the pilot on monthly billing; no annual contract.

### 6.5 Product loops

- "Made with Truefield" credit on free exports links to a remake page.
- Students carry Truefield to their first job.
- Every agent render that gets used in a deck is seen by the deck's audience.

## 7. Sales kit

- **Sixty-second demo:** paste a CSV, write the main point, pick the focus, export. Then the same data through a general AI, side by side.
- **One-pager** per segment (consulting firm, analyst, instructor), each led by a makeover.
- **Pilot agreements:** Team 30-day pilot; classroom semester pilot with the FERPA terms from PRD §7.11.
- **Objection answers:**
  - "ChatGPT already does this." It makes a chart. Truefield makes it make the point every time, inside ChatGPT.
  - "We have Power BI." Keep it for dashboards; Truefield is for the chart that goes in front of a client.
  - "Can students cheat in human-only mode?" Truefield can't promise detection. It makes using an agent harder than doing the work and gives you the evidence of how the work was made.

## 8. Launch sequence

Each phase opens when the previous gate is met.

| Phase | What ships | Gate to move on |
|---|---|---|
| 0. Proof | Story method engine (done in this pass), blind test | Truefield charts preferred by most reviewers in at least 4 of 5 dataset pairs |
| 1. Private beta | Browser app with story style and check; makeover posts start | 20 weekly active users; 3 paying |
| 2. Agent launch | MCP server, free skill file, directory listings | Agent renders growing week over week for a month; first conversions from the render cap |
| 3. Team | Brand kit, team billing; founder-led pilots with firms | 3 firms on paid Team plans |
| 4. Classroom | Assignments, AI toggle, authenticity record; Providence pilot | Instructor renews for the next term and refers one peer |

**Kill criterion for the whole bet:** if the blind test doesn't show a clear preference for Truefield, or phase 1 can't get 3 paying users, Truefield stays a learning project and the method engine becomes a feature offered inside CappaWork engagements.

## 9. Metrics

| Stage | Metric |
|---|---|
| Quality | Blind-test win rate; median story-check score of exported charts |
| Awareness | Makeover post reach and saves; directory listing views |
| Activation | Share of new users who export a chart with a focus set in their first session |
| Conversion | Free to Individual; render-cap upgrades; pilot to Team |
| Retention | Weekly active authors; agent renders per week per user |
| Education | Courses active; students converting after a course |

Review every month with the numbers; change pricing and positioning only then.

## 10. First 30 days

Customer-facing work first.

1. Run the blind test on five public datasets with at least ten reviewers; publish the result as the first makeover post.
2. Send the Providence head of AI a link to the browser app and a note on Tableau for Teaching (free for courses), and propose a spring or fall classroom pilot.
3. List ten firms for Team pilots and contact the first five with a makeover of a public chart in their sector.
4. Post three makeovers a week; collect sign-ups for the beta.
5. Open the private beta with two price cohorts.
6. Build the MCP server and skill file (PRD §7.10) once the blind test passes.

## Sources

- Tableau pricing: Creator $75 per user per month, billed annually ([tableau.com/pricing](https://www.tableau.com/pricing/cloud)); free licenses for teaching ([Tableau for Teaching](https://www.tableau.com/academic/teaching)).
- Power BI Pro: $14 per user per month, paid yearly ([Microsoft](https://www.microsoft.com/en-us/power-platform/products/power-bi/pricing)).
- SimChart and similar academic EHRs for the classroom comparison: [Elsevier SimChart](https://www.elsevier.com/en-xs/products/simchart).
