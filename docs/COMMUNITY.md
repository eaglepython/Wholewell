# Community, engagement and sync: backend-ready model

The v0.6 web app stores these records in the browser:

| Key | What it holds |
|---|---|
| `wholewell-profile` | The user's profile |
| `wholewell-checkins` | Weekly check-ins |
| `wholewell-recs` | AI recommendations |
| `wholewell-selfchecks` | Self-check results |
| `wholewell-lessons` | Lesson quiz scores |
| `wholewell-exps` | n-of-1 experiments |
| `wholewell-posts` | Draft community posts |
| `wholewell-reacts` | Reactions |

The shapes below match those records, so the backend can sync them as they are.

## Postgres schema (first cut)

```sql
create table app_user (
  id uuid primary key default gen_random_uuid(),
  role text not null default 'member' check (role in ('member','clinician','moderator','admin')),
  display_name text,
  clinician_license text,            -- verified by license lookup
  verified_at timestamptz,
  created_at timestamptz default now()
);

create table profile (
  user_id uuid primary key references app_user on delete cascade,
  age_band text, sex text,
  pregnant boolean, breastfeeding boolean, kidney boolean, liver boolean, surgery boolean, bleeding boolean,
  allergies text, goals text[], diet text, activity text, sleep_hrs numeric, stress smallint,
  auto_recs boolean default false,
  updated_at timestamptz default now()
);                                    -- encrypt sensitive columns at rest

create table regimen_item (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references app_user on delete cascade,
  kind text check (kind in ('med','supplement')),
  rxnorm_id text, supp_id text, label text,
  started_at date, stopped_at date
);

create table checkin (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references app_user on delete cascade,
  at timestamptz not null,
  sleep smallint, stress smallint, energy smallint, gut smallint,
  sys smallint, dia smallint, glucose smallint, note text
);

create table self_check (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references app_user on delete cascade,
  kind text check (kind in ('gad2','phq2','sleep')),
  score smallint, at timestamptz
);

create table lesson_progress (
  user_id uuid references app_user on delete cascade,
  lesson_id text, score smallint, completed_at timestamptz,
  primary key (user_id, lesson_id)
);

create table experiment (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references app_user on delete cascade,
  change text, metric text, weeks smallint,
  started_at timestamptz, ended_at timestamptz
);

create table recommendation (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references app_user on delete cascade,
  at timestamptz, model text, content_version int, body text
);

create table circle (
  id text primary key,                -- sleep, stress, heart, sugar, gut, aging, clinicians
  name text, audience text default 'all' check (audience in ('all','clinician'))
);

create table post (
  id uuid primary key default gen_random_uuid(),
  circle_id text references circle,
  author_id uuid references app_user,
  type text check (type in ('Experience','Question','Tip','Research share','Clinician answer')),
  body text not null,
  herbs text[],                       -- supp ids detected server-side
  conditions text[],
  exp_tried text, exp_weeks smallint, exp_effect smallint, exp_side_effects text, exp_told_doctor text,
  pinned boolean default false,
  status text default 'visible' check (status in ('visible','held','removed')),
  created_at timestamptz default now()
);

create table reply (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references post on delete cascade,
  author_id uuid references app_user,
  body text, pinned boolean default false,
  status text default 'visible',
  created_at timestamptz default now()
);

create table reaction (
  post_id uuid references post on delete cascade,
  user_id uuid references app_user on delete cascade,
  kind text check (kind in ('helpful','same','ask_pro')),
  primary key (post_id, user_id, kind)
);

create table report (
  id uuid primary key default gen_random_uuid(),
  target_type text, target_id uuid, reporter_id uuid references app_user,
  reason text, created_at timestamptz default now(), resolved_by uuid, resolved_at timestamptz
);

create table content_version (
  id serial primary key,
  rules jsonb not null,               -- DRUGS, SUPPS, RULES, CONDITIONS as shipped in index.html
  changelog text, approved_by uuid references app_user, approved_at timestamptz
);
```

## API (REST, JSON)

| Method and path | Purpose |
|---|---|
| `POST /auth/*` | Sign-up and sign-in (passkeys or email link); clinician verification flow |
| `GET/PUT /me/profile` | Profile |
| `GET/POST /me/regimen` | Medications and supplements |
| `GET/POST /me/checkins` | Check-ins |
| `GET/POST /me/selfchecks`, `/me/lessons`, `/me/experiments` | Engagement data |
| `POST /me/recommendations:run` | Runs the coach through the LLM gateway (rate-limited) |
| `POST /check` | Server-side interaction check for a list of meds and supplements, using the current `content_version` |
| `GET /circles`, `GET /circles/:id/posts?cursor=` | Community feed |
| `POST /posts`, `POST /posts/:id/replies`, `PUT /posts/:id/reactions` | Posting and reacting |
| `POST /reports` | Flag content |
| `GET /content/latest` | Current approved rule base, for the web app to load |
| `GET /me/export`, `DELETE /me` | Data export and deletion |

## Moderation pipeline

1. **Client pre-check.** The web app blocks posts with crisis or emergency words, "cure" claims, doses, links or selling (`MOD_RULES` in `index.html`).
2. **Server re-check.** The server runs the same rules plus an LLM classifier. A borderline post becomes `held`.
3. **Crisis posts.** These are never published. The author sees crisis resources immediately (988 in the US) and an on-call moderator is paged.
4. **Herb detection.** Herbs in each post are detected on the server, so every reader sees the evidence label and their own safe-to-try badge.
5. **Moderator queue.** Clinician moderators review held posts and reports within 24 hours.
