-- List templates: owner makes a template and a list, bots add and edit their own templates, the chief adds items (made-up data).
begin;
select plan(27);
insert into public.owners (user_id) values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.projects (id, name) values ('dddddddd-0000-4000-8000-0000000000e1', 'lt-proj'), ('dddddddd-0000-4000-8000-0000000000e2', 'lt-other');
insert into public.bots (id, name, platform, role, lane_projects) values
  ('cccccccc-0000-4000-8000-0000000000e1', 'lt-worker', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000e1'::uuid]),
  ('cccccccc-0000-4000-8000-0000000000e2', 'lt-other', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000e2'::uuid]),
  ('cccccccc-0000-4000-8000-0000000000e3', 'lt-chief', 'test', 'chief_of_staff', '{}');

-- bots
select lives_ok($$select public.add_list_template('cccccccc-0000-4000-8000-0000000000e1', 'dddddddd-0000-4000-8000-0000000000e1', 'Move-out cleaning', false, false,
  '[{"name":"Wipe shelves"},{"name":"Vacuum"}]')$$, 'a project bot adds a template');
select throws_ok($$select public.add_list_template('cccccccc-0000-4000-8000-0000000000e1', 'dddddddd-0000-4000-8000-0000000000e2', 'x', false, false, '[{"name":"a"}]')$$, 'P0001', 'out_of_lane', 'not for a project outside its lane');
select throws_ok($$select public.add_list_template('cccccccc-0000-4000-8000-0000000000e1', null, 'x', false, false, '[{"name":"a"}]')$$, 'P0001', 'out_of_lane', 'a bot with a lane must name its project');
select throws_ok($$select public.add_list_template('cccccccc-0000-4000-8000-0000000000e1', 'dddddddd-0000-4000-8000-0000000000e1', 'x', false, false, '[{"name":""}]')$$, 'P0001', 'items_invalid', 'an empty item name is refused');
select is((select jsonb_array_length(public.my_list_templates('cccccccc-0000-4000-8000-0000000000e1'))), 1, 'a bot sees its own template');
select is((select jsonb_array_length(public.my_list_templates('cccccccc-0000-4000-8000-0000000000e2'))), 0, 'another project bot sees none of it');
select throws_ok($$select public.update_list_template('cccccccc-0000-4000-8000-0000000000e2', (select id from public.list_templates where name = 'Move-out cleaning'), 'hijack', null)$$, 'P0001', 'template_not_yours', 'a bot cannot edit another bot''s template');
select lives_ok($$select public.update_list_template('cccccccc-0000-4000-8000-0000000000e1', (select id from public.list_templates where name = 'Move-out cleaning'), null, '[{"name":"Wipe shelves"},{"name":"Vacuum"},{"name":"Take out trash"}]')$$, 'a bot edits its own template');
select is((select count(*)::int from public.list_template_items), 3, 'items were replaced');
select is((select created_by from public.list_templates where name = 'Move-out cleaning'), 'lt-worker', 'the template carries the bot''s name');
do $$ begin for i in 1..4 loop perform public.add_list_template('cccccccc-0000-4000-8000-0000000000e1', 'dddddddd-0000-4000-8000-0000000000e1', 'filler ' || i, false, false, '[{"name":"a"}]'); end loop; end $$;
select throws_ok($$select public.add_list_template('cccccccc-0000-4000-8000-0000000000e1', 'dddddddd-0000-4000-8000-0000000000e1', 'one too many', false, false, '[{"name":"a"}]')$$, 'P0001', 'daily_cap_reached', 'the daily limit stops a flood');

-- a bot named like the owner cannot add or edit
insert into public.bots (id, name, platform, role, lane_projects) values ('cccccccc-0000-4000-8000-0000000000e4', 'owner', 'test', 'worker', array['dddddddd-0000-4000-8000-0000000000e1'::uuid]);
select throws_ok($$select public.add_list_template('cccccccc-0000-4000-8000-0000000000e4', 'dddddddd-0000-4000-8000-0000000000e1', 'x', false, false, '[{"name":"a"}]')$$, 'P0001', 'role_not_allowed', 'a bot named owner cannot add templates');
insert into public.list_templates (name, created_by) values ('Owner made', 'owner');
select throws_ok($$select public.update_list_template('cccccccc-0000-4000-8000-0000000000e4', (select id from public.list_templates where name = 'Owner made'), 'hijack', null)$$, 'P0001', 'template_not_yours', 'a bot named owner cannot edit the owner''s templates');

-- the owner
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.owner_save_template(null, 'H-E-B', true, true, '[
  {"name":"Bananas","section":"Produce","qty":1},{"name":"Spinach","section":"Produce","qty":2},{"name":"Sourdough","section":"Bakery","qty":1},{"name":"Milk","section":"Dairy","qty":1}]')$$, 'the owner makes a template');
select is((select jsonb_array_length(public._template_json((select id from public.list_templates where name = 'H-E-B'))->'items')), 4, 'four items saved in order');
select lives_ok($$select public.owner_create_list((select id from public.list_templates where name = 'H-E-B'), null, jsonb_build_array(
  jsonb_build_object('from_item', (select id from public.list_template_items where name = 'Milk'), 'name', 'Milk', 'qty', 2),
  jsonb_build_object('name', 'Birthday candles', 'qty', 1),
  jsonb_build_object('from_item', (select id from public.list_template_items where name = 'Bananas'), 'name', 'Bananas', 'qty', 3)))$$, 'the owner creates a list');
select is((select string_agg(name, ',' order by sort_key) from public.list_items), 'Bananas,Milk,Birthday candles', 'items follow the template order, extras last');
select is((select qty from public.list_items where name = 'Milk'), 2, 'the chosen quantity is kept');
select lives_ok($$select public.owner_save_template((select id from public.list_templates where name = 'H-E-B'), 'H-E-B', true, true, '[{"name":"Milk","section":"Dairy","qty":1}]')$$, 'editing the template');
select is((select count(*)::int from public.list_items), 3, 'a template edit leaves the list alone');
select is((select (public.owner_check_list_items(jsonb_build_array(jsonb_build_object('id', (select id from public.list_items where name = 'Milk'), 'checked', true))))->>'changed'), '1', 'ticking changes one item');
select is((select (public.owner_check_list_items(jsonb_build_array(jsonb_build_object('id', (select id from public.list_items where name = 'Milk'), 'checked', true))))->>'changed'), '0', 'ticking again changes nothing');
select lives_ok($$select public.owner_delete_template((select id from public.list_templates where name = 'H-E-B'))$$, 'the owner deletes a template');
select is((select count(*)::int from public.list_items), 3, 'the list stays after its template is deleted');

-- chief
select throws_ok($$select public.open_lists('cccccccc-0000-4000-8000-0000000000e1')$$, 'P0001', 'not_chief_of_staff', 'a project bot cannot read the owner''s lists');
select lives_ok($$select public.add_list_item('cccccccc-0000-4000-8000-0000000000e3', null, 'Eggs', 1)$$, 'the chief adds an item to the only open list');
select is((select added_by from public.list_items where name = 'Eggs'), 'lt-chief', 'the item shows who added it');
select * from finish();
rollback;
