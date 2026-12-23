/**
 * Persistence layer (localStorage + optional Supabase REST real-time Pronos sync).
 * Zero login required for Stouf.
 */
import { APP_CONFIG } from "./config.js";
import { getDefaultWatchedState } from "./spoiler-engine.js";

const KEYS = {
  prefs: "adp_prefs_v1",
  watched: "adp_watched_v1",
  pronos: "adp_pronos_v1",
  player: "adp_player_v1",
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota / privacy mode errors
  }
}

export function loadPrefs() {
  return readJson(KEYS.prefs, {
    series: "f1",
    season: 2026,
    tab: "paddock",
  });
}

export function savePrefs(prefs) {
  writeJson(KEYS.prefs, prefs);
}

export function loadActivePlayer() {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = (params.get("player") || "").toLowerCase();
    if (APP_CONFIG.defaultPlayers.some((p) => p.id === fromUrl)) {
      localStorage.setItem(KEYS.player, fromUrl);
      return fromUrl;
    }
    const saved = (localStorage.getItem(KEYS.player) || "").toLowerCase();
    if (APP_CONFIG.defaultPlayers.some((p) => p.id === saved)) {
      return saved;
    }
  } catch {
    // Fallback
  }
  return APP_CONFIG.defaultPlayers[0].id;
}

export function saveActivePlayer(playerId) {
  try {
    localStorage.setItem(KEYS.player, playerId);
  } catch {
    // Ignore
  }
}

export function loadWatchedMap(series, season, rounds) {
  const all = readJson(KEYS.watched, {});
  const bucketKey = `${series}_${season}`;
  if (!all[bucketKey]) {
    all[bucketKey] = getDefaultWatchedState(series, season, rounds);
    writeJson(KEYS.watched, all);
  }
  return all[bucketKey];
}

export function saveWatchedMap(series, season, map) {
  const all = readJson(KEYS.watched, {});
  all[`${series}_${season}`] = map;
  writeJson(KEYS.watched, all);
}

export function resetWatchedDemo(series, season, rounds) {
  const fresh = getDefaultWatchedState(series, season, rounds);
  saveWatchedMap(series, season, fresh);
  return fresh;
}

export function loadLocalPronos(series, season) {
  const all = readJson(KEYS.pronos, {});
  const key = `${series}_${season}`;
  if (!all[key]) {
    all[key] = { stouf: {}, jacques: {} };
  }
  return all[key];
}

export function saveLocalPronos(series, season, pronosByPlayer) {
  const all = readJson(KEYS.pronos, {});
  all[`${series}_${season}`] = pronosByPlayer;
  writeJson(KEYS.pronos, all);
}

export function isSupabaseConfigured() {
  const sb = APP_CONFIG.supabase;
  return Boolean(sb && sb.url && sb.anonKey && sb.leagueCode);
}

function normalizeSupabaseUrl(url) {
  return String(url || "")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/rest\/v1$/i, "");
}

function buildSupabaseHeaders(anonKey, extra = {}) {
  const headers = { apikey: anonKey, ...extra };
  // Opaque sb_publishable_ keys are not JWTs and must not be sent as Bearer tokens
  if (anonKey && !anonKey.startsWith("sb_publishable_")) {
    headers.Authorization = `Bearer ${anonKey}`;
  }
  return headers;
}

export async function fetchSupabasePronos(series, season) {
  if (!isSupabaseConfigured()) return null;
  const { url, anonKey, leagueCode } = APP_CONFIG.supabase;
  const base = normalizeSupabaseUrl(url);
  const headers = buildSupabaseHeaders(anonKey);
  const prefix = `${base}/rest/v1/pronos?league_code=eq.${encodeURIComponent(leagueCode)}&series=eq.${encodeURIComponent(series)}&season=eq.${encodeURIComponent(String(season))}`;
  let resp = await fetch(`${prefix}&select=player,round,pole,sprint_winner,p1,p2,p3,updated_at`, { headers });
  if (resp.status === 400) {
    // Graceful fallback if remote table has not yet added sprint_winner
    resp = await fetch(`${prefix}&select=player,round,pole,p1,p2,p3,updated_at`, { headers });
  }
  if (!resp.ok) throw new Error(`Supabase HTTP ${resp.status}`);
  const rows = await resp.json();
  const merged = { stouf: {}, jacques: {} };
  for (const row of rows) {
    const p = String(row.player || "").toLowerCase();
    if (!merged[p]) merged[p] = {};
    merged[p][String(row.round)] = {
      pole: row.pole || "",
      sprint: row.sprint_winner || "",
      p1: row.p1 || "",
      p2: row.p2 || "",
      p3: row.p3 || "",
      updatedAt: row.updated_at || null,
    };
  }
  return merged;
}

export async function upsertSupabaseProno(series, season, player, round, pick) {
  if (!isSupabaseConfigured()) return false;
  const { url, anonKey, leagueCode } = APP_CONFIG.supabase;
  const base = normalizeSupabaseUrl(url);
  const headers = buildSupabaseHeaders(anonKey, {
    "Content-Type": "application/json",
    Prefer: "resolution=merge-duplicates",
  });
  const payload = {
    league_code: leagueCode,
    series,
    season: Number(season),
    player,
    round: Number(round),
    pole: pick.pole || null,
    sprint_winner: pick.sprint || null,
    p1: pick.p1 || null,
    p2: pick.p2 || null,
    p3: pick.p3 || null,
    updated_at: new Date().toISOString(),
  };
  let resp = await fetch(`${base}/rest/v1/pronos`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  if (resp.status === 400) {
    // Graceful fallback if remote table lacks sprint_winner
    delete payload.sprint_winner;
    resp = await fetch(`${base}/rest/v1/pronos`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
  }
  if (!resp.ok) throw new Error(`Supabase upsert HTTP ${resp.status}`);
  return true;
}
