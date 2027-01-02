// Roles of the owner's own: made on the Settings page, given to a bot on its own page. A role only takes actions away:
// a bot with roles may use what any of them allows, and never more than its kind could. A database from before roles
// answers with an error and nothing is drawn.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ALWAYS = new Set(["my_brief", "get_rules", "heartbeat", "request_to_join", "collect_project_key"]);
const GROUPS = [
  ["Read", "Tasks, projects and knowledge", ["list_tasks", "get_task", "list_projects", "search_knowledge", "read_entry", "list_entries", "read_memory", "list_memory", "rule_history", "my_list_templates"]],
  ["Work on tasks", "Take, add, move and note tasks", ["claim_task", "release_task", "create_task", "set_status", "set_plan", "add_note", "reopen_task"]],
  ["Ask you", "Questions, replies and access requests", ["ask_owner", "flag_needs_human", "reply_comment", "hand_off_comment", "request_project_access"]],
  ["Add knowledge", "Notes, records and list templates", ["write_memory", "log_entry", "check_entry", "file_capability_report", "get_capability_prompt", "add_list_template", "update_list_template"]],
  ["Propose changes", "Rules, notes and reports for approval", ["propose_rule", "propose_system_memory", "submit_proposal", "propose_picture", "submit_sprint_report"]],
];
const WHY = { role_exists: "A role with that name already exists.", role_in_use: "A bot still has this role. Take it off the bot first.", title_size: "The name must be 1 to 60 characters.", too_many_roles: "That is the most roles there can be." };
const words = (p) => { const w = p.replace(/_/g, " "); return w[0].toUpperCase() + w.slice(1); };

async function load(sb) { const r = await sb.rpc("owner_roles"); return r.error ? null : r.data.roles; }

export async function drawRoleSettings(main, sb) {
  if (!(await load(sb))) return;
  let box = main.querySelector("#rolesbox");
  if (!box) { main.insertAdjacentHTML("beforeend", '<section id="rolesbox"></section>'); box = main.querySelector("#rolesbox"); }
  const list = async () => {
    const roles = await load(sb); if (!roles) return;
    const worker = new Set(roles.find((r) => r.name === "worker")?.permissions ?? []);
    const grouped = new Set(GROUPS.flatMap((g) => g[2]));
    const other = [...worker].filter((p) => !grouped.has(p) && !ALWAYS.has(p));
    const groups = [...GROUPS.map(([n, d, ps]) => [n, d, ps.filter((p) => worker.has(p))]), ...(other.length ? [["Other", "Everything else a worker does", other]] : [])];
    const own = roles.filter((r) => !r.builtin);
    box.innerHTML = `<h2>Roles</h2><p class="mut">A role limits what a bot may do. Make one here, then give it to a bot on that bot's Settings tab. A bot with no role of yours does what its kind does.</p>
      ${own.map((r) => `<button class="rowb" data-role-edit="${esc(r.name)}"><b>${esc(r.label)}</b><span class="s">${r.bots.length === 1 ? "1 bot" : r.bots.length + " bots"}</span></button>`).join("")}
      <p><button data-role-new="full">New role</button> <button data-role-new="read">New read-only role</button></p><div id="roleform"></div>`;
    const form = (role, preset) => {
      const on = new Set(role ? role.permissions : preset === "read" ? groups[0][2] : groups.flatMap((g) => g[2]));
      const f = box.querySelector("#roleform");
      f.innerHTML = `<div class="t"><label class="fld">Role name <input id="rolename" maxlength="60" value="${esc(role?.label ?? "")}" placeholder="For example Reader"></label>
        ${groups.map(([n, d, ps], i) => `<label class="chk"><input type="checkbox" data-group="${i}"> <b>${n}</b> <span class="mut">${d}</span></label>
          <details><summary class="mut">Choose one by one</summary>${ps.map((p) => `<label class="chk"><input type="checkbox" data-perm="${esc(p)}" data-in="${i}" ${on.has(p) ? "checked" : ""}> ${esc(words(p))}</label>`).join("")}</details>`).join("")}
        <p class="mut">Every role can always read the rules and its own brief.</p><p class="mut" id="rolemsg" role="status"></p>
        <div class="acts">${role ? '<button data-role-del>Delete</button>' : ""}<button data-role-cancel>Cancel</button><button class="yes" data-role-save>Save</button></div></div>`;
      const sync = () => groups.forEach((_, i) => { const all = [...f.querySelectorAll(`[data-in="${i}"]`)], n = all.filter((c) => c.checked).length, g = f.querySelector(`[data-group="${i}"]`); g.checked = n === all.length; g.indeterminate = n > 0 && n < all.length; });
      sync();
      f.onchange = (e) => { const g = e.target.dataset.group; if (g !== undefined) f.querySelectorAll(`[data-in="${g}"]`).forEach((c) => { c.checked = e.target.checked; }); sync(); };
      f.onclick = async (e) => {
        const say = (m) => { f.querySelector("#rolemsg").textContent = WHY[m] ?? m; };
        if (e.target.closest("[data-role-cancel]")) { f.innerHTML = ""; return; }
        if (e.target.closest("[data-role-del]")) { const x = await sb.rpc("owner_delete_role", { p_name: role.name }); return x.error ? say(x.error.message) : void list(); }
        if (e.target.closest("[data-role-save]")) {
          const perms = [...f.querySelectorAll("[data-perm]:checked")].map((c) => c.dataset.perm);
          const x = await sb.rpc("owner_save_role", { p_label: f.querySelector("#rolename").value, p_permissions: perms, p_name: role?.name ?? null });
          return x.error ? say(x.error.message) : void list();
        }
      };
      f.scrollIntoView({ block: "nearest" });
    };
    box.onclick = (e) => {
      const n = e.target.closest("[data-role-new]"), ed = e.target.closest("[data-role-edit]");
      if (n) form(null, n.dataset.roleNew); else if (ed) form(own.find((r) => r.name === ed.dataset.roleEdit));
    };
  };
  await list();
}

export async function drawBotRoles(x, sb, botId) {
  const roles = await load(sb); if (!roles) return;
  const own = roles.filter((r) => !r.builtin);
  x.insertAdjacentHTML("beforeend", `<div id="botroles"><h2>Your roles</h2>${own.length ? own.map((r) => `<label class="chk"><input type="checkbox" data-botrole value="${esc(r.name)}" ${r.bots.includes(botId) ? "checked" : ""}> ${esc(r.label)}</label>`).join("") +
    '<p class="mut">With one or more ticked, this bot may only do what they allow. With none, it does what its kind does.</p>' : '<p class="mut">None yet. Make one on the Settings page, under Roles.</p>'}<p class="mut" id="botrolemsg" role="status"></p></div>`);
  const box = x.querySelector("#botroles");
  box.onchange = async () => {
    const r = await sb.rpc("owner_set_bot_roles", { p_bot: botId, p_roles: [...box.querySelectorAll("[data-botrole]:checked")].map((c) => c.value) });
    box.querySelector("#botrolemsg").textContent = r.error ? r.error.message : "Saved.";
  };
}
