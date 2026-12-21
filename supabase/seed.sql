-- Fictional demo data only. Nothing here is real: no real people, businesses,
-- accounts or dates. Personal data never goes in this repository.
-- Fixed ids and ON CONFLICT make this safe to run again on the demo.

insert into public.projects (id, name, area, goal, lane_bots, state) values
  ('00000000-0000-4000-8000-000000000001', 'Demo - Bakery operations manual', 'Demo bakery',
   'Write a short operations manual for a fictional neighbourhood bakery.', '{writer,reviewer}', 'focus'),
  ('00000000-0000-4000-8000-000000000002', 'Demo - Greenhouse tomatoes', 'Demo grower',
   'Plan and log a spring tomato crop for a fictional greenhouse.', '{planner}', 'open')
on conflict (id) do nothing;

insert into public.tasks (id, project_id, title, details, status, level, priority, done_test) values
  ('00000000-0000-4000-9000-000000000001', '00000000-0000-4000-8000-000000000001', 'Draft opening checklist', 'List the steps to open the shop each morning.', 'next', 'project', 2, 'Checklist has at least 8 steps and is reviewed.'),
  ('00000000-0000-4000-9000-000000000002', '00000000-0000-4000-8000-000000000001', 'Write allergen labelling rules', 'One page, plain language.', 'inbox', 'project', 1, null),
  ('00000000-0000-4000-9000-000000000003', '00000000-0000-4000-8000-000000000001', 'Review closing checklist', 'Check for missing cleaning steps.', 'review', 'project', 1, 'Reviewer signs off.'),
  ('00000000-0000-4000-9000-000000000004', '00000000-0000-4000-8000-000000000002', 'Choose tomato varieties', 'Pick three varieties and note why.', 'doing', 'project', 2, 'Three varieties with reasons.'),
  ('00000000-0000-4000-9000-000000000005', '00000000-0000-4000-8000-000000000002', 'Order seed trays', 'Waiting on the supplier quote.', 'waiting', 'project', 0, null),
  ('00000000-0000-4000-9000-000000000006', null, 'Sample personal task: water the office plant', null, 'next', 'personal', 0, null)
on conflict (id) do nothing;
