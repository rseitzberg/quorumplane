// The Activity feed's "what does this post stand for": real-shaped events (including old ones with no item) against item rows.
// "Needs you" only while the item is open and the owner is the one to act; otherwise its outcome; never a raw event name.
import { makeViews, order, rank, waitsForOwner } from "../web/app/feed.js";
let n = 0, bad = 0;
const check = (ok, label) => { n++; if (!ok) bad++; console.log(`${ok ? "ok" : "NOT OK"} ${n} - ${label}`); };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const now = Date.now(), at = (m) => new Date(now - m * 60000).toISOString();
const h = { esc, ago: (t) => "ago", dn: (n) => esc(n), nice: (k) => k };
const ev = [
  { id: 1, at: at(10), actor: "chief", kind: "needs_human", payload: { new_task: "t-open-chief" } },
  { id: 2, at: at(11), actor: "chief", kind: "needs_human", payload: { new_task: "t-open-owner" } },
  { id: 3, at: at(12), actor: "chief", kind: "needs_human", payload: { new_task: "t-done" } },
  { id: 4, at: at(13), actor: "bot-a", kind: "proposal", payload: { proposal: "p-pending", kind: "other" } },
  { id: 5, at: at(14), actor: "bot-a", kind: "proposal", payload: { proposal: "p-done" } },
  { id: 6, at: at(15), actor: "bot-a", kind: "proposal", payload: { proposal: "p-missing" } },
  { id: 7, at: at(16), actor: "bot-b", kind: "memory_proposed", payload: { key: "plan", project: "pr1" } },
  { id: 8, at: at(17), actor: "bot-b", kind: "memory_proposed", payload: { key: "old", project: "pr1" } },
  { id: 9, at: at(5), actor: "chief", kind: "memory_accepted", payload: { key: "old", project: "pr1", by: "bot-b" } },
  { id: 10, at: at(18), actor: "bot-c", kind: "join_requested", payload: { request: "j1" } },
  { id: 11, at: at(19), actor: "bot-a", kind: "rule_proposed", payload: { proposal: "r1", key: "general" } },
  { id: 12, at: at(20), actor: "bot-a", kind: "proposal", payload: {} },
  { id: 13, at: at(21), actor: "bot-a", kind: "needs_human", payload: { new_task: "t-snoozed" } },
  { id: 14, at: at(22), actor: "bot-a", kind: "needs_human", payload: { new_task: "t-gone" } },
];
const L = { chief: "chief", projects: { pr1: "Social" },
  tasks: { "t-open-chief": { id: "t-open-chief", title: "Needs you: Pick a time", status: "next", level: "personal", needs_human: true, chief_state: null },
           "t-open-owner": { id: "t-open-owner", title: "Needs you: Spend $5?", status: "next", level: "personal", needs_human: true, chief_state: "passed" },
           "t-done": { id: "t-done", title: "Needs you: Which image", status: "done", level: "personal", needs_human: true, chief_state: "answered", completed_at: at(1) },
           "t-snoozed": { id: "t-snoozed", title: "Needs you: Later", status: "next", level: "personal", needs_human: true, snoozed: true } },
  props: [{ id: "p-pending", bot: "bot-a", title: "Send it", body: "b", kind: "send", status: "pending", created_at: at(13) }, { id: "p-done", bot: "bot-a", title: "System note: rules", body: "b", kind: "memory", status: "approved", created_at: at(14), decided_at: at(2) }],
  rules: [{ id: "r1", key: "general", reason: "why", status: "rejected", created_at: at(20), decided_at: at(3) }],
  joins: [{ id: "j1", project_name: "Websites", purpose: "x", status: "pending", created_at: at(18) }] };
