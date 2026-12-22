// The public demo's data. Everything here is invented: no real people, businesses or accounts.
// The demo page never contacts a database. It draws the same screens as the app from this file,
// so a visitor cannot see (or reach) anything private, and nothing needs resetting.
// Dates are written as offsets from now ("2 days ago", "due in 3 days"), so the demo never looks stale.

const HOUR = 36e5, DAY = 864e5;
const at = (days, hours = 0) => new Date(Date.now() + days * DAY + hours * HOUR).toISOString();
const dayStr = (n) => new Date(Date.now() + n * DAY).toLocaleDateString("en-CA");

export function sampleData() {
  const P = { bak: "p-bakery", gh: "p-greenhouse", choir: "p-choir", shed: "p-shed", bike: "p-bike", pod: "p-podcast" };
  const projects = [
    [P.bak, "Bakery - Operations manual", "focus", "Write the opening, closing and allergen procedures so any new baker can run a shift."],
    [P.gh, "Greenhouse - Spring tomatoes", "open", "Plan, sow and log a spring tomato crop for the community greenhouse."],
    [P.choir, "Choir - Winter concert", "open", "Run the winter concert: programme, hall, rehearsals, posters and tickets."],
    [P.shed, "Home - Garden shed rebuild", "open", "Replace the old garden shed before the autumn rains."],
    [P.bike, "Workshop - Bike repair mornings", "parked", "Start a monthly bike repair morning at the library. Parked until the spring."],
    [P.pod, "Podcast - Local history season one", "closed", "Record and publish six episodes about the town's history. Shipped."],
  ].map(([id, name, state, goal]) => ({ id, name, state, goal, private: false }));

  const bots = [
    ["b-juniper", "Juniper", "claude", "chief_of_staff", false, 0.2, 4, []],
    ["b-pike", "Pike", "chatgpt", "worker", false, 0.5, 2, [P.bak, P.choir]],
    ["b-marlow", "Marlow", "claude", "reviewer", false, 1.5, 3, [P.bak, P.choir, P.gh]],
    ["b-tern", "Tern", "gemini", "worker", false, 0.8, 2, [P.gh, P.shed]],
    ["b-fenn", "Fenn", "grok", "scout", false, 3, 1, [P.shed, P.bike]],
    ["b-wick", "Wick", "duet", "worker", true, 30, 2, [P.bike]],
  ].map(([id, name, platform, role, paused, ageH, cap, lane]) => ({ id, name, platform, role, paused, last_seen: at(0, -ageH), doing_cap: cap, lane_projects: lane }));

  // [id, project, title, status, details, due (days from today), priority, claimed by, extras]
  const T = [
    ["t01", P.bak, "Draft opening checklist", "done", "Eleven steps from unlocking the shop to switching on the display lights.", -9, 2, null, { done: -5 }],
    ["t02", P.bak, "Write closing checklist", "review", "Draft is ready. Marlow is checking it for missing cleaning steps.", -1, 2, "Pike", { sprint: 1, upd: -20 }],
    ["t03", P.bak, "Allergen labelling rules", "doing", "One page covering the 14 major allergens, in plain language. Waiting on the seed loaf ingredient sheet for the last row.", 2, 3, "Pike", { sprint: 1, lease: 3 }],
    ["t04", P.bak, "Review allergen labelling draft", "next", "Check against the supplier sheets once the draft is in.", 3, 2, null, { sprint: 1 }],
    ["t05", P.bak, "Proofing times by season", "next", "A small table: dough type, room temperature, minutes.", 4, 1, null, { sprint: 1 }],
    ["t06", P.bak, "Cleaning rota template", "inbox", "Idea from the Tuesday shift: one sheet that rotates the jobs weekly.", null, 0, null, {}],
    ["t07", P.bak, "Oven maintenance log format", "blocked", "Blocked: needs the oven model number from the owner before the service schedule can be written.", 1, 2, null, { sprint: 1, human: true }],
    ["t08", P.bak, "Flour supplier price comparison", "waiting", "Two mills asked for quotes. Replies are due Friday.", 5, 1, null, {}],
    ["t09", P.bak, "Sourdough starter care guide", "done", "Feeding schedule, storage, and what to do after a holiday.", -4, 1, null, { done: -2, sprint: 1 }],
    ["t10", P.bak, "Choose a label printer", "review", "Two models compared. See the purchase proposal waiting for approval.", 2, 2, "Marlow", { sprint: 1, upd: -30 }],
    ["t11", P.bak, "Photograph the proofing room", "someday", "Nice to have for the printed manual.", null, 0, null, {}],
    ["t12", P.gh, "Choose tomato varieties", "done", "Three varieties picked: one early, one cherry, one for sauce. Reasons are in the notes.", -12, 2, null, { done: -9 }],
    ["t13", P.gh, "Sowing calendar", "doing", "Weekly sowing dates, working back from the last frost date.", 1, 2, "Tern", { lease: 6 }],
    ["t14", P.gh, "Order seed trays and compost", "waiting", "Waiting on the garden centre's quote.", 3, 1, null, {}],
    ["t15", P.gh, "Check the heater thermostat", "next", "It cut out twice last week. Check before the first sowing.", -1, 3, null, {}],
    ["t16", P.gh, "Watering schedule", "next", "Drip line timings for seedlings, then for fruiting plants.", 7, 1, null, {}],
    ["t17", P.gh, "Soil test results", "inbox", "Kit arrived. Needs someone to read the colour chart.", null, 0, null, {}],
    ["t18", P.gh, "Companion planting research", "someday", "Basil, marigolds, anything else worth the space.", null, 0, null, {}],
    ["t19", P.choir, "Book the hall for dress rehearsal", "done", "Booked for the Thursday before the concert, 7 to 9.", -14, 2, null, { done: -11 }],
    ["t20", P.choir, "Rehearsal schedule", "done", "Eight rehearsals, shared with all sections.", -10, 1, null, { done: -8 }],
    ["t21", P.choir, "Programme running order", "review", "Draft order has two carols back to back in the second half. Marlow flagged it.", 2, 2, "Marlow", { upd: -6 }],
    ["t22", P.choir, "Print posters", "doing", "Layout is approved. Quote from the print shop is for 60 copies.", 2, 3, "Pike", { lease: 20 }],
    ["t23", P.choir, "Ticket pricing", "waiting", "The committee votes on Monday.", 5, 2, null, {}],
    ["t24", P.choir, "Confirm the accompanist", "blocked", "Blocked: waiting for an answer to the invitation. Needs a person to ring.", 0, 3, null, { human: true }],
    ["t25", P.choir, "Steward volunteer list", "next", "Eight stewards, two per door.", 12, 1, null, {}],
    ["t26", P.choir, "Thank-you notes", "someday", "After the concert.", null, 0, null, {}],
    ["t27", P.shed, "Get three quotes", "waiting", "Two quotes in. Third builder is on holiday until next week.", -3, 3, null, {}],
    ["t28", P.shed, "Foundation options", "doing", "Comparing concrete pads, paving slabs and ground screws for a 3 by 2.4 m shed.", 4, 2, "Fenn", { lease: -3 }],
    ["t29", P.shed, "Clear the old shed", "next", "Needs a dry weekend and two people.", 10, 1, null, {}],
    ["t30", P.shed, "Pick cladding", "inbox", "Cedar, larch or painted softwood.", null, 0, null, {}],
    ["t31", P.bike, "Find a venue", "someday", "Library said yes in principle.", null, 0, null, {}],
    ["t32", P.bike, "Tool list", "inbox", "Pump, stand, spoke key, tyre levers.", null, 0, null, {}],
    ["t33", P.pod, "Publish episode six", "done", "Live on all the usual apps.", -30, 2, null, { done: -28 }],
    ["t34", P.pod, "Thank the interviewees", "done", "Cards posted.", -27, 1, null, { done: -26 }],
    ["t35", P.pod, "Season review", "done", "What worked, what to change for season two.", -25, 1, null, { done: -24 }],
  ];
  const sprintId = { 1: "s-bakery", };
  const tasks = T.map(([id, project_id, title, status, details, due, priority, claimed_by, x]) => ({
    id, project_id, title, details, status, due: due === null ? null : dayStr(due), priority, claimed_by,
    claim_expires: x.lease ? at(0, x.lease) : null, owner: null, level: "project", sprint_id: x.sprint ? sprintId[x.sprint] : null,
    updated_at: x.upd !== undefined ? at(0, x.upd) : x.done ? at(x.done) : at(-(1 + (Number(id.slice(1)) % 6) * 3)), needs_human: !!x.human,
    completed_at: x.done ? at(x.done) : null, private: false, repeat: null, place: null, minutes: null, energy: null }));

  // The owner's own list. No private items here: the demo explains the feature instead of showing one.
  // [id, title, status, notes, due, priority, extras]
  const M = [
    ["m01", "Pay the water bill", "next", "Account number is on the paper statement.", -2, 3, { min: 10, place: "online" }],
    ["m02", "Renew library card", "next", "Bring photo ID.", 0, 2, { min: 15, place: "town" }],
    ["m03", "Water the office plants", "next", "Fern on the windowsill needs the most.", 0, 1, { repeat: "weekly", min: 5 }],
    ["m04", "Weekly review", "next", "Look at the dashboards, clear the inbox, pick three things for next week.", 3, 2, { repeat: "weekly", min: 30, energy: "high" }],
    ["m05", "Approve the choir poster layout", "next", "Pike's draft is ready to look at.", 1, 2, { human: true, project: P.choir, min: 5 }],
    ["m06", "Book the dentist", "inbox", "", null, 0, {}],
    ["m07", "Call the plumber about the kitchen tap", "waiting", "Left a message on Monday.", 2, 1, { place: "phone" }],
    ["m08", "Plan Sam's birthday dinner", "next", "Six people. Ask about the vegetarian option.", 9, 1, { min: 30 }],
    ["m09", "Compare car insurance quotes", "next", "Renewal letter arrives in two weeks.", 14, 1, { min: 45, energy: "medium" }],
    ["m10", "Try the new climbing gym", "someday", "", null, 0, {}],
    ["m11", "Order running shoes", "someday", "Check the old pair's mileage first.", null, 0, {}],
    ["m12", "Return the borrowed ladder", "done", "", -1, 1, { done: -1 }],
    ["m13", "Send the invoice to the print shop", "done", "", -2, 2, { done: -2 }],
    ["m14", "Change the smoke alarm batteries", "done", "", -4, 2, { done: -3 }],
  ];
  M.forEach(([id, title, status, details, due, priority, x]) => tasks.push({
    id, project_id: x.project ?? null, title, details, status, due: due === null ? null : dayStr(due), priority, claimed_by: null, claim_expires: null, owner: null,
    level: "personal", sprint_id: null, updated_at: at(x.done ?? -2), needs_human: !!x.human, completed_at: x.done ? at(x.done) : null, private: false,
    repeat: x.repeat ?? null, place: x.place ?? null, minutes: x.min ?? null, energy: x.energy ?? null }));

  const sprints = [
    { id: "s-bakery", project_id: P.bak, goal: "Finish the opening, closing and allergen sections.", ends_at: at(3), state: "active" },
    { id: "s-choir-1", project_id: P.choir, goal: "Book the hall and fix the rehearsal schedule.", ends_at: at(-8), state: "closed" },
  ];
  const sprint_reports = [
    { sprint_id: "s-bakery", bot: "Pike", done: ["t01", "t09"], not_done: "Allergen rules are half done; the seed loaf row needs the supplier sheet.", blocked: "Supplier sheet", learned: "Short checklists with one verb per line were easiest to follow.", proposed_next: "Finish allergens, then proofing times." },
    { sprint_id: "s-bakery", bot: "Marlow", done: ["t02"], not_done: "Label printer comparison needs an owner decision.", blocked: "", learned: "The closing checklist missed the fridge door seals.", proposed_next: "Review the allergen draft the day it lands." },
  ];

  const proposals = [
    ["pr1", "Marlow", "Buy a label printer for the bakery", "Two models compared. The cheaper one prints 62 mm labels, which fits the allergen stickers, and costs 189. The other costs 240 and adds a cutter we would not use. Recommend the 189 model.", "purchase", "pending", -0.4, null],
    ["pr2", "Pike", "Publish the choir ticket page", "The page is written and checked for dates and prices. Publishing needs the committee's ticket price, which is voted on Monday. Proposed to go live Tuesday.", "publish", "pending", -0.9, "https://example.com/preview/choir-tickets"],
    ["pr3", "Juniper", "Send quote reminders to the two flour mills", "Both mills have had the request for four days. Draft reminder is polite and short, and goes from your address. Nothing else is sent.", "send", "pending", -1.3, null],
    ["pr4", "Tern", "Start a one-week greenhouse sprint", "Goal: finish the sowing calendar and the watering schedule before the first sowing. Four tasks, one bot.", "sprint", "pending", -1.8, null],
    ["pr5", "Juniper", "Park the bike repair project until spring", "Nothing has moved in six weeks and the venue is closed over winter. Parking frees Wick's lane.", "scope", "approved", -9, null],
    ["pr6", "Pike", "Buy 60 poster prints", "Quote from the print shop, 41 for 60 A3 copies.", "purchase", "approved", -6, null],
    ["pr7", "Fenn", "Buy a paid shed-design app", "Subscription for a feature the free tool already has.", "purchase", "rejected", -5, null],
    ["pr8", "Juniper", "Publish the podcast season review", "Short write-up for the town history society's newsletter.", "publish", "approved", -23, null],
    ["pr9", "Marlow", "Release the bakery manual draft to the owner", "Opening and closing sections are checked and ready to read.", "release", "approved", -3, null],
  ].map(([id, bot, title, body, kind, status, d, preview_url]) => ({ id, bot, title, body, kind, status, preview_url,
    created_at: at(d), decided_at: status === "pending" ? null : at(d + 0.3) }));

  const entries = [
    ["e1", P.bak, "sop", "Opening checklist (final)", { steps: "Unlock, lights, ovens on, check fridge log, fill the display, float in the till, front door.", owner: "Shop lead" }, "approved", "Pike", -5],
    ["e2", P.bak, "decision", "Use two flour suppliers, not one", { why: "A single mill ran out twice in a quarter.", decided: "Keep the cheaper mill for bread, the stone mill for specials." }, "approved", "Juniper", -11],
    ["e3", P.bak, "lesson", "Closing checklists need the fridge seals", { what: "A first draft missed the seals and the drip tray.", next_time: "Walk the shop with the checklist before approving." }, "bot_checked", "Marlow", -1],
    ["e4", P.bak, "contact", "Stone mill, orders desk", { note: "Orders by Wednesday for Friday delivery. Phone only.", example_only: "Fictional supplier" }, "approved", "Pike", -14],
    ["e5", P.gh, "reference", "Last frost date for the town", { value: "Around the second week of April", source: "Allotment society notes" }, "approved", "Tern", -13],
    ["e6", P.gh, "lesson", "Cherry tomatoes germinate faster at 21 C", { what: "Trays by the heater sprouted three days earlier.", next_time: "Start every tray on the heater shelf." }, "unreviewed", "Tern", -0.3],
    ["e7", P.choir, "decision", "Dress rehearsal on the Thursday", { why: "The hall is free and the soloists are in town.", decided: "Thursday 7 to 9." }, "approved", "Juniper", -11],
    ["e8", P.choir, "sop", "Doors and stewards plan", { steps: "Two stewards per door, programmes at the left door, tickets scanned at the right.", owner: "Volunteer lead" }, "unreviewed", "Pike", -0.6],
    ["e9", P.pod, "lesson", "Record in the small room, not the hall", { what: "The hall echo made three interviews unusable.", next_time: "Book the small room for every recording." }, "approved", "Juniper", -26],
  ].map(([id, project_id, kind, title, data, trust, bot, d]) => ({ id, project_id, kind, title, data, trust, bot, created_at: at(d) }));

  const daily_briefs = [{ day: dayStr(0), bot: "Juniper", body:
    `Good morning. Three things need you: the label printer, the choir ticket page and the flour mill reminders.\n\n` +
    `Moving: the bakery sprint is on day four, with 3 of 8 tasks done. Pike is on the allergen rules and the poster print run.\n` +
    `Blocked: the oven log needs the oven model number, and the choir accompanist has not replied.\n` +
    `Late: the heater thermostat check in the greenhouse and the shed quotes are both past their date.\n\n` +
    `Nothing else is waiting.`, updated_at: at(0, -2) }];

  // Activity: a few real-looking recent events, then deterministic filler across the last two weeks.
  const events = [];
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const actors = ["Pike", "Marlow", "Tern", "Fenn", "Juniper", "Pike", "Marlow", "Tern"];
  const kinds = ["note", "claim", "status", "status", "note", "create_task", "entry", "claim"];
  for (let d = 14; d >= 0; d--) {
    const weekend = [0, 6].includes(new Date(Date.now() - d * DAY).getDay());
    const n = d === 0 ? 4 : Math.round((weekend ? 2 : 7) + rnd() * 4);
    for (let i = 0; i < n; i++) {
      const k = Math.floor(rnd() * kinds.length), t = tasks[Math.floor(rnd() * 35)];
      const hoursAgo = d * 24 + rnd() * (d === 0 ? 5 : 20);
      const done = kinds[k] === "status" && rnd() < 0.45;
      events.push({ at: at(0, -hoursAgo), actor: actors[k], kind: kinds[k], payload: { title: t.title, ...(kinds[k] === "status" ? { result: done ? "done" : "review" } : {}) } });
    }
  }
  events.push({ at: at(0, -0.3), actor: "Juniper", kind: "daily_brief", payload: { title: "Brief for today" } },
    { at: at(0, -0.4), actor: "Marlow", kind: "proposal", payload: { title: "Buy a label printer for the bakery" } },
    { at: at(0, -1.2), actor: "Pike", kind: "note", payload: { title: "Allergen labelling rules" } });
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
      it("limits", "claimed", "Long runs are capped per day. Sample figure only."), it("best", "claimed", "Planning, briefs, reviewing other bots' work."),
      it("handoff", "claimed", "Image generation goes to a different bot."), it("quorum", "proven", "All the chief of staff tools are visible."),
    ], { upgrade_options: { value: "A higher sample plan would raise the daily run cap. Not used for routing.", source: "https://example.com/plans" } }),
    sub("Pike (writer)", "ChatGPT", "Sample model B", "Sample Plus plan", 12, [
      it("mcp", "documented", "Custom connectors are available on this plan, read and write.", "https://example.com/docs/connectors"),
      it("away", "unsure", "Unsure whether it keeps working when the app is closed."), it("schedules", "claimed", "Daily and weekly tasks."),
      it("web", "claimed", "Search is on."), it("files", "claimed", "Reads documents and spreadsheets; creates documents and images."),
      it("best", "claimed", "Drafting, rewriting, posters and labels."), it("quorum", "proven", "Worker tools are visible."),
      ["privacy", { label: L.privacy, status: "disputed", value: "Says chat content is not used for training by default.", source: null, dispute: { by: "Marlow", note: "The sample policy page says the opposite for this plan; needs a person to check.", source: "https://example.com/policy" } }],
    ]),
    sub("Marlow (reviewer)", "Claude", "Sample model A", "Sample Pro plan", 3, [
      it("mcp", "proven", "Connected and tested with a real task."), it("code", "claimed", "Reads and reviews code and documents."),
      it("best", "claimed", "Careful review against a checklist."), it("memory", "claimed", "Project notes only."), it("quorum", "proven", "Reviewer tools are visible."),
    ], { changes: [{ item: "Schedules", was: "Not available", now: "Daily runs from the project" }] }),
    sub("Tern (planner)", "Gemini", "Sample model C", "Sample Advanced plan", 41, [
      it("mcp", "unsure", "Unsure. Connectors may be limited to a few vendors."), it("away", "claimed", "No; works only when open."),
      it("web", "documented", "Search is on.", "https://example.com/docs/search"), it("files", "claimed", "Long documents and spreadsheets."),
      it("best", "claimed", "Long planning documents and calendars."), it("quorum", "unsure", "Not sure the tools show up yet."),
    ]),
    sub("Fenn (scout)", "Grok", "Sample model D", "Sample Premium plan", 9, [
      it("mcp", "claimed", "Can add a server by URL."), it("web", "documented", "Live search, including recent posts.", "https://example.com/docs/live"),
      it("schedules", "claimed", "Recurring tasks."), it("webhook", "claimed", "Can be pinged, then reads the details itself."),
      it("best", "claimed", "Fast research and short alerts."), it("quorum", "proven", "Scout tools are visible."),
    ]),
  ];
  return { prompt: "CAPABILITY REPORT\n(Sample prompt. The real app shows the full questionnaire to paste into any chat.)", status: [
    { subject: "Juniper (chief of staff)", due: false }, { subject: "Pike (writer)", due: false }, { subject: "Marlow (reviewer)", due: false },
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
