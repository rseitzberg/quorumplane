// The public demo's data. Everything here is invented: no real people, companies or accounts.
// The story: the head of marketing at a small software startup (not a programmer) who works every day with
// engineering, design and sales, with a small team of AI bots on different platforms passing work along.
// The demo page never contacts a database. It draws the same screens as the app from this file,
// so a visitor cannot see (or reach) anything private, and nothing needs resetting.
// Dates are written as offsets from now ("2 days ago", "due in 3 days"), so the demo never looks stale.

const HOUR = 36e5, DAY = 864e5;
const at = (days, hours = 0) => new Date(Date.now() + days * DAY + hours * HOUR).toISOString();
const dayStr = (n) => new Date(Date.now() + n * DAY).toLocaleDateString("en-CA");

export function sampleData() {
  const P = { launch: "p-launch", price: "p-pricing", news: "p-newsletter", deck: "p-deck", eng: "p-handoff", run: "p-halfmarathon", talk: "p-talk", case: "p-casestudy" };
  const projects = [
    [P.launch, "Launch - Tidepool 2.0", "focus", "Ship the 2.0 launch on the 14th: announcement, landing page, demo video and a launch-day checklist shared with engineering, design and sales."],
    [P.price, "Website - Pricing page refresh", "open", "Rewrite the pricing page for the new three-tier plans and keep it accurate with what engineering ships."],
    [P.news, "Content - Customer newsletter", "open", "A short monthly newsletter to about 4,200 customers and trial users."],
    [P.deck, "Sales - Conference deck", "open", "A 12-slide deck for the sales team to use at the spring conference booth."],
    [P.eng, "Engineering - Release handoff", "open", "Get release notes, feature flags and API docs from engineering in a form marketing can use."],
    [P.talk, "Personal - Conference talk proposal", "open", "Write and submit a 25-minute talk proposal on explaining technical products to non-technical buyers."],
    [P.run, "Personal - Half marathon training", "parked", "Twelve-week plan. Parked until the launch is over."],
    [P.case, "Content - Q3 customer case study", "closed", "Case study with a logistics customer. Published."],
  ].map(([id, name, state, goal]) => ({ id, name, state, goal, private: false }));

  const bots = [
    ["b-juniper", "Juniper", "claude", "chief_of_staff", false, 0.2, 4, []],
    ["b-quill", "Quill", "chatgpt", "worker", false, 0.5, 2, [P.launch, P.price, P.news]],
    ["b-marlow", "Marlow", "claude", "reviewer", false, 1.5, 3, [P.launch, P.price, P.news, P.eng]],
    ["b-tern", "Tern", "gemini", "worker", false, 0.8, 2, [P.price, P.eng, P.deck]],
    ["b-fenn", "Fenn", "grok", "scout", false, 3, 1, [P.launch, P.price, P.deck]],
    ["b-wick", "Wick", "duet", "worker", true, 30, 2, [P.deck]],
  ].map(([id, name, platform, role, paused, ageH, cap, lane]) => ({ id, name, platform, role, paused, last_seen: at(0, -ageH), doing_cap: cap, lane_projects: lane }));

  // [id, project, title, status, details, due (days from today), priority, claimed by, extras]
  const T = [
    ["t01", P.launch, "Competitor launch watch", "done", "Fenn flagged that a rival cut its entry plan to 19 a month on Tuesday. Handed to Tern for the pricing comparison.", -9, 2, null, { done: -7, sprint: 1 }],
    ["t02", P.launch, "Pricing comparison table", "done", "Tern compared the three new tiers with four competitors. Handed to Quill for the pricing page copy.", -8, 2, null, { done: -5, sprint: 1 }],
    ["t03", P.launch, "Launch announcement blog post", "review", "Quill's draft is in. Marlow is checking every claim against engineering's release notes.", 1, 3, "Marlow", { sprint: 1, upd: -5 }],
    ["t04", P.launch, "Launch email to customers", "doing", "Three subject lines to test. Waiting on the final feature list for the second paragraph.", 2, 3, "Quill", { sprint: 1, lease: 3 }],
    ["t05", P.launch, "Demo video script", "next", "90 seconds. Design has the screen recordings; the script needs to match them.", 4, 2, null, { sprint: 1 }],
    ["t06", P.launch, "Press list and embargo note", "next", "Twelve journalists. Embargo lifts at 9 am on launch day.", 5, 2, null, { sprint: 1 }],
    ["t07", P.launch, "Launch-day checklist shared with engineering, design and sales", "doing", "Who does what in the first four hours. Sales still needs to confirm who answers the demo requests.", 6, 3, "Juniper", { sprint: 1, lease: 5 }],
    ["t08", P.launch, "Social posts for launch week", "next", "Five posts, one a day. Scheduled after the blog post is approved.", 7, 1, null, {}],
    ["t09", P.launch, "Confirm what ships in 2.0", "blocked", "Blocked: engineering has not confirmed whether single sign-on makes the release. The announcement cannot name it until they do.", 0, 3, null, { sprint: 1, human: true }],
    ["t10", P.launch, "Stock footage for the video", "review", "Two options compared. See the purchase proposal waiting for approval.", 2, 1, "Tern", { sprint: 1, upd: -26 }],
    ["t11", P.launch, "Behind-the-scenes post from the team", "someday", "Nice to have after launch.", null, 0, null, {}],
    ["t12", P.price, "Draft pricing page copy", "done", "Three tiers, one sentence each, plain words. Approved by the owner.", -6, 2, null, { done: -3 }],
    ["t13", P.price, "Check prices against the billing system", "doing", "Tern is comparing the page against what billing actually charges.", 1, 3, "Tern", { lease: 6 }],
    ["t14", P.price, "Add annual billing toggle copy", "next", "Waiting on design for the toggle layout.", 3, 1, null, {}],
    ["t15", P.price, "Publish refreshed pricing page", "waiting", "Ready, but waiting for engineering to switch the new plans on. Publishing is a proposal for your approval.", 3, 3, null, {}],
    ["t16", P.price, "FAQ for the pricing page", "next", "Ten questions from sales calls.", 7, 1, null, {}],
    ["t17", P.price, "Compare checkout drop-off before and after", "inbox", "Ask analytics for the numbers.", null, 0, null, {}],
    ["t18", P.price, "Localised pricing", "someday", "Euro and pound pricing after the launch.", null, 0, null, {}],
    ["t19", P.news, "Newsletter: December issue", "done", "Sent to 4,214 people. Open rate 41 percent, which is the best this year.", -10, 2, null, { done: -9 }],
    ["t20", P.news, "Newsletter: January topics", "next", "Launch recap, one customer story, one tip.", 12, 1, null, {}],
    ["t21", P.news, "Segment trial users from customers", "doing", "Two lists, so trials get a different welcome note.", 3, 2, "Tern", { lease: 18 }],
    ["t22", P.news, "Unsubscribe link wording", "review", "Marlow flagged that the footer wording does not match the privacy page.", 2, 2, "Marlow", { upd: -8 }],
    ["t23", P.news, "Customer story: warehouse team", "waiting", "Customer is checking the quote. Reply expected Thursday.", 4, 2, null, {}],
    ["t24", P.deck, "Outline the conference deck", "done", "Twelve slides: problem, demo, three proof points, pricing, next step.", -7, 2, null, { done: -6 }],
    ["t25", P.deck, "Pull three customer numbers", "doing", "Needs approval from each customer before the numbers go on a slide.", 3, 2, "Tern", { lease: -3 }],
    ["t26", P.deck, "Design the slide template", "blocked", "Blocked: waiting for design's updated logo files. Needs a person to ask.", 2, 2, null, { human: true }],
    ["t27", P.deck, "Speaker notes for the sales team", "next", "One paragraph per slide, plain language.", 10, 1, null, {}],
    ["t28", P.eng, "Release notes in plain words", "doing", "Turning engineering's changelog into something customers can read.", 1, 3, "Quill", { lease: 4 }],
    ["t29", P.eng, "Feature flag status sheet", "waiting", "Engineering owns it. Priya has promised an updated sheet by Wednesday.", 2, 2, null, {}],
    ["t30", P.eng, "API docs: marketing review", "next", "Read the new examples and flag anything a customer would find confusing.", 6, 1, null, {}],
    ["t31", P.eng, "Agree a weekly handoff note", "inbox", "One short note from engineering every Friday: what shipped, what slipped.", null, 0, null, {}],
    ["t32", P.talk, "Outline the talk", "next", "Three points: lead with the customer, show the demo, then explain how it works.", 8, 1, null, {}],
    ["t33", P.run, "Pick a training plan", "someday", "Twelve weeks, four runs a week.", null, 0, null, {}],
    ["t34", P.case, "Publish the case study", "done", "Live on the site and in the newsletter.", -40, 2, null, { done: -38 }],
    ["t35", P.case, "Thank the customer", "done", "Sent a card and a small gift.", -37, 1, null, { done: -36 }],
  ];
  const sprintId = { 1: "s-launch", };
  const tasks = T.map(([id, project_id, title, status, details, due, priority, claimed_by, x]) => ({
    id, project_id, title, details, status, due: due === null ? null : dayStr(due), priority, claimed_by,
    claim_expires: x.lease ? at(0, x.lease) : null, owner: null, level: "project", sprint_id: x.sprint ? sprintId[x.sprint] : null,
    updated_at: x.upd !== undefined ? at(0, x.upd) : x.done ? at(x.done) : at(-(1 + (Number(id.slice(1)) % 6) * 3)), needs_human: !!x.human,
    completed_at: x.done ? at(x.done) : null, private: false, repeat: null, place: null, minutes: null, energy: null }));

  // The owner's own list. No private items here: the demo explains the feature instead of showing one.
  // [id, title, status, notes, due, priority, extras]
  const M = [
    ["m01", "Approve the launch email subject line", "next", "Quill has three options. Juniper recommends the second.", 1, 3, { human: true, project: P.launch, min: 5 }],
    ["m02", "Reply to sales about the booth banner", "next", "They need the final size by Friday.", 2, 2, { min: 10 }],
    ["m03", "Weekly review", "next", "Look at the dashboards, clear the inbox, pick three things for next week.", 3, 2, { repeat: "weekly", min: 30, energy: "high" }],
    ["m04", "Book flights for the spring conference", "next", "Check which days the booth is staffed.", 6, 2, { min: 20, place: "online" }],
    ["m05", "Submit the conference talk proposal", "next", "Deadline is the end of the month.", 9, 2, { project: P.talk, min: 60, energy: "high" }],
    ["m06", "Quarterly estimated tax payment", "next", "Amount is in the accountant's email.", -1, 3, { min: 15, place: "online" }],
    ["m07", "Book the dentist", "inbox", "", null, 0, {}],
    ["m08", "Ask design for the updated logo files", "waiting", "Asked on Monday. Blocks the slide template.", 2, 2, { place: "chat" }],
    ["m09", "Water the office plants", "next", "", 0, 1, { repeat: "weekly", min: 5 }],
    ["m10", "Plan the team dinner after launch", "someday", "Eight people. Ask about food preferences.", null, 0, {}],
    ["m11", "Try the new climbing gym", "someday", "", null, 0, {}],
    ["m12", "Send the invoice to the freelance photographer", "done", "", -1, 2, { done: -1 }],
    ["m13", "Renew the domain for the side blog", "done", "", -2, 2, { done: -2 }],
    ["m14", "Reply to the podcast invitation", "done", "", -4, 1, { done: -3 }],
  ];
  M.forEach(([id, title, status, details, due, priority, x]) => tasks.push({
    id, project_id: x.project ?? null, title, details, status, due: due === null ? null : dayStr(due), priority, claimed_by: null, claim_expires: null, owner: null,
    level: "personal", sprint_id: null, updated_at: at(x.done ?? -2), needs_human: !!x.human, completed_at: x.done ? at(x.done) : null, private: false,
    repeat: x.repeat ?? null, place: x.place ?? null, minutes: x.min ?? null, energy: x.energy ?? null }));

  const sprints = [
    { id: "s-launch", project_id: P.launch, goal: "Everything marketing owns is ready for the launch-day freeze.", ends_at: at(4), state: "active" },
    { id: "s-news-1", project_id: P.news, goal: "Ship the December issue and fix the signup form.", ends_at: at(-8), state: "closed" },
  ];
  const sprint_reports = [
    { sprint_id: "s-launch", bot: "Quill", done: ["t01", "t02"], not_done: "The launch email waits on the final feature list.", blocked: "Whether single sign-on ships", learned: "Short subject lines won every test we ran last month.", proposed_next: "Finish the email, then the release notes." },
    { sprint_id: "s-launch", bot: "Marlow", done: ["t12"], not_done: "The blog post review is half done.", blocked: "", learned: "Two claims in the draft were ahead of what engineering had confirmed.", proposed_next: "Check the post again once engineering answers." },
  ];

  const proposals = [
    ["pr1", "Quill", "Send the launch email to 4,214 customers", "Final copy is checked against the release notes. It goes from the company address at 9 am on launch day. Nothing is sent until you approve.", "send", "pending", -0.4, "https://example.com/preview/launch-email"],
    ["pr2", "Marlow", "Publish the launch blog post", "Every claim is checked except single sign-on, which engineering has not confirmed. Recommend publishing with that line removed.", "publish", "pending", -0.9, "https://example.com/preview/launch-post"],
    ["pr3", "Tern", "License stock footage for the demo video", "Two options. The cheaper one costs 79 for a one-year licence and covers the three clips we need. The other costs 240 for a full library we would not use. Recommend the 79 option.", "purchase", "pending", -1.3, null],
    ["pr4", "Juniper", "Move the newsletter to every two weeks during launch month", "Open rates drop when issues are weekly, but launch month has more news. Proposed for one month only, then back to monthly.", "scope", "pending", -1.8, null],
    ["pr5", "Fenn", "Pay an influencer for a launch post", "Quote of 1,500 for one post. Audience overlap with our customers is low.", "purchase", "rejected", -5, null],
    ["pr6", "Quill", "Publish the December newsletter", "Final issue, links checked.", "publish", "approved", -10, null],
    ["pr7", "Marlow", "Publish the refreshed pricing page copy", "Copy is checked against billing. Goes live when engineering switches the plans on.", "publish", "approved", -3, null],
    ["pr8", "Juniper", "Park the half marathon project until launch is done", "Nothing has moved in a month and launch week is the busiest.", "scope", "approved", -9, null],
    ["pr9", "Tern", "Buy a one-month analytics seat for the checkout comparison", "A short trial seat for the before and after comparison. 29.", "purchase", "approved", -6, null],
  ].map(([id, bot, title, body, kind, status, d, preview_url]) => ({ id, bot, title, body, kind, status, preview_url,
    created_at: at(d), decided_at: status === "pending" ? null : at(d + 0.3) }));

  const entries = [
    ["e1", P.launch, "sop", "Launch-day checklist", { steps: "9 am embargo lifts; blog post live; email sent; social post one; sales confirms demo requests are answered within one hour; engineering posts a status note at noon.", owner: "Head of marketing" }, "approved", "Juniper", -4],
    ["e2", P.launch, "decision", "Name the plans Starter, Team and Scale", { why: "Customer interviews found 'Basic' and 'Pro' confusing.", decided: "Starter, Team, Scale. Decided with sales and design." }, "approved", "Juniper", -12],
    ["e3", P.launch, "lesson", "Never announce a feature engineering has not confirmed", { what: "The first draft named single sign-on before it was confirmed.", next_time: "Marlow checks each claim against the feature flag sheet before review ends." }, "bot_checked", "Marlow", -1],
    ["e4", P.eng, "contact", "Engineering lead for release questions", { note: "Priya. Fastest on chat before 11 am. Changelog lives in the release channel.", example_only: "Fictional person" }, "approved", "Juniper", -14],
    ["e5", P.price, "reference", "Competitor plan comparison, December", { value: "Four competitors; entry plans from 19 to 39 a month.", source: "Fenn's watch, checked by Tern" }, "approved", "Tern", -5],
    ["e6", P.news, "lesson", "Subject lines under six words open better", { what: "The last three issues with short subject lines had higher open rates.", next_time: "Test two short options for every issue." }, "unreviewed", "Quill", -0.3],
    ["e7", P.deck, "reference", "Approved customer numbers for slides", { value: "Warehouse customer: 31 percent fewer late orders. Approved to use.", source: "Customer email, saved with the project" }, "unreviewed", "Tern", -0.6],
    ["e8", P.news, "decision", "Newsletter goes out on the second Tuesday", { why: "Tuesday has the best opens in the last year.", decided: "Second Tuesday, 9 am." }, "approved", "Juniper", -20],
    ["e9", P.case, "lesson", "Get the customer's number approved in writing first", { what: "A quote was held up for a week waiting for sign-off.", next_time: "Ask for approval of the numbers at the interview." }, "approved", "Juniper", -36],
  ].map(([id, project_id, kind, title, data, trust, bot, d]) => ({ id, project_id, kind, title, data, trust, bot, created_at: at(d) }));

  const daily_briefs = [{ day: dayStr(0), bot: "Juniper", body:
    `Good morning. Four things need you: the launch email, the blog post, the stock footage and the newsletter plan.\n\n` +
    `Moving: the launch sprint is on day three of seven. Quill is on the launch email and the release notes, and Marlow is checking the blog post.\n` +
    `Blocked: engineering has not said whether single sign-on ships, and design has not sent the logo files.\n` +
    `Done since yesterday: the competitor watch and the pricing table reached the pricing page, which is ready and waiting for engineering to switch the plans on.\n\n` +
    `Nothing else is waiting.`, updated_at: at(0, -2) }];

  // Activity: a few recent events, then deterministic filler across the last two weeks.
  const events = [];
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const projectTasks = tasks.filter((t) => t.level === "project");
  const actors = ["Quill", "Marlow", "Tern", "Fenn", "Juniper", "Quill", "Marlow", "Tern"];
  const kinds = ["note", "claim", "status", "status", "note", "create_task", "entry", "claim"];
  for (let d = 14; d >= 0; d--) {
    const weekend = [0, 6].includes(new Date(Date.now() - d * DAY).getDay());
    const n = d === 0 ? 4 : Math.round((weekend ? 2 : 7) + rnd() * 4);
    for (let i = 0; i < n; i++) {
      const k = Math.floor(rnd() * kinds.length), t = projectTasks[Math.floor(rnd() * projectTasks.length)];
      const hoursAgo = d * 24 + rnd() * (d === 0 ? 5 : 20);
      const done = kinds[k] === "status" && rnd() < 0.45;
      events.push({ at: at(0, -hoursAgo), actor: actors[k], kind: kinds[k], payload: { title: t.title, ...(kinds[k] === "status" ? { result: done ? "done" : "review" } : {}) } });
    }
  }
  events.push({ at: at(0, -0.3), actor: "Juniper", kind: "daily_brief", payload: { title: "Brief for today" } },
    { at: at(0, -0.4), actor: "Quill", kind: "proposal", payload: { title: "Send the launch email to 4,214 customers" } },
    { at: at(0, -1.2), actor: "Marlow", kind: "note", payload: { title: "Launch announcement blog post" } },
    { at: at(0, -2.5), actor: "Tern", kind: "status", payload: { title: "Pricing comparison table", result: "done" } },
    { at: at(0, -3.1), actor: "Fenn", kind: "note", payload: { title: "Competitor launch watch" } });
  events.sort((a, b) => a.at.localeCompare(b.at)).forEach((e, i) => (e.id = i + 1));

  return { projects, bots, tasks, sprints, sprint_reports, proposals, entries, daily_briefs, events };
}

