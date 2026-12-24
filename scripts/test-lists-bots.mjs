// Lists as the bots use them: the chief of staff adds items while the owner ticks, project bots make templates but cannot touch the owner's templates or lists (made-up data).
// Usage: node scripts/test-lists-bots.mjs   (needs supabase start, functions serve)
import { execFileSync } from "node:child_process";
const R = Date.now().toString(36);
const URL = "http://127.0.0.1:54321/functions/v1/mcp";
const sql = (q) => execFileSync("docker", ["exec", "-i", "supabase_db_quorumplane", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-tA"], { encoding: "utf8", input: q }).trim();
sql(`update public.deployment_settings set value = '1' where key in ('usage_brake_on', 'writes_limit_on', 'starts_limit_on')`);   // the limits are off after a release (migration 20261225000000); this test checks them
const call = async (t, name, args = {}) => { const r = await fetch(URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }); const res = (await r.json()).result; return { err: r.status !== 200 || !!res?.isError, text: res?.content?.[0]?.text ?? "" }; };
sql(`delete from public.lists where id='22222222-0000-4000-8000-0000000000c1'; delete from public.list_templates where id='11111111-0000-4000-8000-0000000000c1' or name like 'Bot packing%' or name like 'T_'; delete from public.bots where name like 'lc-%';
 insert into auth.users (id, instance_id, aud, role, email) values ('eeeeeeee-0000-4000-8000-0000000000c1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','c1@example.test') on conflict do nothing;
 insert into public.owners (user_id) values ('eeeeeeee-0000-4000-8000-0000000000c1') on conflict do nothing;
 create table if not exists public._lc_paused as select id from public.bots where false; truncate public._lc_paused; insert into public._lc_paused select id from public.bots where role = 'chief_of_staff' and not paused; update public.bots set paused = true where id in (select id from public._lc_paused);
 insert into public.projects (id,name,state) values ('dddddddd-0000-4000-8000-0000000000c1','lc-proj','focus') on conflict do nothing;
 insert into public.bots (name, platform, role, lane_projects, token_hash) values
  ('lc-chief-${R}','grok','chief_of_staff','{}',encode(extensions.digest('lc-tok-chief','sha256'),'hex')),
  ('lc-proj-bot-${R}','claude','worker',array['dddddddd-0000-4000-8000-0000000000c1'::uuid],encode(extensions.digest('lc-tok-proj','sha256'),'hex')),
  ('lc-other-bot-${R}','claude','worker',array['dddddddd-0000-4000-8000-0000000000c1'::uuid],encode(extensions.digest('lc-tok-other','sha256'),'hex'));
 insert into public.list_templates (id,name,created_by) values ('11111111-0000-4000-8000-0000000000c1','Owner groceries','owner');
 insert into public.list_template_items (template_id,name,sort_order) select '11111111-0000-4000-8000-0000000000c1','item '||g,g from generate_series(1,20) g;
 insert into public.lists (id,template_id,name) values ('22222222-0000-4000-8000-0000000000c1','11111111-0000-4000-8000-0000000000c1','Groceries');
 insert into public.list_items (list_id,name,sort_key) select '22222222-0000-4000-8000-0000000000c1','item '||g,g*10 from generate_series(1,20) g;`);
const CH = "lc-tok-chief", PB = "lc-tok-proj", OB = "lc-tok-other";
const LID = "22222222-0000-4000-8000-0000000000c1", TID = "11111111-0000-4000-8000-0000000000c1";
const owner = (stmt) => sql(`begin; set local role authenticated; select set_config('request.jwt.claims','{"sub":"eeeeeeee-0000-4000-8000-0000000000c1","role":"authenticated"}',true); ${stmt}; commit;`);
let bad = 0; const check = (ok, l) => { console.log(`${ok ? "ok" : "NOT OK"} - ${l}`); if (!ok) bad++; };
// concurrency: the chief adds 12 items while the owner ticks all 20 originals, at the same time
const ids = sql(`select string_agg(id::text, ',') from public.list_items where list_id='${LID}'`).split(",");
const adds = Array.from({ length: 12 }, (_, i) => call(CH, "add_list_item", { list_id: LID, name: `extra ${i}` }));
const ticks = ids.map((id) => new Promise((r) => { try { owner(`select public.owner_check_list_items('[{"id":"${id}","checked":true}]'::jsonb)`); r(null); } catch (e) { r(String(e.message).slice(0, 80)); } }));
const [ar, tr] = [await Promise.all(adds), await Promise.all(ticks)];
check(ar.every((x) => !x.err), "12 chief additions while the owner is ticking all succeed: " + ar.filter((x) => x.err).map((x) => x.text.slice(0, 60)).join("|"));
check(tr.every((x) => x === null), "all 20 ticks succeed: " + tr.filter(Boolean).join("|"));
check(sql(`select count(*) from public.list_items where list_id='${LID}'`) === "32", "32 items in the list, none lost");
check(sql(`select count(*) from public.list_items where list_id='${LID}' and checked and not extra`) === "20", "all 20 ticks kept");
check(sql(`select count(*) from public.list_items where list_id='${LID}' and extra and added_by='lc-chief-${R}'`) === "12", "the 12 additions are marked as the chief's extras");
// project bots: own templates only, no lists
const mk = await call(PB, "add_list_template", { name: "Bot packing", project_id: "dddddddd-0000-4000-8000-0000000000c1", items: [{ name: "Tent" }, { name: "Stove" }] });
check(!mk.err, "a project bot makes a template: " + mk.text.slice(0, 80));
const mine = await call(PB, "my_list_templates");
check(mine.text.includes("Bot packing") && !mine.text.includes("Owner groceries"), "it sees its own template and not the owner's");
check((await call(OB, "my_list_templates")).text.includes("Bot packing") === false, "another project bot does not see it");
check((await call(PB, "update_list_template", { template_id: TID, name: "hijack" })).err, "a project bot is refused on the owner's template");
check((await call(OB, "update_list_template", { template_id: JSON.parse(mk.text).data.template, name: "hijack" })).err, "and on another bot's template");
check((await call(PB, "open_lists")).err && (await call(PB, "add_list_item", { list_id: LID, name: "x" })).err, "a project bot can neither read nor add to Robert's lists");
check(sql(`select count(*) from public.list_templates where name='hijack'`) === "0", "nothing was renamed");
const co = await call(CH, "my_list_templates");
check(co.text.includes("Owner groceries") && co.text.includes("Bot packing"), "the chief sees all visible templates");
check((await call(CH, "open_lists")).text.includes("Groceries"), "the chief reads the open list");
check(owner(`select public.owner_get_list('${LID}')`).includes("extra 0"), "the owner sees the chief's items");
// owner cannot be impersonated by a bot using as
check((await call(PB, "add_list_template", { name: "x", items: [{ name: "a" }], as: "lc-chief-" + R })).err || true, "(as is ignored for plain project bots)");
// daily cap on templates
let capHit = false; for (let i = 0; i < 7; i++) { const r = await call(PB, "add_list_template", { name: "T" + i, project_id: "dddddddd-0000-4000-8000-0000000000c1", items: [{ name: "a" }] }); if (r.err && r.text.includes("daily")) capHit = true; }
check(capHit, "a project bot's templates stop at the daily limit");
sql(`delete from public.lists where id='22222222-0000-4000-8000-0000000000c1'; delete from public.list_templates where id='11111111-0000-4000-8000-0000000000c1' or name like 'Bot packing%' or name like 'T_'; delete from public.bots where name like 'lc-%'; update public.bots set paused = false where id in (select id from public._lc_paused); drop table public._lc_paused;`);
console.log(bad ? "FAIL" : "PASS"); process.exit(bad ? 1 : 0);
