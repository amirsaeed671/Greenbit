import { vercelBlobStore } from '../server/blobStore.js';
import { handle } from '../server/relay.js';
import { supabaseStoreFromEnv } from '../server/supabaseStore.js';

// Supabase when SUPABASE_URL and SUPABASE_SECRET_KEY are set, else the Vercel Blob store.
const store = supabaseStoreFromEnv() ?? vercelBlobStore;

// Vercel Function (Node runtime, Web Request/Response handlers).
export const GET = (req: Request) => handle(req, store);
export const PUT = (req: Request) => handle(req, store);
export const DELETE = (req: Request) => handle(req, store);
export const OPTIONS = (req: Request) => handle(req, store);
