// The Activity feed's "what does this post stand for": real-shaped events (including old ones with no item) against item rows.
// "Needs you" only while the item is open and the owner is the one to act; otherwise its outcome; never a raw event name.
import { makeViews, order, rank } from "../web/app/feed.js";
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
];
const L = { chief: "chief", projects: { pr1: "Social" },
  tasks: { "t-open-chief": { id: "t-open-chief", title: "Needs you: Pick a time", status: "next", owner_only: false, chief_state: null },
           "t-open-owner": { id: "t-open-owner", title: "Needs you: Spend $5?", status: "next", owner_only: true, chief_state: null },
           "t-done": { id: "t-done", title: "Needs you: Which image", status: "done", owner_only: true, chief_state: null, completed_at: at(1) } },
  props: [{ id: "p-pending", bot: "bot-a", title: "Send it", body: "b", kind: "send", status: "pending", created_at: at(13) }, { id: "p-done", bot: "bot-a", title: "System note: rules", body: "b", kind: "memory", status: "approved", created_at: at(14), decided_at: at(2) }],
  rules: [{ id: "r1", key: "general", reason: "why", status: "rejected", created_at: at(20), decided_at: at(3) }],
  joins: [{ id: "j1", project_name: "Websites", purpose: "x", status: "pending", created_at: at(18) }] };
makeViews(ev, L, h);
const by = (id) => ev.find((e) => e.id === id)._v;
check(rank(ev[0]) === 4 && /With chief/.test(by(1).line), "a question the chief can answer is not a Needs you; it says who has it");
check(rank(ev[1]) === 1 && /Spend/.test(by(2).sentence) && !/Needs you:/.test(by(2).sentence), "an open owner-only question is Needs you, shown with its title");
check(rank(ev[2]) === 4 && /^Answered/.test(by(3).line), "an answered question shows the outcome");
check(rank(ev[3]) === 1 && /Send it/.test(by(4).sentence), "a pending proposal is Needs you, with its title");
check(rank(ev[4]) === 4 && /Approved by you/.test(by(5).line) && /system note/.test(by(5).sentence), "an approved system note shows Approved and plain words");
check(by(6).sentence === null && rank(ev[5]) === 4, "a proposal whose item is gone is an ordinary post");
check(rank(ev[6]) === 4 && /Waiting for chief/.test(by(7).line), "a project note waits for the chief, never Needs you");
check(/Accepted by chief/.test(by(8).line), "a project note later accepted shows who accepted it");
check(rank(ev[9]) === 1 && /Websites/.test(by(10).sentence), "a pending join request is Needs you");
check(rank(ev[10]) === 4 && /Rejected by you/.test(by(11).line), "a decided rule change shows its outcome");
check(by(12).sentence === null, "an old proposal event with no item and no title stays an ordinary post");
check(ev.every((e) => !e._v?.sentence || !/[a-z]+_[a-z]+/.test(e._v.sentence.replace(/<[^>]+>/g, ""))), "no raw event names in any sentence");
const top = order(ev, "important", now).slice(0, 3).map((e) => e.id).sort((a, b) => a - b);
check(top.join() === "2,4,10", "Most important first lists the open items for the owner first, finished ones fall out of the top group (" + top + ")");
console.log(bad ? `FAIL (${bad} of ${n})` : `ok: ${n} feed view checks`); process.exit(bad ? 1 : 0);
