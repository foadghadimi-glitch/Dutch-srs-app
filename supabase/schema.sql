create table if not exists public.card_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  card_id text not null,
  repetitions integer not null default 0 check (repetitions >= 0),
  interval_days integer not null default 0 check (interval_days >= 0),
  ease_factor double precision not null default 2.5 check (ease_factor >= 1.3 and ease_factor <= 4),
  due_date date not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, card_id)
);

create table if not exists public.review_activity (
  user_id uuid not null references auth.users (id) on delete cascade,
  review_date date not null,
  review_count integer not null default 0 check (review_count >= 0),
  primary key (user_id, review_date)
);

create table if not exists public.review_events (
  user_id uuid not null references auth.users (id) on delete cascade,
  review_id uuid not null,
  card_id text not null,
  review_date date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, review_id)
);

alter table public.card_progress enable row level security;
alter table public.review_activity enable row level security;
alter table public.review_events enable row level security;

drop policy if exists "Users can read their own card progress" on public.card_progress;
create policy "Users can read their own card progress"
  on public.card_progress for select
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can add their own card progress" on public.card_progress;
create policy "Users can add their own card progress"
  on public.card_progress for insert
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can read their own review activity" on public.review_activity;
create policy "Users can read their own review activity"
  on public.review_activity for select
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can add their own review activity" on public.review_activity;
create policy "Users can add their own review activity"
  on public.review_activity for insert
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can read their own review events" on public.review_events;
create policy "Users can read their own review events"
  on public.review_events for select
  using ((select auth.uid()) = user_id);

grant select, insert on public.card_progress to authenticated;
grant select, insert on public.review_activity to authenticated;
grant select on public.review_events to authenticated;

create or replace function public.record_card_review(
  p_review_id uuid,
  p_card_id text,
  p_repetitions integer,
  p_interval_days integer,
  p_ease_factor double precision,
  p_due_date date,
  p_review_date date
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_inserted integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_card_id is null or length(trim(p_card_id)) = 0 or
     p_repetitions < 0 or p_interval_days < 0 or
     p_ease_factor < 1.3 or p_ease_factor > 4 or
     p_due_date is null or p_review_date is null then
    raise exception 'Invalid review data';
  end if;

  insert into public.review_events (user_id, review_id, card_id, review_date)
  values (v_user_id, p_review_id, p_card_id, p_review_date)
  on conflict (user_id, review_id) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 0 then
    return;
  end if;

  insert into public.card_progress (
    user_id, card_id, repetitions, interval_days, ease_factor, due_date, updated_at
  )
  values (
    v_user_id, p_card_id, p_repetitions, p_interval_days, p_ease_factor, p_due_date, now()
  )
  on conflict (user_id, card_id) do update set
    repetitions = excluded.repetitions,
    interval_days = excluded.interval_days,
    ease_factor = excluded.ease_factor,
    due_date = excluded.due_date,
    updated_at = excluded.updated_at;

  insert into public.review_activity (user_id, review_date, review_count)
  values (v_user_id, p_review_date, 1)
  on conflict (user_id, review_date) do update set
    review_count = public.review_activity.review_count + 1;
end;
$$;

revoke all on function public.record_card_review(uuid, text, integer, integer, double precision, date, date) from public;
grant execute on function public.record_card_review(uuid, text, integer, integer, double precision, date, date) to authenticated;
