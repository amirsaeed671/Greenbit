import { vercelBlobStore } from '../server/blobStore.js';
import { migratingStore } from '../server/migratingStore.js';
import { handle } from '../server/relay.js';
import { supabaseStoreFromEnv } from '../server/supabaseStore.js';

// Supabase when SUPABASE_URL and SUPABASE_SECRET_KEY are set, moving chains over from the
// Vercel Blob store as they're used; otherwise the Blob store alone.
const supabase = supabaseStoreFromEnv();
const store = supabase ? migratingStore(supabase, vercelBlobStore) : vercelBlobStore;

// Vercel Function (Node runtime, Web Request/Response handlers).
export const GET = (req: Request) => handle(req, store);
export const PUT = (req: Request) => handle(req, store);
export const DELETE = (req: Request) => handle(req, store);
export const OPTIONS = (req: Request) => handle(req, store);
