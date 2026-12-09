create table if not exists settings (
  owner text primary key,
  lane text not null default 'grok',
  character_name text not null default '',
  weekday integer not null default 0,
  hour integer not null default 18,
  timezone text not null default 'Europe/Berlin',
  enabled boolean not null default true,
  ig_username text not null default '',
  ig_user_id text not null default '',
  ig_host text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists posts (
  id text primary key,
  owner text not null,
  week_key text not null,
  status text not null,
  lane text not null,
  line text not null default '',
  caption text not null default '',
  prompt text not null default '',
  request_id text not null default '',
  video_url text not null default '',
  ig_container_id text not null default '',
  ig_media_id text not null default '',
  error text not null default '',
  sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists posts_owner_created on posts (owner, created_at desc);

create unique index if not exists posts_one_active
  on posts (owner)
  where status in ('writing', 'generating', 'ready', 'uploading', 'publishing');
