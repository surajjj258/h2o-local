-- 002_level_series.sql
-- History chart: tank level downsampled into time buckets, computed in SQL so
-- the app never downloads thousands of raw rows. Safe to re-run.
--
-- Call from the app:  POST /rest/v1/rpc/level_series  {"p_hours":24}
--
-- Default bucket size (when p_bucket_min is null):
--   up to 24 h  ->  5-minute buckets  (<= 288 points)
--   up to 72 h  -> 15-minute buckets
--   longer      ->  60-minute buckets (30 d = 720 points)
-- The bucket is widened automatically so a call never returns more than ~900
-- rows (the Data API caps responses at 1000 rows).
--
-- Buckets are aligned to Asia/Kolkata wall-clock time (IST is UTC+05:30, so
-- "hourly" buckets start at :00 IST, not :00 UTC).
-- Each bucket returns avg/min/max so a short fill inside a 1-hour bucket is
-- still visible as a min-max band. Empty buckets (sensor offline) are omitted;
-- the app shows them as gaps.

drop function if exists public.level_series(int, int);

create function public.level_series(
  p_hours      int default 24,
  p_bucket_min int default null
)
returns table (
  bucket  timestamptz,  -- bucket start
  avg_pct numeric,      -- average level, 1 decimal
  min_pct smallint,
  max_pct smallint,
  n       int           -- raw readings in the bucket
)
language sql
stable
security invoker
set search_path = public
as $$
  with params as (
    select least(greatest(coalesce(p_hours, 24), 1), 24 * 40) as hours
  ),
  wanted as (
    select
      p.hours,
      greatest(
        case when p_bucket_min is not null then greatest(p_bucket_min, 1)
             when p.hours <= 24 then 5
             when p.hours <= 72 then 15
             else 60 end,
        ceil(p.hours * 60 / 900.0)::int   -- never more than ~900 buckets
      ) as min_minutes
    from params p
  ),
  b as (
    -- snap to a "round" bucket size so buckets line up with IST clock times
    select
      w.hours,
      make_interval(mins => (
        select min(s) from unnest(array[1,2,5,10,15,30,60,120,180,360,720,1440]) s
        where s >= w.min_minutes
      )) as step
    from wanted w
  )
  select
    date_bin(b.step, r.created_at, timestamptz '2000-01-03 00:00:00+05:30') as bucket,
    round(avg(r.percent), 1)  as avg_pct,
    min(r.percent)            as min_pct,
    max(r.percent)            as max_pct,
    count(*)::int             as n
  from b
  join public.readings r
    on r.created_at >= now() - make_interval(hours => b.hours)
  group by 1
  order by 1;
$$;

comment on function public.level_series(int, int) is
  'H2O.local: tank level history in IST-aligned buckets (avg/min/max).';

grant execute on function public.level_series(int, int) to anon, authenticated;

-- Make the Data API see the change right away.
notify pgrst, 'reload schema';