// Made-up capability reports for the sample bots (what each bot says it can do). Invented claims only.
function sampleCapabilities() {
  const L = { mcp: "Custom MCP servers", away: "Works while away", schedules: "Schedules", webhook: "Woken by a webhook", web: "Web search and browsing", code: "Code and GitHub",
    files: "Files", memory: "Memory between chats", limits: "Usage limits", best: "Best kinds of tasks", handoff: "Tasks for another bot", quorum: "Quorumplane tools visible", privacy: "Data and privacy" };
  const it = (key, status, value, source) => [key, { label: L[key], status, value, source: source ?? null }];
  const sub = (subject, platform, model, plan, ageDays, rows, extra = {}) => ({ subject, header: { platform, model, plan }, filed_at: at(-ageDays), items: Object.fromEntries(rows), changes: [], upgrade_options: null, ...extra });
  const subjects = [
    sub("Juniper (chief of staff)", "Claude", "Sample model A", "Sample Team plan", 6, [
      it("mcp", "proven", "Can add a connector by URL, signs in with OAuth. Reads and writes; each write is logged."),
      it("away", "claimed", "Yes, through scheduled runs."), it("schedules", "claimed", "Daily at the shortest, set from the project."),
      it("webhook", "unsure", "Not sure. The docs mention it for one product only."), it("web", "documented", "Search and browsing are on.", "https://example.com/docs/web"),
      it("code", "claimed", "Can edit a repository and open pull requests."), it("memory", "claimed", "Remembers the project notes between chats."),
      it("limits", "claimed", "Long runs are capped per day. Sample figure only."), it("best", "claimed", "Planning, daily briefs, keeping the other bots on track."),
      it("handoff", "claimed", "Slide design goes to a different bot."), it("quorum", "proven", "All the chief of staff tools are visible."),
    ], { upgrade_options: { value: "A higher sample plan would raise the daily run cap. Not used for routing.", source: "https://example.com/plans" } }),
    sub("Quill (copywriter)", "ChatGPT", "Sample model B", "Sample Plus plan", 12, [
      it("mcp", "documented", "Custom connectors are available on this plan, read and write.", "https://example.com/docs/connectors"),
      it("away", "unsure", "Unsure whether it keeps working when the app is closed."), it("schedules", "claimed", "Daily and weekly tasks."),
      it("web", "claimed", "Search is on."), it("files", "claimed", "Reads documents and spreadsheets; creates documents and images for the site."),
      it("best", "claimed", "Drafting and rewriting copy: launch posts, emails, landing pages."), it("quorum", "proven", "Worker tools are visible."),
      ["privacy", { label: L.privacy, status: "disputed", value: "Says chat content is not used for training by default.", source: null, dispute: { by: "Marlow", note: "The sample policy page says the opposite for this plan; needs a person to check.", source: "https://example.com/policy" } }],
    ]),
    sub("Marlow (reviewer)", "Claude", "Sample model A", "Sample Pro plan", 3, [
      it("mcp", "proven", "Connected and tested with a real task."), it("code", "claimed", "Reads release notes and documents; checks claims against engineering's notes."),
      it("best", "claimed", "Careful review against the brand guide and the facts."), it("memory", "claimed", "Project notes only."), it("quorum", "proven", "Reviewer tools are visible."),
    ], { changes: [{ item: "Schedules", was: "Not available", now: "Daily runs from the project" }] }),
    sub("Tern (planner)", "Gemini", "Sample model C", "Sample Advanced plan", 41, [
      it("mcp", "unsure", "Unsure. Connectors may be limited to a few vendors."), it("away", "claimed", "No; works only when open."),
      it("web", "documented", "Search is on.", "https://example.com/docs/search"), it("files", "claimed", "Long documents and spreadsheets, including the pricing model."),
      it("best", "claimed", "Spreadsheets, pricing analysis and long research documents."), it("quorum", "unsure", "Not sure the tools show up yet."),
    ]),
    sub("Fenn (scout)", "Grok", "Sample model D", "Sample Premium plan", 9, [
      it("mcp", "claimed", "Can add a server by URL."), it("web", "documented", "Live search, including recent posts.", "https://example.com/docs/live"),
      it("schedules", "claimed", "Recurring tasks."), it("webhook", "claimed", "Can be pinged, then reads the details itself."),
      it("best", "claimed", "Fast competitor and social-media watching, short alerts."), it("quorum", "proven", "Scout tools are visible."),
    ]),
  ];
  return { prompt: "CAPABILITY REPORT\n(Sample prompt. The real app shows the full questionnaire to paste into any chat.)", status: [
    { subject: "Juniper (chief of staff)", due: false }, { subject: "Quill (copywriter)", due: false }, { subject: "Marlow (reviewer)", due: false },
    { subject: "Tern (planner)", due: true }, { subject: "Fenn (scout)", due: false }], subjects };
}

