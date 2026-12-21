// ─────────────────────────────────────────────────────────────────────────────
// Admin/write layer for resource content in Supabase — the replacement for
// Airtable writes (Phase 3 of the migration; read layer in lib/resources-db.js).
//
// SERVER-ONLY: uses the service-role key, which bypasses RLS. Import from API
// routes and lib/ code only — never from anything a page bundles client-side
// (that's why this lives in its own file rather than resources-db.js).
//
// Accepts and returns Airtable-shaped data ({ id, fields: { 'Name': … } }) so
// converted call sites keep their exact old semantics:
//   • update touches only the provided fields; explicit null clears a field
//   • unknown field names are ignored (Airtable's typecast tolerance)
//   • 'Final Score' is silently dropped — it's a generated column, never written
// ─────────────────────────────────────────────────────────────────────────────

import crypto from 'crypto';
import { getSupabaseAdmin } from './supabase-admin';
import { toAirtableRecord, FIELD_MAP, PRIVATE_COLS } from './resources-db';

const BY_FIELD_NAME = Object.fromEntries(FIELD_MAP.map(([col, name, kind]) => [name, { col, kind }]));

const COERCE = {
  num: v => (v == null || v === '' ? null : Number(v)),
  str: v => (v == null || v === '' ? null : String(v)),
  bool: v => !!v,
  arr: v => Array.isArray(v)
    ? v.map(s => String(s).trim()).filter(Boolean)
    : (v == null || v === '' ? [] : String(v).split(',').map(s => s.trim()).filter(Boolean)),
};

// Airtable-style fields object → resources row (only the mentioned columns).
export function rowFromFields(fields = {}) {
  const row = {};
  for (const [name, value] of Object.entries(fields)) {
    if (name === 'Final Score') continue; // generated column
    const spec = BY_FIELD_NAME[name];
    if (!spec) continue; // tolerate unknown fields, like Airtable typecast did
    row[spec.col] = COERCE[spec.kind](value);
  }
  return row;
}

// New ids keep Airtable's rec-id format (the table CHECK enforces it, and every
// per-user table — bookmarks/pins/votes/claims — stores ids in this shape).
export function newRecordId() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (const byte of crypto.randomBytes(14)) s += alphabet[byte % alphabet.length];
  return 'rec' + s;
}

// The unique index from migration 0022: no two live resources share a feed.
// A write that would break it is turned into a recognisable, friendly error
// (err.code = 'DUPLICATE_FEED') so callers can say "already listed" instead of
// surfacing a raw Postgres message.
const LIVE_FEED_INDEX = 'resources_live_feed_key'; // prefix: also matches _v2 (0024)
function writeError(prefix, error) {
  if (error.code === '23505' && String(error.message || '').includes(LIVE_FEED_INDEX)) {
    const e = new Error('Another live listing already uses this RSS feed — it looks like a duplicate.');
    e.code = 'DUPLICATE_FEED';
    return e;
  }
  return new Error(`${prefix}: ${error.message}`);
}

export function getAdminClient() {
  return getSupabaseAdmin();
}

// ── resources_private (migration 0036) ───────────────────────────────────────
// Submitter Email / Editor Notes / Voice Note live in a service-role-only table.
// The admin functions below hide that: a select of '*' or of any private column
// transparently joins them in; writes are split between the two tables.
const PRIVATE_SET = new Set(PRIVATE_COLS);

// Strip private columns out of a PostgREST select string; say whether any were asked for.
function splitSelect(select) {
  if (!select || select.trim() === '*') return { publicSelect: '*', wantPrivate: true };
  const cols = select.split(',').map(s => s.trim()).filter(Boolean);
  const priv = cols.filter(c => PRIVATE_SET.has(c));
  if (!priv.length) return { publicSelect: select, wantPrivate: false };
  const pub = cols.filter(c => !PRIVATE_SET.has(c));
  if (!pub.includes('id')) pub.unshift('id');
  return { publicSelect: pub.join(', '), wantPrivate: true };
}

// Merge the private columns onto rows (by id). Best-effort on read.
async function attachPrivate(db, rows) {
  if (!rows.length) return rows;
  const byId = new Map(rows.map(r => [r.id, r]));
  const ids = [...byId.keys()];
  for (let i = 0; i < ids.length; i += 500) {
    const { data, error } = await db.from('resources_private').select('*').in('resource_id', ids.slice(i, i + 500));
    if (error) throw new Error(`resources_private: ${error.message}`);
    for (const p of data || []) {
      const r = byId.get(p.resource_id);
      if (r) for (const c of PRIVATE_COLS) r[c] = p[c];
    }
  }
  return rows;
}

