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
    ["t08", P.launch, "Social posts for launch week", "next", "Five posts, one a day, in the voice-and-tone style guide. Scheduled after the blog post is approved.", 7, 1, null, {}],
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
    ["m01", "Approve the launch email subject line", "next", "Quill has three options. Juniper recommends the second.", 1, 3, { human: true, project: P.launch, min: 5, asker: "Quill" }],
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
    ["m15", "Needs you: Does single sign-on ship?", "inbox", "Does single sign-on ship in 2.0? I need a yes or no to finish the announcement.", null, 0, { human: true, project: P.launch, asker: "Quill", src: "t09", agoh: -2 }],
    ["m16", "Needs you: Updated logo files", "inbox", "Design has not sent the updated logo files. Can you ask them?", null, 0, { human: true, project: P.launch, asker: "Tern", src: "t26", agoh: -5 }],
    ["m17", "Needs you: Newsletter order", "inbox", "Should the newsletter go to paying customers first?", null, 0, { human: true, asker: "Marlow", agoh: -1 }],
  ];
  M.forEach(([id, title, status, details, due, priority, x]) => tasks.push({
    id, project_id: x.project ?? null, title, details, status, due: due === null ? null : dayStr(due), priority, claimed_by: null, claim_expires: null, owner: null,
    asked_by: x.asker ?? null, source_task: x.src ?? null, created_at: at(0, x.agoh ?? -48),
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
    ["e10", P.news, "template", "Newsletter issue layout", { layout: ["Subject line under six words", "One-sentence opener", "Three short items, each with one link", "One thing to try this week", "Sign-off with the reply address"], note: "Fill each line; keep the whole issue under 300 words." }, "bot_checked", "Quill", -3],
    ["e9", P.case, "lesson", "Get the customer's number approved in writing first", { what: "A quote was held up for a week waiting for sign-off.", next_time: "Ask for approval of the numbers at the interview." }, "approved", "Juniper", -36],
  ].map(([id, project_id, kind, title, data, trust, bot, d]) => ({ id, project_id, kind, title, data, trust, bot, created_at: at(d) }));

  const daily_briefs = [{ day: dayStr(0), bot: "Juniper", body:
    `Good morning. Four things need you: the launch email, the blog post, the stock footage and the newsletter plan.\n\n` +
    `Moving: the launch sprint is on day three of seven. Quill is on the launch email and the release notes, and Marlow is checking the blog post.\n` +
    `Blocked: engineering has not said whether single sign-on ships, and design has not sent the logo files.\n` +
    `Done since yesterday: the competitor watch and the pricing table reached the pricing page, which is ready and waiting for engineering to switch the plans on.\n\n` +
    `AI USAGE\nClaude: 62%, +12 since yesterday.\nGrok: 4%, new week (last week ended at 71%).\nAntigravity: Gemini models 18%, +6 since yesterday.\n\n` +
    `Nothing else is waiting.`, read_at: null, read_by: null, updated_at: at(0, -2) }];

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
      events.push({ at: at(0, -hoursAgo), actor: actors[k], kind: kinds[k], task_id: t.id, payload: { title: t.title, ...(kinds[k] === "status" ? { result: done ? "done" : "review" } : {}) } });
    }
  }
  const tid = (title) => tasks.find((x) => x.title === title)?.id ?? null;
  events.push({ at: at(0, -0.3), actor: "Juniper", kind: "daily_brief", payload: { title: "Brief for today" } },
    { at: at(0, -0.4), actor: "Quill", kind: "proposal", task_id: tid("Launch announcement blog post"), payload: { title: "Send the launch email to 4,214 customers" } },
    { at: at(0, -1.2), actor: "Marlow", kind: "note", task_id: tid("Launch announcement blog post"), payload: { title: "Launch announcement blog post" } },
    { at: at(0, -2.5), actor: "Tern", kind: "status", task_id: tid("Pricing comparison table"), payload: { title: "Pricing comparison table", result: "done" } },
    { at: at(0, -2.9), actor: "Quill", kind: "status", task_id: tid("Launch announcement blog post"), payload: { title: "Launch announcement blog post", result: "blocked", from: "review" } },
    { at: at(0, -0.2), actor: "Fenn", kind: "mood", payload: { mood: "happy" } },
    { at: at(0, -0.5), actor: "Juniper", kind: "mood", payload: { mood: "happy" } },
    { at: at(0, -3.1), actor: "Fenn", kind: "note", task_id: tid("Competitor launch watch"), payload: { title: "Competitor launch watch" } });
  events.sort((a, b) => a.at.localeCompare(b.at)).forEach((e, i) => (e.id = i + 1));

  // Fields the redesigned screens read: order, subtasks, sections, assignment.
  const sections = [["sec-content", P.launch, "Content", 1], ["sec-ops", P.launch, "Launch day", 2], ["sec-copy", P.price, "Copy", 1]].map(([id, project_id, name, sort_order]) => ({ id, project_id, name, sort_order }));
  const secOf = { t03: "sec-content", t04: "sec-content", t05: "sec-content", t08: "sec-content", t06: "sec-ops", t07: "sec-ops", t09: "sec-ops", t12: "sec-copy", t14: "sec-copy", t16: "sec-copy" };
  tasks.forEach((t, i) => { t.parent_id = null; t.sort_order = i + 1; t.section_id = secOf[t.id] ?? null; t.assigned_to = null; t.hidden = false; t.created_at = at(-12 + (i % 9)); });
  [["m05a", "m05", "Draft the abstract (150 words)", "next"], ["m05b", "m05", "Pick two stories from customers", "next"], ["m05c", "m05", "Ask Dana for a review", "waiting"],
   ["t04a", "t04", "Subject line variants", "doing"], ["t04b", "t04", "Final feature list into paragraph two", "blocked"]].forEach(([id, parent, title, status], i) => {
    const pt = tasks.find((x) => x.id === parent);
    tasks.push({ ...pt, id, parent_id: parent, title, status, details: null, sort_order: 100 + i, claimed_by: status === "doing" ? "Quill" : null, due: null, needs_human: false, completed_at: null, section_id: pt.section_id }); });
  tasks.find((x) => x.id === "m03").private = true;
  tasks.find((x) => x.id === "t13").assigned_to = "Tern";

  return { projects, bots, tasks, sprints, sprint_reports, proposals, entries, daily_briefs, events, sections };
}

