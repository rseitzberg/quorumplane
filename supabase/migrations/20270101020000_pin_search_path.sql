-- Supabase's Security Advisor warns about functions whose search_path can be changed by the caller. Five small helpers
-- had none set. None runs with extra rights; pinning them keeps the advisor clean so a real warning stands out.
alter function public.events_append_only() set search_path = '';
alter function public._capabilities_append_only() set search_path = '';
alter function public._cap_items() set search_path = '';
alter function public.capability_prompt() set search_path = '';
alter function public._jwt_session() set search_path = '';