// Split a resources row (from rowFromFields) into the public and private parts.
function splitRow(row) {
  const pub = {}, priv = {};
  for (const [k, v] of Object.entries(row)) (PRIVATE_SET.has(k) ? priv : pub)[k] = v;
  return { pub, priv };
}

async function writePrivate(db, id, priv) {
  if (!Object.keys(priv).length) return;
  const { error } = await db.from('resources_private')
    .upsert({ resource_id: id, ...priv, updated_at: new Date().toISOString() }, { onConflict: 'resource_id' });
  if (error) throw new Error(`resources_private ${id}: ${error.message}`);
}

// List resources with no RLS restriction (all statuses, all columns).
// hasRss: true → only rows with a feed URL; false → only rows without one.
export async function adminListResources({
  status,
  submissionStatus,
  type,
  hasRss,
  ids,
  select = '*',
} = {}) {
  const db = getSupabaseAdmin();
  const { publicSelect, wantPrivate } = splitSelect(select);
  const PAGE = 1000;
  let from = 0;
  let rows = [];
  for (;;) {
    let q = db.from('resources').select(publicSelect)
      .order('final_score', { ascending: false, nullsFirst: false })
      .order('id', { ascending: true });
    if (status) q = q.eq('status', status);
    if (submissionStatus) q = q.eq('submission_status', submissionStatus);
    if (type) q = q.eq('type', type);
    if (hasRss === true) q = q.not('rss_feed_url', 'is', null).neq('rss_feed_url', '');
    if (hasRss === false) q = q.or('rss_feed_url.is.null,rss_feed_url.eq.');
    if (ids && ids.length) q = q.in('id', ids);
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) throw new Error(`resources: ${error.message}`);
    rows = rows.concat(data || []);
    if (!data || data.length < PAGE) break;
    from += PAGE;
  }
  if (wantPrivate) await attachPrivate(db, rows);
  return rows.map(toAirtableRecord);
}

// One resource by id, any status — or null if missing.
export async function adminGetResource(id, { select = '*' } = {}) {
  const db = getSupabaseAdmin();
  const { publicSelect, wantPrivate } = splitSelect(select);
  const { data, error } = await db.from('resources').select(publicSelect).eq('id', id).maybeSingle();
  if (error) throw new Error(`resource ${id}: ${error.message}`);
  if (!data) return null;
  if (wantPrivate) await attachPrivate(db, [data]);
  return toAirtableRecord(data);
}

// Patch one resource; returns the updated record, Airtable-shaped.
export async function adminUpdateResource(id, fields) {
  const db = getSupabaseAdmin();
  const { pub, priv } = splitRow(rowFromFields(fields));
  pub.updated_at = new Date().toISOString();
  const { data, error } = await db.from('resources').update(pub).eq('id', id).select().maybeSingle();
  if (error) throw writeError(`update ${id}`, error);
  if (!data) throw new Error(`update ${id}: not found`);
  await writePrivate(db, id, priv);
  await attachPrivate(db, [data]);
  return toAirtableRecord(data);
}

// Patch a batch of Airtable-style { id, fields } records (Airtable's bulk PATCH).
export async function adminUpdateResources(records) {
  const out = [];
  for (const rec of records) out.push(await adminUpdateResource(rec.id, rec.fields));
  return out;
}

// Create a resource from an Airtable-style fields object; returns the record.
export async function adminCreateResource(fields) {
  const db = getSupabaseAdmin();
  const { pub, priv } = splitRow(rowFromFields(fields));
  pub.id = newRecordId();
  pub.name = pub.name || '';
  const { data, error } = await db.from('resources').insert(pub).select().single();
  if (error) throw writeError('create', error);
  await writePrivate(db, pub.id, priv);
  await attachPrivate(db, [data]);
  return toAirtableRecord(data);
}

export async function adminDeleteResource(id) {
  const db = getSupabaseAdmin();
  const { error } = await db.from('resources').delete().eq('id', id);
  if (error) throw new Error(`delete ${id}: ${error.message}`);
  return { ok: true };
}
