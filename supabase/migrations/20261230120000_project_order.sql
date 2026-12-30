-- The owner's own order for the Projects page, set by dragging. Kept on the project so it is the same on every device.
-- It is only an order: it does not count as activity on the project, and a project without a number goes after those that have one.
alter table public.projects add column owner_order integer;

create function public.owner_set_project_order(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.is_owner() then raise exception 'not_owner'; end if;
  if p_ids is null or cardinality(p_ids) > 500 then raise exception 'order_size'; end if;
  update public.projects p set owner_order = o.pos
    from unnest(p_ids) with ordinality as o(id, pos) where p.id = o.id;
  get diagnostics n = row_count;
  return jsonb_build_object('ordered', n);
end $$;
revoke all on function public.owner_set_project_order(uuid[]) from public, anon;
grant execute on function public.owner_set_project_order(uuid[]) to authenticated;
