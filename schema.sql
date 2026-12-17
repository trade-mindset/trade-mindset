-- TRADE MINDSET: Supabase schema + Row Level Security
-- Run once in Supabase > SQL Editor. Safe to read top to bottom.

create extension if not exists pgcrypto;

-- ============ TABLES ============
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text not null default '',
  role text not null default 'trader' check (role in ('trader','admin')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  entry_date date not null default current_date,
  emotion text, mistake text default 'None',
  discipline int check (discipline between 1 and 10),
  control int check (control between 1 and 10),
  confidence int check (confidence between 1 and 10),
  note text, created_at timestamptz not null default now()
);

create table public.trades (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  trade_date date not null default current_date,
  symbol text not null, direction text, result numeric not null,
  entry_price numeric, exit_price numeric, emotion text,
  followed_rules boolean not null default true, notes text,
  created_at timestamptz not null default now()
);

create table public.diary_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  entry_date date not null default current_date,
  mood text, mindset text, did_well text, tomorrow text,
  created_at timestamptz not null default now()
);

create table public.meditation_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  session_date date not null default current_date,
  minutes int not null check (minutes > 0 and minutes <= 600),
  notes text, created_at timestamptz not null default now()
);

create table public.program_progress (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day int not null check (day between 1 and 30),
  completed_at timestamptz not null default now(),
  primary key (user_id, day)
);

-- Shared educational content (managed by admins, readable by active users)
create table public.lessons (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('day','guide')),
  day_no int not null default 1,
  title text not null, body text not null,
  published boolean not null default true,
  created_at timestamptz not null default now()
);

create index on public.journal_entries (user_id, entry_date desc);
create index on public.trades (user_id, trade_date desc);
create index on public.diary_entries (user_id, entry_date desc);
create index on public.meditation_sessions (user_id, session_date desc);
create index on public.lessons (kind, day_no);

-- ============ HELPER FUNCTIONS ============
create function public.current_user_active() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_active from public.profiles where id = auth.uid()), false)
$$;

create function public.current_user_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' and is_active from public.profiles where id = auth.uid()), false)
$$;

-- Create a profile automatically for every new auth user
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(left(new.raw_user_meta_data->>'full_name', 80), ''));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============ ROW LEVEL SECURITY ============
alter table public.profiles enable row level security;
alter table public.lessons enable row level security;

-- Profiles: a user reads only their own row; admins read all profile rows (name, email, status only)
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.current_user_admin());
-- No insert/update/delete policies: profiles change only through the functions below.

-- Private tables: owner only, and only while the account is active.
-- Admins get NO policy here, so they can never read private records.
do $$
declare t text;
begin
  foreach t in array array['journal_entries','trades','diary_entries','meditation_sessions','program_progress'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "%1$s_owner" on public.%1$I for all to authenticated
      using (user_id = auth.uid() and public.current_user_active())
      with check (user_id = auth.uid() and public.current_user_active())', t);
  end loop;
end $$;

create policy lessons_read on public.lessons for select to authenticated
  using ((published and public.current_user_active()) or public.current_user_admin());
create policy lessons_admin on public.lessons for all to authenticated
  using (public.current_user_admin()) with check (public.current_user_admin());

-- ============ GRANTS ============
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on public.journal_entries, public.trades, public.diary_entries,
  public.meditation_sessions, public.program_progress, public.lessons to authenticated;
revoke insert, update, delete on public.profiles from authenticated;
grant select on public.profiles to authenticated;

-- ============ RPC FUNCTIONS (checked on the server) ============
create function public.update_my_name(n text) returns void
language sql security definer set search_path = public as $$
  update public.profiles set full_name = left(coalesce(n, ''), 80) where id = auth.uid()
$$;

create function public.admin_set_active(target uuid, active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.current_user_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  if target = auth.uid() then raise exception 'You cannot change your own status'; end if;
  update public.profiles set is_active = active where id = target;
  update auth.users set banned_until = case when active then null else 'infinity'::timestamptz end where id = target;
end $$;

-- Counts only. Never returns anyone's private content.
create function public.admin_stats() returns json
language plpgsql security definer set search_path = public as $$
begin
  if not public.current_user_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return json_build_object(
    'total_users', (select count(*) from public.profiles),
    'active_users', (select count(*) from public.profiles where is_active),
    'new_users_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'journal_entries', (select count(*) from public.journal_entries),
    'trades', (select count(*) from public.trades),
    'diary_entries', (select count(*) from public.diary_entries),
    'meditation_sessions', (select count(*) from public.meditation_sessions));
end $$;

-- Permanent account deletion; ON DELETE CASCADE removes every record of the user.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.current_user_active(), public.current_user_admin(),
  public.update_my_name(text), public.admin_set_active(uuid, boolean),
  public.admin_stats(), public.delete_my_account() to authenticated;

-- ============ STARTER CONTENT ============
insert into public.lessons (kind, day_no, title, body)
select 'day', i::int, t, 'Today''s focus: ' || t || '. Write what you notice in your journal or diary.'
from unnest(array[
 'Write your trading rules on one page','Log your emotion before every trade','Name your biggest fear in trading','Rate your calm before the open','Review your last 5 losses for patterns','Identify your strongest emotional trigger','Weekly review: what did you notice?',
 'Breathe 4 in, 6 out before the open','Pause 60 seconds after every loss','Write a reset phrase for tilt','Skip one setup that feels forced','Stop after two losses in a row','Note how your body feels in a drawdown','Weekly review: where did you stay calm?',
 'Set a daily max loss and honor it','Run a checklist before every trade','Size every position by your rules','Journal each trade within 10 minutes','Take zero revenge trades','Grade your process, not your P&L','Weekly review: which rules did you break?',
 'List 3 trades you executed well','Visualize your ideal trading day','Write your plan for a losing streak','Reread your best journal entries','Trade only A+ setups today','Compare your confidence to the evidence','Draft your personal trading creed','Review all 30 days: your biggest change','Choose your focus for the next 30 days'
]) with ordinality as x(t, i);

insert into public.lessons (kind, day_no, title, body) values
('guide',1,'How to meditate','1. Sit upright, feet flat, hands on lap.
2. Breathe in for 4 counts, out for 6.
3. Rest your attention on the breath.
4. When your mind wanders to charts or P&L, say "thinking" and return. Each return is one rep.
5. Finish with one intention: "I follow my plan and accept the risk I chose."
Start with 5 minutes daily before the open.'),
('guide',2,'Build confidence','Confidence is trust in your process, not a belief that you will win.
1. Write clear rules.
2. Score yourself on rules followed, not profit.
3. List your 3 best executions each week.
4. Reduce size when shaky.
5. Fix a small risk per trade.'),
('guide',3,'Avoid mistakes','1. Use a pre-trade checklist.
2. Set a daily max loss and stop when it is hit.
3. Stop after two losses in a row.
4. Do not trade when Hungry, Angry, Lonely or Tired.
5. Never widen a stop.'),
('guide',4,'After a mistake','1. Stop trading and step away for 10 minutes.
2. Breathe slowly for two minutes.
3. Record the mistake, emotion and trigger in your journal.
4. Write one rule: "If X happens, I will do Y."
5. Re-enter with smaller size or on demo.');

-- ============ MAKE YOURSELF ADMIN (after you register once) ============
-- update public.profiles set role = 'admin' where email = 'you@example.com';
