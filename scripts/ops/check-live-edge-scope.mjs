/**
 * Read-only preflight for automatic Supabase Edge Function updates.
 *
 * Deploying a new slug against an at-capacity project returns HTTP 402.
 * A source directory is NOT proof of a deployed function. Refuse to deploy
 * unless every selected slug already exists as ACTIVE in the live inventory.
 *
 * Usage: node scripts/ops/check-live-edge-scope.mjs TARGETS_TXT LIVE_JSON [ALLOW_NEW_CSV MAX_TOTAL]
 *
 * New slots (12.12.2026, Owner-Freigabe): only a manual dispatch may name
 * slugs in ALLOW_NEW_CSV. Each must be one of the targets, at most
 * MAX_NEW_SLOTS per run, and ACTIVE + new must stay <= MAX_TOTAL
 * (EDGE_FUNCTIONS_OBSERVED_MAX). Everything else stays fail-closed.
 * NOTE (12.12.2026, Lauf #601): OBSERVED_MAX is a historic measurement, NOT the
 * Supabase plan limit. Org plan „free“ allows 100 functions per project
 * (supabase.com/docs/guides/functions/limits); with 191 live, every new slot
 * gets HTTP 402 function.max_count until the plan changes or < 100 remain.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function liveEntries(json) {
  if (Array.isArray(json)) return json;
  if (Array.isArray(json?.functions)) return json.functions;
  if (Array.isArray(json?.result)) return json.result;
  throw new Error('Invalid Supabase function-list response; expected an array of functions');
}

export const MAX_NEW_SLOTS = 2;

export function requireExistingActiveFunctions(targets, liveJson, options = {}) {
  const allowNew = options.allowNew ?? [];
  const maxTotal = options.maxTotal;
  if (!Array.isArray(targets) || !targets.every(x => typeof x === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(x))) {
    throw new Error('Invalid target list');
  }
  if (!Array.isArray(allowNew) || !allowNew.every(x => typeof x === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(x))) {
    throw new Error('Invalid new-slot list');
  }
  if (allowNew.length > MAX_NEW_SLOTS) {
    throw new Error('At most ' + MAX_NEW_SLOTS + ' new slots per run, got ' + allowNew.length);
  }
  for (const slug of allowNew) {
    if (!targets.includes(slug)) throw new Error('New slot ' + slug + ' is not among the deploy targets');
  }
  if (allowNew.length > 0 && !(Number.isInteger(maxTotal) && maxTotal > 0)) {
    throw new Error('New slots require a positive integer capacity limit');
  }
  const entries = liveEntries(liveJson);
  const live = new Map();
  for (const entry of entries) {
    if (!entry || typeof entry.slug !== 'string' || typeof entry.status !== 'string') {
      throw new Error('Incomplete live function inventory: cannot verify status and slug');
    }
    live.set(entry.slug, entry.status);
  }

  let newSlots = 0;
  for (const slug of targets) {
    const status = live.get(slug);
    if (status === undefined && allowNew.includes(slug)) {
      newSlots++;
      continue;
    }
    if (status !== 'ACTIVE') {
      throw new Error('Function ' + slug + ' is ' + (status || 'NOT_DEPLOYED') +
        '; new slot / inactive version requires separate capacity and production approval');
    }
  }
  if (newSlots > 0) {
    const active = [...live.values()].filter(s => s === 'ACTIVE').length;
    if (live.size + newSlots > maxTotal) {
      throw new Error('Capacity: ' + live.size + ' live (' + active + ' ACTIVE) + ' + newSlots +
        ' new > limit ' + maxTotal + '; free slots first');
    }
  }
  return targets.length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 4 && process.argv.length !== 6) {
      throw new Error('Usage: node scripts/ops/check-live-edge-scope.mjs TARGETS_TXT LIVE_JSON [ALLOW_NEW_CSV MAX_TOTAL]');
    }
    const targets = readFileSync(process.argv[2], 'utf8').split(/\r?\n/).filter(Boolean);
    const live = JSON.parse(readFileSync(process.argv[3], 'utf8'));
    const allowNew = process.argv.length === 6 ? process.argv[4].split(',').filter(Boolean) : [];
    const maxTotal = process.argv.length === 6 ? Number(process.argv[5]) : undefined;
    const checked = requireExistingActiveFunctions(targets, live, { allowNew, maxTotal });
    if (allowNew.length) process.stderr.write('[edge-preflight] approved new slot(s): ' + allowNew.join(', ') + '\n');
    const liveSlugs = new Set(liveEntries(live).map(e => e.slug));
    const fresh = allowNew.filter(slug => !liveSlugs.has(slug)).length;
    process.stderr.write('[edge-preflight] verified ' + checked + ' target(s): ' + (checked - fresh) +
      ' existing ACTIVE, ' + fresh + ' approved new slot(s) (not yet live; Supabase plan limit is checked only at deploy)\n');
  } catch (e) {
    process.stderr.write('[edge-preflight] BLOCKED: ' + (e instanceof Error ? e.message : String(e)) + '\n');
    process.exitCode = 1;
  }
}