// A tiny stand-in for the database client: the same calls the screens make, answered from the data
// above. Every write is refused with a plain message, so nothing in the demo can be changed.
export function demoClient() {
  const D = sampleData();
  const query = (rows) => {
    let r = rows.slice();
    const b = {
      select: () => b,
      eq: (k, v) => ((r = r.filter((x) => x[k] === v)), b),
      neq: (k, v) => ((r = r.filter((x) => x[k] !== v)), b),
      not: (k, op, v) => { if (op === "in") { const s = String(v).replace(/[()]/g, "").split(","); r = r.filter((x) => !s.includes(x[k])); } return b; },
      gte: (k, v) => ((r = r.filter((x) => x[k] >= v)), b),
      order: (k, o = {}) => {
        const dir = o.ascending === false ? -1 : 1;
        r.sort((x, y) => { const nx = x[k] == null, ny = y[k] == null;
          if (nx || ny) return nx && ny ? 0 : (nx ? 1 : -1) * (o.nullsFirst ? -1 : 1);
          return (x[k] > y[k] ? 1 : x[k] < y[k] ? -1 : 0) * dir; });
        return b; },
      limit: (n) => ((r = r.slice(0, n)), b),
      then: (ok, bad) => Promise.resolve({ data: r, error: null }).then(ok, bad),
    };
    return b;
  };
  return {
    from: (t) => query(D[t] ?? []),
    rpc: async (fn) => fn === "is_owner" ? { data: true, error: null }
      : fn === "owner_capabilities" ? { data: sampleCapabilities(), error: null }
      : fn === "owner_get_prefs" ? { data: null, error: { message: "demo" } }
      : { data: null, error: { message: "This is a read-only demo with sample data, so nothing can be changed here. In the real app, you would be signed in and this would work." } },
    auth: { getSession: async () => ({ data: { session: null } }) },
  };
}