const st = [{ id: 90, at: at(1), actor: "bot-a", kind: "status", task_id: "t-open", payload: { from: "review", requested: "next", result: "blocked" } }, { id: 91, at: at(1), actor: "bot-a", kind: "status", task_id: "nope", payload: { result: "done" } }];
makeViews(st, { tasks: { "t-open": { id: "t-open", title: "Import contacts" } } }, h);
check(/Import contacts/.test(st[0]._v.sentence) && rank(st[0]) === 2 && st[0]._v.sheet, "a task a reviewer sent back too many times names the task, is a Problem and can be opened");
const own = [{ id: 92, at: at(1), actor: "bot-a", kind: "status", task_id: "t-open", payload: { from: "doing", requested: "blocked", result: "blocked" } }];
makeViews(own, { tasks: { "t-open": { id: "t-open", title: "Import contacts" } } }, h);
check(rank(own[0]) === 4 && !/too many/.test(own[0]._v.sentence) && /blocked/.test(own[0]._v.sentence), "a bot marking its own task blocked is an ordinary post, not a Problem, and never says it was sent back");
check(/a task/.test(st[1]._v.sentence) && rank(st[1]) === 3, "a status change with no task found still reads as a full sentence");
makeViews(ev, L, h);
const by = (id) => ev.find((e) => e.id === id)._v;
check(rank(ev[0]) === 1 && by(1).sentence.includes("Pick a time"), "a question asked by the chief of staff, still open, is Needs you (it is on Today, so it is here)");
check(rank(ev[1]) === 1 && /Spend/.test(by(2).sentence) && !/Needs you:/.test(by(2).sentence), "a question the chief passed on is Needs you, shown with its title");
check(rank(ev[2]) === 4 && /^Answered by chief/.test(by(3).line), "an answered question shows the outcome, and who answered it");
check(rank(ev[12]) === 4 && by(13).line === "Snoozed", "a snoozed question waits quietly and says so");
check(by(14).sentence === null, "a question whose task is gone is an ordinary post");
check(waitsForOwner({ level: "personal", needs_human: true, status: "next" }) && !waitsForOwner({ level: "personal", needs_human: true, status: "done" }) && !waitsForOwner({ level: "project", needs_human: false, status: "next" }), "the shared rule: open, on the owner's list, asked by a bot");
check(rank(ev[3]) === 1 && /Send it/.test(by(4).sentence), "a pending proposal is Needs you, with its title");
check(rank(ev[4]) === 4 && /Approved by you/.test(by(5).line) && /system note/.test(by(5).sentence), "an approved system note shows Approved and plain words");
check(by(6).sentence === null && rank(ev[5]) === 4, "a proposal whose item is gone is an ordinary post");
check(rank(ev[6]) === 4 && /Waiting for chief/.test(by(7).line), "a project note waits for the chief, never Needs you");
check(/Accepted by chief/.test(by(8).line), "a project note later accepted shows who accepted it");
check(rank(ev[9]) === 1 && /Websites/.test(by(10).sentence), "a pending join request is Needs you");
check(rank(ev[10]) === 4 && /Rejected by you/.test(by(11).line), "a decided rule change shows its outcome");
check(by(12).sentence === null, "an old proposal event with no item and no title stays an ordinary post");
check(ev.every((e) => !e._v?.sentence || !/[a-z]+_[a-z]+/.test(e._v.sentence)), "no raw event names in any sentence");
const top = order(ev, "important", now).slice(0, 4).map((e) => e.id).sort((a, b) => a - b);
check(top.join() === "1,2,4,10", "Most important first lists the open items for the owner first (the four of them), finished ones fall out of the top group (" + top + ")");
const { autoMap, AVATARS } = await import("../web/app/avatars.js");
const nm = ["grok-chief", "system-bot-coordination", "personal-websites", "personal-crm", "hvac-notebook", "personal-social-media-strategy", "personal-home", "personal-security", "personal-filing", "personal-language-learning", "personal-finance", "personal-hvac-business-plan", "charlesv-websites"];
const am = autoMap(nm), am2 = autoMap([...nm, "a-new-bot"]);
check(new Set(Object.values(am)).size === nm.length && AVATARS.length >= 20, "no two of today's bots share an automatic picture");
check(nm.every((n) => am2[n] === am[n]) && am.charlesv_x === undefined, "a bot that joins later never changes an earlier bot's picture");
check(am["personal-crm"] === "person" && am["personal-home"] === "house" && am["personal-security"] === "shield", "a fitting shape is used when the name makes it obvious");
// a project's automatic colour and icon follow its join order and id, never its name
const { projectColors, projectIcons, PROJECT_COLORS } = await import("../web/app/avatars.js");
const pids = ["11111111-aaaa", "22222222-bbbb", "33333333-cccc", "44444444-dddd", "55555555-eeee", "66666666-ffff", "77777777-0000", "88888888-1111"];
const pc1 = projectColors(pids), pc2 = projectColors([...pids, "99999999-2222"]), pi1 = projectIcons(pids), pi2 = projectIcons([...pids, "99999999-2222"]);
check(new Set(Object.values(pc1)).size === 8 && pids.every((i) => pc1[i] === pc2[i] && pi1[i] === pi2[i]) && PROJECT_COLORS.length === 8, "the first eight projects get eight different colours; a later project never changes an earlier one's colour or icon");
check(JSON.stringify(projectColors(pids)) === JSON.stringify(pc1) && Object.keys(pi1).every((k) => pids.includes(k)), "they depend only on the id and the order, so a rename cannot change them");
// bot characters, moods, festive extras and scenes (web/app/characters.js, scenes.js)
const CH = await import("../web/app/characters.js"), { sceneHtml, SCENES } = await import("../web/app/scenes.js");
const ca = CH.autoCharacters(nm), ca2 = CH.autoCharacters([...nm, "a-new-bot"]);
check(CH.KEYS.length >= 24 && new Set(Object.values(ca)).size === nm.length && nm.every((n) => ca2[n] === ca[n]), "at least 24 characters; today's bots get different ones; a later bot never changes an earlier one");
check(CH.KEYS.every((k) => /^[a-z][a-z_]{1,23}$/.test(k)) && CH.KEYS.every((k) => CH.CHARACTERS[k].parts.every((q) => /^[MmLlHhVvCcSsQqTtAaZz0-9 .,\-]+$/.test(q.d) && q.d.length < 700)), "every character key fits the database check and every path uses only drawing commands");
const svgs = CH.KEYS.flatMap((k) => CH.MOODS.map((m) => CH.characterSvg(k, { mood: m })));
check(svgs.every((x) => !/<script|on\w+=|href|<image|<foreignObject/i.test(x)) && CH.MOODS.length === 4, "characters draw with fixed tags only (no script, link, image or event attribute) in four moods");
const D = (y, m, d) => new Date(y, m - 1, d);
check(CH.festiveFor(D(2027, 1, 1)) === "newyear" && CH.festiveFor(D(2026, 12, 20)) === "winter" && CH.festiveFor(D(2026, 10, 31)) === "halloween" && CH.festiveFor(D(2027, 2, 14)) === "valentine" && CH.festiveFor(D(2027, 5, 5)) === null, "festive extras follow the date, and none on an ordinary day");
check(CH.festiveFor(D(2027, 2, 12), D(2026, 2, 12)) === "birthday" && CH.festiveFor(D(2026, 2, 12), D(2026, 2, 12)) !== "birthday", "a bot's join anniversary counts from the next year");
check(CH.festiveFor(D(2026, 12, 20), null, new Set(["winter"])) === null && CH.festiveFor(D(2026, 12, 20), null, "all") === null, "each festive extra, and all of them, can be switched off");
check(SCENES.length === 5 && SCENES.every((k) => /^<div class="scene"/.test(sceneHtml(k, "#0f766e", "leaf")) && !/<script|on\w+=|href/i.test(sceneHtml(k, "#0f766e", "leaf"))) && sceneHtml("nonsense", "#0f766e", "leaf") === "", "a scene for each big moment, fixed tags only; an unknown kind draws nothing");
check(CH.chooseMood(2, false, "happy") === "worried" && CH.chooseMood(2, true, "happy") === "frustrated" && CH.chooseMood(1, false, "happy") === "neutral" && CH.chooseMood(1, false, "worried") === "worried", "a cheerful mood never hides a Problem or a Needs you post");
check(CH.chooseMood(3, false, undefined) === "happy" && CH.chooseMood(3, false, "worried") === "worried" && CH.chooseMood(4, false, undefined) === "neutral" && CH.chooseMood(4, false, "ecstatic") === "neutral", "with no mood the app picks as before; the bot's word is used otherwise; an unknown value is ignored");
console.log(bad ? `FAIL (${bad} of ${n})` : `ok: ${n} feed view checks`); process.exit(bad ? 1 : 0);