// Answers to the owner_* reads the redesigned screens use, built from the sample data.

// Lists demo (read-only): two stores, a packing list and a template a bot made. All invented.
const LISTS_DEMO = (() => {
  const it = (n, section, qty) => ({ name: n, section, qty });
  const T = {
    "t-heb": { name: "H-E-B", use_quantities: true, use_sections: true, created_by: "owner", project: null, items: [it("Bananas", "Produce", 1), it("Baby spinach", "Produce", 1), it("Lemons", "Produce", 3), it("Sourdough", "Bakery", 1), it("Milk, 1 gal", "Dairy and eggs", 1), it("Eggs, dozen", "Dairy and eggs", 1), it("Greek yogurt", "Dairy and eggs", 2), it("Pasta", "Pantry", 2), it("Olive oil", "Pantry", 1)] },
    "t-wal": { name: "Walmart", use_quantities: true, use_sections: true, created_by: "owner", project: null, items: [it("Paper towels", "Household", 1), it("Dish soap", "Household", 1), it("Batteries, AA", "Electronics", 1)] },
    "t-pack": { name: "Weekend packing", use_quantities: false, use_sections: false, created_by: "owner", project: null, items: ["Phone charger", "Toothbrush", "Rain jacket", "Running shoes", "Sunglasses", "Swimsuit"].map((n) => it(n, null, null)) },
    "t-launch": { name: "Launch-day checklist", use_quantities: false, use_sections: true, created_by: "Marlow", project: "Launch - Tidepool 2.0", items: [it("Landing page live", "Before", null), it("Demo video published", "Before", null), it("Announcement scheduled", "Before", null), it("Post in the customer channel", "During", null), it("Reply to first comments", "During", null), it("Send the results summary", "After", null)] },
  };
  Object.entries(T).forEach(([k, t]) => { t.id = k; t.hidden = false; t.items.forEach((x, i) => { x.id = k + "-" + i; }); });
  const L = {
    "l-heb": { name: "H-E-B · Sat", status: "open", tpl: "t-heb", items: [["Bananas", 0], ["Baby spinach", 0], ["Lemons", 0], ["Sourdough", 0], ["Milk, 1 gal", 0], ["Eggs, dozen", 0], ["Pasta", 1], ["Olive oil", 1], ["Birthday candles", 0, true]] },
    "l-pack": { name: "Packing · Austin trip", status: "open", tpl: "t-pack", items: [["Phone charger", 1], ["Toothbrush", 1], ["Rain jacket", 0], ["Running shoes", 0], ["Sunglasses", 1]] },
    "l-old": { name: "H-E-B · last week", status: "done", tpl: "t-heb", items: [["Bananas", 1], ["Milk, 1 gal", 1], ["Eggs, dozen", 1]] },
  };
  const build = (id) => { const l = L[id]; if (!l) return null; const t = T[l.tpl];
    return { id, name: l.name, status: l.status, use_quantities: t.use_quantities, template_id: t.id, created_at: at(l.status === "open" ? -1 : -8), finished_at: l.status === "done" ? at(-7) : null,
      items: l.items.map(([n, c, extra], i) => { const m = t.items.find((x) => x.name === n); return { id: id + "-" + i, name: n, section: m?.section ?? null, qty: m?.qty && m.qty > 1 ? m.qty : null, checked: !!c, checked_at: null, extra: !!extra, added_by: "owner" }; }) }; };
  return {
    overview: () => ({ lists: Object.keys(L).map((id) => { const b = build(id); return { id, name: b.name, status: b.status, created_at: b.created_at, finished_at: b.finished_at, total: b.items.length, left: b.items.filter((x) => !x.checked).length }; }),
      templates: Object.values(T).map((t) => ({ id: t.id, name: t.name, created_by: t.created_by, project: t.project, hidden: false, use_quantities: t.use_quantities, use_sections: t.use_sections, items: t.items.length, sections: new Set(t.items.map((x) => x.section).filter(Boolean)).size })) }),
    template: (id) => (T[id] ? { data: T[id], error: null } : { data: null, error: { message: "template_not_found" } }),
    list: (id) => { const b = build(id); return b ? { data: b, error: null } : { data: null, error: { message: "list_not_found" } }; },
  };
})();

