-- 003_daily_usage.sql
-- Water used per day (Asia/Kolkata days), computed in the database.
-- Safe to re-run.
--
-- Call from the app:  GET /rest/v1/rpc/daily_usage?p_days=30
-- Returns one row per day (oldest first), including days with no data
-- (readings = 0), so the app can tell "no use" from "no data".
--
-- How usage is measured ("running reference"):
--   * Each reading is first smoothed with a median of 3 neighbours
--     (removes one-off glitch readings such as a single 0 %).
--   * A reference level is kept. When the level has dropped at least
--     p_noise_pct below the reference, the drop is counted as usage and the
--     reference moves down to the new level. Smaller wobbles are ignored.
--   * When the level rises at least p_noise_pct above the reference (a fill),
--     the reference moves up. Rises are never counted.
--   This counts slow trickle use correctly: 1 % steps add up once they total
--   2 %, whereas simply skipping every per-reading drop under 2 % would miss
--   almost all normal use.
-- Limitation: water used *while* the pump is filling is invisible (only the
-- net rise is seen). Usage is returned in percent; the app converts to litres
-- (1 % = capacity / 100 = 10 L).

drop function if exists public.daily_usage(int, int, text);

create function public.daily_usage(
  p_days      int  default 30,
  p_noise_pct int  default 2,
  p_tz        text default 'Asia/Kolkata'
)
returns table (
  day      date,  -- local calendar day
  used_pct int,   -- sum of counted drops, in percent of the tank
  readings int    -- raw readings that day (0 = no data)
)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_days    int  := least(greatest(coalesce(p_days, 30), 1), 400);
  v_noise   int  := greatest(coalesce(p_noise_pct, 2), 1);
  v_today   date := (now() at time zone p_tz)::date;
  v_first   date := v_today - (v_days - 1);
  v_start   timestamptz := v_first::timestamp at time zone p_tz;  -- local midnight
  v_used    int[] := array_fill(0, array[v_days]);
  v_cnt     int[] := array_fill(0, array[v_days]);
  v_ref     int;
  v_i       int;
  rec       record;
begin
  for rec in
    select
      ((x.created_at at time zone p_tz)::date - v_first) + 1 as idx,
      greatest(least(x.prv, x.cur), least(greatest(x.prv, x.cur), x.nxt)) as p  -- median of 3
    from (
      select
        r.created_at,
        r.percent::int as cur,
        coalesce(lag(r.percent)  over w, r.percent)::int as prv,
        coalesce(lead(r.percent) over w, r.percent)::int as nxt
      from public.readings r
      where r.created_at >= v_start
      window w as (order by r.created_at)
    ) x
    order by x.created_at
  loop
    v_i := rec.idx;
    if v_i < 1 or v_i > v_days then continue; end if;
    v_cnt[v_i] := v_cnt[v_i] + 1;

    if v_ref is null then
      v_ref := rec.p;
    elsif rec.p >= v_ref + v_noise then
      v_ref := rec.p;                              -- filled: move reference up
    elsif v_ref - rec.p >= v_noise then
      v_used[v_i] := v_used[v_i] + (v_ref - rec.p); -- real drop: count it
      v_ref := rec.p;
    end if;
  end loop;

  return query
    select (v_first + g.i - 1)::date, v_used[g.i], v_cnt[g.i]
    from generate_series(1, v_days) as g(i)
    order by 1;
end;
$$;

comment on function public.daily_usage(int, int, text) is
  'H2O.local: water used per local day (running-reference method, % of tank).';

grant execute on function public.daily_usage(int, int, text) to anon, authenticated;

-- Make the Data API see the change right away.
notify pgrst, 'reload schema';
