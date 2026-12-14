-- Reuse Tool · Inventory schema for a future Supabase backend.
-- Mirrors the Google Sheet tabs one-to-one, so moving over is a copy.
-- Not used yet: the app talks to the Sheet through src/lib/inventory/sheets.ts.
-- A Supabase backend implements the same InventoryBackend interface
-- (src/lib/inventory/backend.ts): pull, push, uploadPhoto.

create table sources (
  source_id     text primary key,          -- short code, e.g. CCM
  uid           text,                      -- set on creation; used to catch offline ID clashes
  name          text not null,
  type          text not null default 'building' check (type in ('building', 'depot')),
  address       text,
  lat           double precision,
  lng           double precision,
  year_built    text,
  removal_date  text,
  photos        text[] default '{}',
  notes         text,
  extra         jsonb default '{}',        -- any other columns
  created_at    timestamptz default now(),
  updated_at    timestamptz default now()
);

create table contacts (
  contact_id    text primary key,
  source_id     text references sources on update cascade on delete cascade,
  name          text,
  role          text,
  organization  text,
  phone         text,
  email         text,
  updated_at    timestamptz default now()
);

create table materials (
  material_id         text primary key,    -- e.g. CCM-01, written on the material
  uid                 text,
  source_id           text references sources on update cascade on delete cascade,
  via_depot_id        text references sources on update cascade,
  name                text not null,
  status              text default 'in_building' check (status in ('in_building', 'available')),
  masterformat        text,
  quantity            numeric,
  unit                text,
  condition           text,
  dimensions          text,
  mass_kg             numeric,
  transport_mode      text,
  cost_per_unit       numeric,
  new_cost_per_unit   numeric,
  new_carbon_per_unit numeric,
  collected_date      date,
  collected_by        text,
  photos              text[] default '{}',
  notes               text,
  extra               jsonb default '{}',
  created_at          timestamptz default now(),
  updated_at          timestamptz default now()
);

-- How much of a material family each project takes.
create table allocations (
  allocation_id text primary key,
  material_id   text references materials on update cascade on delete cascade,
  project_id    text not null,             -- becomes a foreign key once projects move server-side
  project_name  text,
  quantity      numeric not null,
  updated_at    timestamptz default now()
);

-- Model versions sent from Revit (the add-in's Send). The file itself goes in a
-- storage bucket named "models" as <model_id>.ifc.gz; file_id is its path.
create table models (
  model_id      text primary key,
  project_id    text not null,
  project_name  text,
  version       integer not null,
  file_id       text not null,
  file_name     text,
  size          bigint,
  tagged        integer,
  uploaded_at   timestamptz default now(),
  uploaded_by   text,
  revit_file    text,
  unique (project_id, version)
);

-- Later, with sign-in: a profiles table with a role (viewer / collector / editor)
-- and row-level security policies per role. For now everything is open,
-- matching "anyone with the link".
-- Photos: a public storage bucket named "photos".