function demoRpc(D, fn, a) {
  const row = (t) => ({ id: t.id, title: t.title, status: t.status, parent_id: t.parent_id, section_id: t.section_id, sort_order: t.sort_order, assigned_to: t.assigned_to, claimed_by: t.claimed_by, due: t.due,
    priority: t.priority, private: t.private, hidden: t.private, level: t.level, needs_human: t.needs_human, kind: "task", project_id: t.project_id, created_at: t.created_at, updated_at: t.updated_at,
    completed_at: t.completed_at, children: D.tasks.filter((c) => c.parent_id === t.id).length });
  const botsOf = (pid) => D.bots.filter((b) => b.lane_projects.includes(pid));
  const open = (t) => !["done", "dropped"].includes(t.status);
  const ok = (data) => ({ data, error: null });
  const evFor = (pred) => D.events.filter(pred).slice().reverse().map((e) => ({ id: e.id, at: e.at, actor: e.actor, kind: e.kind, task_id: null, task_title: e.payload?.title ?? null, payload: e.payload }));
  const page = (evs, before) => { const l = evs.filter((e) => before == null || e.id < before).slice(0, 30); return ok({ events: l, next_before: l.length === 30 ? l[l.length - 1].id : null }); };
  switch (fn) {
    case "owner_bot_notes": {   // a bot's own scratch pad (sample notes for the demo)
      const nm = (D.bots.find((x) => x.id === a.p_id) ?? {}).name ?? "Quill";
      return ok([{ key: "style-notes", version: 4, updated_at: at(-1), content: `Voice for ${nm}: short sentences, no exclamation marks.\nAlways name the launch date in the first line.` },
        { key: "open-questions", version: 2, updated_at: at(-3), content: "Does single sign-on ship in 2.0? Ask Robert before the announcement.\nLogo files are still with design." },
        { key: "routine", version: 7, updated_at: at(-6), content: "1. Read my brief.\n2. Claim one task.\n3. Leave a note before stopping." }]);
    }
    case "owner_rules": return ok({ proposals: [{ id: "rc-demo-1", key: "role:worker", bot: "Quill", reason: "Two tasks sat unclaimed over a weekend because nobody said who picks up urgent work.", created_at: new Date(Date.now() - 2 * 36e5).toISOString(), base_version: 2, current_version: 2,
      current_body: "Claim one task at a time, write down what you did when you finish, and hand it to a reviewer.",
      body: "Claim one task at a time, write down what you did when you finish, and hand it to a reviewer.\nIf a task is marked urgent and nobody has claimed it for a day, say so in the task's notes." }], docs: [
      { key: "general", version: 3, body: "Ask the owner before spending money, sending anything outside the board, or publishing. Keep no secrets here. Never approve your own work.", changed_by: "owner", at: new Date(Date.now() - 6 * 864e5).toISOString() },
      { key: "role:worker", version: 2, body: "Claim one task at a time, write down what you did when you finish, and hand it to a reviewer.", changed_by: "owner", at: new Date(Date.now() - 9 * 864e5).toISOString() },
      { key: "role:reviewer", version: 1, body: "Check the work against the task. Approve small things yourself; send anything public to the owner.", changed_by: "owner", at: new Date(Date.now() - 9 * 864e5).toISOString() },
      { key: "role:chief_of_staff", version: 1, body: "Sort the Inbox, keep the projects moving, and ask the owner when unsure.", changed_by: "owner", at: new Date(Date.now() - 9 * 864e5).toISOString() }] });
    case "owner_waiting_on": {   // fictional sample: what the demo projects wait on
      const it = (project, title, what, next, days, none, id) => ({ task_id: id ?? "w-" + title, project, project_id: (D.projects.find((x) => x.name === project) ?? {}).id, title, status: "blocked", waiting_on: what, next, since: at(-days), days, no_reason: !!none, sent_to_chief: false });
      const g = { owner: [it("Launch - Tidepool 2.0", "Confirm what ships in 2.0", "The owner: decide whether single sign-on makes the release.", "Quill writes the announcement.", 2, false, "t09")],
        project: [it("Sales - Conference deck", "Design the slide template", "The Engineering - Release handoff project: final feature list.", "Marlow builds the template.", 1)], person: [], date: [it("Launch - Tidepool 2.0", "Book the webinar room", "The venue replies by 2027-01-08.", "Confirm the date with the team.", 3)],
        none: [it("Launch - Tidepool 2.0", "Draft the press note", null, null, 1, true)] };
      return ok({ total: 4, counts: { owner: 1, project: 1, person: 0, date: 1, none: 1 }, groups: g });
    }
    case "owner_get_daily_limits": return ok({ tasks: { per_bot: 10, shared: 40, used_today: 31 }, entries: { per_bot: 20, shared: 60, used_today: 17 }, requests: { per_bot: 10, shared: 30, used_today: 6 } });
    case "owner_lists_overview": return ok(LISTS_DEMO.overview());
    case "owner_get_template": return LISTS_DEMO.template(a.p_id);
    case "owner_get_list": return LISTS_DEMO.list(a.p_id);
    case "owner_suggested_closings": return ok(D.tasks.filter((t) => t.level === "personal" && !t.human && !(D.sgGone ??= new Set()).has(t.id) && ["m04", "m06", "m07"].includes(t.id)).map((t, i) => ({ id: t.id, title: t.title, project: (D.projects.find((x) => x.id === t.project_id) ?? {}).name ?? null,
      by: { m04: "Quill", m06: "Marlow", m07: "Tern" }[t.id], reason: { m04: "You said in chat on Friday that these were booked.", m06: "The payment shows as paid in the account.", m07: "You said the appointment was made." }[t.id], at: at(0, -(i + 1) * 5) })));
    case "owner_close_suggested": (a.p_ids ?? []).forEach((i) => (D.sgGone ??= new Set()).add(i)); return ok({ closed: a.p_ids ?? [], skipped: 0 });
    case "owner_decline_suggested": (D.sgGone ??= new Set()).add(a.p_id); return ok({ id: a.p_id });
    case "owner_wake_limits": return ok({ global_daily_cap: 24, group_seconds: 600, starts_limited: false, writes_limited: false });
    case "owner_wake_overview": return ok({ wait_before: 60, wait_between: 600, starts_limited: false, total_cap: 200, total_setting: 24, total_24h: 5, light_starts: 2,
      projects: D.projects.filter((p) => p.state !== "closed").map((p) => ({ id: p.id, name: p.name, state: p.state, private: false, pace_set: null, pace: p.state === "focus" ? "focus" : p.state === "open" ? "light" : "off",
        bots: botsOf(p.id).filter((b) => !["chief_of_staff", "observer"].includes(b.role)).map((b) => ({ id: b.id, name: b.name, display_name: b.name, configured: b.id === "b-quill", enabled: true, wakes_24h: b.id === "b-quill" ? 2 : 0,
          state: b.id === "b-quill" ? "grouping" : "nothing_waiting", due_at: at(0.02) })) })) });
    case "owner_limits_overview": return ok({ starts_limited: false, writes_limited: false, wake_total_setting: 24, wake_total_cap: 200, wake_total_24h: 5, light_starts: 2, requests_24h: 412,
      ceilings: { bot_writes: 500, connection_writes: 5000, project_starts: 75, all_starts: 200, all_requests: 2700 },
      bots: D.bots.filter((b) => b.role !== "observer").map((b, i) => ({ id: b.id, name: b.name, display_name: b.name, role: b.role, platform: b.platform, paused: !!b.paused, parent_bot: null,
        reads: 40 - i * 5, calls: 60 - i * 7, bytes: 90000 - i * 9000, starts: b.id === "b-quill" ? 2 : 0, tasks: i, entries: 2 + i, requests: i % 2, own_routine: b.role === "chief_of_staff", wake_configured: b.id === "b-quill",
        cap: { tasks: 500, entries: 500, requests: 500, starts: 75 }, would_be: { tasks: 10, entries: 20, requests: 10, starts: 2 }, days: [55, 48, 61, 50, 58, 44, 60 - i * 7] })) });
    case "owner_limit_alerts": return ok([]);
    case "owner_set_project_wake_pace": case "owner_set_start_waits": case "owner_set_project_level": case "owner_close_project": case "owner_reopen_project": case "owner_set_limit_switch": case "owner_set_light_starts": case "owner_ack_limit_alert": case "owner_set_bot_limits": return ok({ ok: true });
    case "owner_schedules": return ok(a.p_bot !== "b-quill" ? [] : [
      { id: "s-check", kind: "checkin", times: ["08:00", "12:00", "16:00"], days: [1, 2, 3, 4, 5], time_zone: "America/Chicago", enabled: true, set_by: "owner", next: at(0.1) },
      { id: "s-job", kind: "job", times: ["07:30"], days: [1], time_zone: "America/Chicago", title: "Draft the week's newsletter", details: "Read what shipped last week and write a first draft for review.", project_id: "p-newsletter", enabled: true, set_by: "owner", next: at(3) }]);
    case "owner_save_schedule": case "owner_remove_schedule": return ok({ ok: true });
    case "owner_set_wake_limits": return ok({ ok: true });
    case "owner_set_daily_limits": return ok({ saved: true });
    case "owner_wake_status": return ok(a.p_bot === "b-quill" ? { configured: true, enabled: true, daily_cap: 75, pace: "focus", queued: false, last_wake_at: at(-3), last_status: 200, empty_in_a_row: 0, wakes_24h: 1, state: { state: "nothing_waiting" } } : { configured: false });
    case "owner_projects_list": return ok(D.projects.map((p) => { const ts = D.tasks.filter((t) => t.project_id === p.id && t.level === "project");
      return { id: p.id, name: p.name, area: p.name.split(" - ")[0], state: p.state, private: false, last_touched: at(0, -([0.3, 5, 27, 2, 0.7, 52, 200, 900][D.projects.indexOf(p)] ?? 100)), created_at: at(-30), open_tasks: ts.filter(open).length, in_review: ts.filter((t) => t.status === "review").length,
        blocked: ts.filter((t) => t.status === "blocked").length, done_this_week: ts.filter((t) => t.status === "done" && new Date(t.completed_at) > Date.now() - 7 * DAY).length,
        bots: botsOf(p.id).map((b) => ({ id: b.id, name: b.name, display_name: b.name, role: b.role, paused: b.paused })) }; }));
    case "owner_project_overview": { const p = D.projects.find((x) => x.id === a.p_id); if (!p) return { data: null, error: { message: "project_not_found" } };
      const ts = D.tasks.filter((t) => t.project_id === p.id && t.level === "project"), counts = {}; ts.forEach((t) => (counts[t.status] = (counts[t.status] ?? 0) + 1));
      const sp = D.sprints.find((s) => s.project_id === p.id && s.state === "active");
      return ok({ project: { ...p, area: p.name.split(" - ")[0] }, counts, sections: D.sections.filter((s) => s.project_id === p.id).map((s) => ({ id: s.id, name: s.name, sort_order: s.sort_order, open: ts.filter((t) => t.section_id === s.id && open(t)).length })),
        unsectioned_open: ts.filter((t) => !t.section_id && !t.parent_id && open(t)).length, bots: botsOf(p.id).map((b) => ({ id: b.id, name: b.name, display_name: b.name, role: b.role, platform: b.platform, paused: b.paused, last_seen: b.last_seen })),
        knowledge: { entries: D.entries.filter((e) => e.project_id === p.id).length, notes: 2 }, brief: { version: 3, changed_by: "Juniper", at: at(-6) }, last_event_at: at(0, -1), active_sprint: sp ? { id: sp.id, goal: sp.goal } : null }); }
    case "owner_project_tasks": { let ts = D.tasks.filter((t) => t.project_id === a.p_id && t.level === "project");
      if (a.p_status === "open") ts = ts.filter(open); else if (a.p_status === "done") ts = ts.filter((t) => t.status === "done");
      return ok({ tasks: ts.sort((x, y) => x.sort_order - y.sort_order).map(row), next: null }); }
    case "owner_project_activity": { const titles = new Set(D.tasks.filter((t) => t.project_id === a.p_id).map((t) => t.title)); return page(evFor((e) => titles.has(e.payload?.title)), a.p_before); }
    case "owner_read_note": return ok({ key: a.p_key, version: 4, updated_by: "Marlow", updated_at: at(-2), content: "# Voice and tone\n\nWrite like a **friendly neighbour**.\n\n- Short sentences\n- No jargon\n- Always say what happens next\n\n| Do | Don't |\n|---|---|\n| Say thanks | Shout |\n" });
    case "owner_project_knowledge": return ok({ entries: D.entries.filter((e) => e.project_id === a.p_id), notes: [{ id: "n1", key: "voice-and-tone", version: 4, updated_by: "Marlow", updated_at: at(-2), size: 900 }, { id: "n2", key: "launch-glossary", version: 2, updated_by: "Quill", updated_at: at(-5), size: 400 }], next: null });
    case "owner_bot_profile": { const b = D.bots.find((x) => x.id === a.p_id); if (!b) return { data: null, error: { message: "unknown_bot" } };
      return ok({ bot: { ...b, display_name: b.name, model: "Sample model", unattended: false, connection_name: null, platform_source: "sign-in", created_at: at(-20), parent_bot: null }, connection: null, sub_bots: [],
        projects: D.projects.filter((p) => b.lane_projects.includes(p.id)).map((p) => ({ id: p.id, name: p.name, private: false })),
        counts: { holding: D.tasks.filter((t) => t.claimed_by === b.name && t.status === "doing").length, assigned: D.tasks.filter((t) => t.assigned_to === b.name).length, entries: D.entries.filter((e) => e.bot === b.name).length, events_7d: D.events.filter((e) => e.actor === b.name).length },
        last_event_at: at(0, -1), last_capability_report: at(-6) }); }
    case "owner_bot_activity": { const b = D.bots.find((x) => x.id === a.p_id); return page(evFor((e) => e.actor === b?.name), a.p_before); }
    case "owner_bot_knowledge": { const b = D.bots.find((x) => x.id === a.p_id); return ok({ entries: D.entries.filter((e) => e.bot === b?.name), notes: [], next: null }); }
    case "owner_bot_tasks": { const b = D.bots.find((x) => x.id === a.p_id); return ok({ tasks: D.tasks.filter((t) => (t.claimed_by === b?.name || t.assigned_to === b?.name) && open(t)).map(row) }); }
    case "owner_bots_usage": { const k = a.p_range === "7d" ? 5 : a.p_range === "30d" ? 19 : 1;
      const base = { Juniper: [260, 0.4, 7], Quill: [1900, 9.6, 3], Marlow: [420, 1.8, 11], Tern: [310, 1.1, 6], Fenn: [190, 0.3, 2], Wick: [0, 0, 0] };
      return ok(D.bots.map((b) => { const [r, mb, t] = base[b.name] ?? [100, 0.1, 1];
        return { id: b.id, name: b.name, display_name: b.name, role: b.role, platform: b.platform, paused: b.paused, totals: { calls: r * k, bytes_out: Math.round(mb * 1048576 * k), finished: t * (k > 1 ? k : 1) }, normal_per_hour: 13,
          state: b.name === "Quill" ? { episode: "ep1", level: "warning", code: "repeat", text: "Possible loop: the same call 60 times in 10 minutes" } : b.name === "Wick" ? { episode: "ep2", level: "warning", code: "busy", text: "Quiet: nothing for 24 h, normally active" } : null }; })); }
    case "owner_bot_usage": { const b = D.bots.find((x) => x.id === a.p_id); const loop = b?.name === "Quill";
      return ok({ normal_per_hour: 13, top_repeats: loop ? [{ action: "list tasks", times: 60, bucket: "10 min" }] : [],
        series: Array.from({ length: 24 }, (_, i) => { const c = Math.round(13 * (0.7 + 0.6 * Math.abs(Math.sin(i * 1.7))) * (loop && i > 16 ? 2 + (i - 16) : 1));
          return { hour: i, calls: c, reads: Math.round(c * 0.85), changes: Math.round(c * 0.15), refused: loop && i > 18 ? 6 : 0, bytes_in: c * 9000, bytes_out: c * 3000, added: i % 3 === 0 ? 1 : 0, baseline: 13 }; }) }); }
    case "owner_plan_usage": { // made-up plan figures
      const m = (platform, name, used, extra = {}) => ({ platform, name, meter: "week", used, day: dayStr(0), today: true, read_at: at(0, -1), source: name, resets_at: at(3), since: dayStr(-1), since_yesterday: true, change: 0, new_week: false, days: [], ...extra });
      return ok([m("claude", "Claude", 62, { change: 12, days: [8, 11, 6, 9, 14, 0, 12] }), m("grok", "Grok", 4, { change: null, new_week: true, last_week: 71, resets_at: at(6), days: [9, 13, 10, 16, 12, 11, 4] }),
        m("antigravity", "Antigravity", 18, { meter: "Gemini models", change: 6 }), m("antigravity", "Antigravity", 0, { meter: "Claude and GPT models" }),
        m("gemini", "Gemini app", 35, { day: dayStr(-3), today: false, source: "owner", read_at: at(-3), since: dayStr(-4), since_yesterday: false, change: 5 })]); }
    case "owner_report_usage": return ok([]);
    case "owner_usage_alerts": return ok([{ episode: "ep1", bot_id: "b-quill", name: "Quill", display_name: "Quill", level: "warning", code: "repeat", text: "Possible loop: the same call 60 times in 10 minutes", since: at(0, -1), blocked_until: null }]);
    default: return null;
  }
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
      or: (s) => { const cs = String(s).split(",").map((c) => c.split(".")); r = r.filter((x) => cs.some(([k, op, v]) => op === "lte" ? x[k] != null && x[k] <= v : op === "eq" ? String(x[k]) === v : false)); return b; },
      in: (k, vs) => ((r = r.filter((x) => vs.includes(x[k]))), b),
      lte: (k, v) => ((r = r.filter((x) => x[k] != null && x[k] <= v)), b),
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
    rpc: async (fn, args) => demoRpc(D, fn, args ?? {}) ?? (fn === "is_owner" ? { data: true, error: null }
      : fn === "owner_capabilities" ? { data: sampleCapabilities(), error: null }
      : fn === "owner_get_prefs" ? { data: null, error: { message: "demo" } }
      : { data: null, error: { message: "This is a read-only demo with sample data, so nothing can be changed here. In the real app, you would be signed in and this would work." } }),
    auth: { getSession: async () => ({ data: { session: null } }) },
  };
}
