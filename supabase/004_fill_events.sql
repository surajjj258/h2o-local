-- 004_fill_events.sql
-- Detected pump runs ("fills"), computed with window functions in SQL.
-- Safe to re-run.
--
-- Call from the app:  GET /rest/v1/rpc/fill_events?p_days=30
-- Newest first.
--
-- Detection (gaps and islands):
--   1. Smooth each reading with a median of 3 neighbours (drops glitches; on a
--      steady rise the median equals the reading, so fills are not distorted).
--   2. A "rise step" is a reading higher than the one before it.
--   3. Rise steps less than p_gap_min minutes apart belong to the same island.
--      (During a fill the ESP32 uploads every ~36 s because the level moves
--      3 % at a time, so a running pump produces a dense chain of rise steps.
--      A single flat or noisy reading inside a fill does not break the chain.)
--   4. An island's start is the reading just before its first rise step (the
--      local minimum); its end is its highest point, where the rise stopped.
--   5. Islands that rose less than p_min_rise % are noise and are dropped.
-- in_progress = the newest reading is still part of a rise and is recent.
-- data_gap    = part of the rise happened while the sensor was offline (a gap of
--               more than p_gap_min between readings). The fill is real but its
--               start time, duration and rate are unknown; the app says so and
--               leaves it out of pump-time totals.
-- Litres and L/min are derived in the app from rise_pct and duration_s.

drop function if exists public.fill_events(int, int, int);

create function public.fill_events(
  p_days     int default 30,
  p_min_rise int default 10,
  p_gap_min  int default 5
)
returns table (
  start_at    timestamptz,
  end_at      timestamptz,
  start_pct   int,
  end_pct     int,
  rise_pct    int,
  duration_s  int,
  in_progress boolean,
  data_gap    boolean   -- the rise spans a sensor outage: real start time unknown
)
language sql
stable
security invoker
set search_path = public
as $$
  with params as (
    select
      least(greatest(coalesce(p_days, 30), 1), 400)            as days,
      greatest(coalesce(p_min_rise, 10), 1)                    as min_rise,
      make_interval(mins => greatest(coalesce(p_gap_min, 5), 1)) as gap
  ),
  src as (
    select
      r.created_at as t,
      r.percent::int as cur,
      coalesce(lag(r.percent)  over w, r.percent)::int as prv,
      coalesce(lead(r.percent) over w, r.percent)::int as nxt
    from public.readings r, params p
    -- a little extra history so a fill that began just before the window is whole
    where r.created_at >= now() - make_interval(days => p.days) - interval '6 hours'
    window w as (order by r.created_at)
  ),
  smooth as (
    select t, greatest(least(prv, cur), least(greatest(prv, cur), nxt)) as p
    from src
  ),
  steps as (
    select s.t, s.p,
           (s.p > lag(s.p) over o) as is_rise,
           (s.p > lag(s.p) over o and s.t - lag(s.t) over o > pa.gap) as gap_rise
    from smooth s, params pa
    window o as (order by s.t)
  ),
  marked as (
    -- time of the previous rise step, for every row
    select s.*,
           max(case when s.is_rise then s.t end)
             over (order by s.t rows between unbounded preceding and 1 preceding) as prev_rise_t
    from steps s
  ),
  numbered as (
    -- a rise step far from the previous one opens a new island
    select m.t, m.p, m.gap_rise,
           sum(case when m.is_rise and (m.prev_rise_t is null or m.t - m.prev_rise_t > pa.gap)
                    then 1 else 0 end) over (order by m.t) as island
    from marked m, params pa
  ),
  members as (
    -- a row belongs to the island of the row after it, so the reading just
    -- before the first rise (the starting low point) is part of the island
    select t, p, gap_rise, coalesce(lead(island) over (order by t), island) as island
    from numbered
  ),
  topped as (
    -- top of each island = first time its highest level was reached
    select mb.*,
           first_value(mb.t) over (partition by mb.island order by mb.p desc, mb.t) as top_t
    from members mb
  ),
  rising as (
    select tp.*, min(tp.p) over (partition by tp.island) as low_p
    from topped tp
    where tp.t <= tp.top_t and tp.island > 0
  ),
  fills as (
    -- start = the local minimum before the top. Readings are whole percents,
    -- so a level of 7.5 % flickers between 7 and 8; the start is the LAST
    -- reading within 1 % of the minimum, i.e. right where the rise begins.
    select
      max(case when p <= low_p + 1 then t end) as start_at,
      min(p)                                   as start_pct,
      max(p)                                   as end_pct,
      min(top_t)                               as end_at,
      coalesce(bool_or(gap_rise), false)       as data_gap
    from rising
    group by island
  ),
  newest as (
    select max(created_at) as t from public.readings
  )
  select
    f.start_at,
    f.end_at,
    f.start_pct,
    f.end_pct,
    f.end_pct - f.start_pct as rise_pct,
    extract(epoch from (f.end_at - f.start_at))::int as duration_s,
    (f.end_at = n.t and n.t > now() - pa.gap) as in_progress,
    f.data_gap
  from fills f, newest n, params pa
  where f.end_pct - f.start_pct >= pa.min_rise
    and f.start_at >= now() - make_interval(days => pa.days)
  order by f.start_at desc;
$$;

comment on function public.fill_events(int, int, int) is
  'H2O.local: detected tank fills (sustained rises), newest first.';

grant execute on function public.fill_events(int, int, int) to anon, authenticated;

-- Make the Data API see the change right away.
notify pgrst, 'reload schema';
