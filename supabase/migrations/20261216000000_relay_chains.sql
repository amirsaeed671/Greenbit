-- Greenbit sync relay storage: one row per sync chain, replacing the Vercel Blob store.
--
-- The relay (api/sync.ts, server/supabaseStore.ts) is the only client. It connects with the
-- project's secret key, which bypasses row-level security. RLS is on with no policies, and the
-- public roles have no grants, so the anon key can't read or write anything here.
--
-- Rows are opaque: `data` is the client-encrypted, gzipped state (base64url) and `id` is
-- greenbit-sync/v1/<sha256(relay key)>.json, so nothing here identifies a person or reveals content.

create table if not exists public.relay_chains (
  id         text primary key,
  data       text not null,
  -- Version tag for conditional writes: a fresh UUID on every write.
  etag       uuid not null,
  updated_at timestamptz not null default now()
);

alter table public.relay_chains enable row level security;
revoke all on table public.relay_chains from anon, authenticated;
