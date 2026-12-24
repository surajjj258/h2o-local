-- 001_live_status.sql
-- Live screen: newest reading plus a "filling now" flag, in one call.
-- Safe to re-run.
--
-- Call from the app:  POST /rest/v1/rpc/live_status  {"p_window_min":3,"p_min_rise":3}
-- Returns 0 rows when the table is empty.
--
-- Filling = the level rose by >= p_min_rise % within the p_window_min minutes
-- before the newest reading, AND the newest reading is higher than the latest
-- reading taken at least 60 s before it (so the flag clears ~1 min after the
-- pump stops instead of lingering for the whole window).

drop function if exists public.live_status(int, int);

create function public.live_status(
  p_window_min int default 3,
  p_min_rise   int default 3
)
returns table (
  created_at  timestamptz,
  percent     smallint,
  distance_cm real,
  rssi        smallint,
  uptime_s    bigint,
  age_s       int,       -- seconds since the newest reading (server clock)
  rise_pct    int,       -- newest % minus lowest % in the window
  is_filling  boolean
)
language sql
stable
security invoker
set search_path = public
as $$
  with latest as (
    select r.created_at, r.percent, r.distance_cm, r.rssi, r.uptime_s
    from public.readings r
    order by r.created_at desc
    limit 1
  ),
  win as (
    select min(r.percent) as min_pct
    from public.readings r, latest l
    where r.created_at >= l.created_at - make_interval(mins => greatest(p_window_min, 1))
      and r.created_at <= l.created_at
  ),
  minute_ago as (
    select r.percent
    from public.readings r, latest l
    where r.created_at <= l.created_at - interval '60 seconds'
    order by r.created_at desc
    limit 1
  )
  select
    l.created_at,
    l.percent,
    l.distance_cm,
    l.rssi,
    l.uptime_s,
    greatest(0, extract(epoch from (now() - l.created_at)))::int,
    (l.percent - w.min_pct)::int,
    coalesce(
      (l.percent - w.min_pct) >= p_min_rise
      and l.percent > (select m.percent from minute_ago m),
      false
    )
  from latest l
  cross join win w;
$$;

comment on function public.live_status(int, int) is
  'H2O.local: newest tank reading plus filling-now flag.';

grant execute on function public.live_status(int, int) to anon, authenticated;

-- Make the Data API see the change right away.
notify pgrst, 'reload schema';
