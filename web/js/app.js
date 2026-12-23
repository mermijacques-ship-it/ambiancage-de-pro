import { renderDuelBars, renderProgressionChart } from "./charts.js";
import { APP_CONFIG } from "./config.js";
import {
  SESSION_LABELS,
  computeStandings,
  computeStats,
  countWatchedProgress,
  filterNewsAntiSpoiler,
  getNextUpcomingSession,
  getRoundSessionKeys,
  getUnwatchedAvailableRounds,
  isRoundFullyWatched,
  isSessionWatched,
  resolveTeamMeta,
  roundHasSprint,
  scorePronos,
} from "./spoiler-engine.js";
import {
  fetchSupabasePronos,
  isSupabaseConfigured,
  loadActivePlayer,
  loadLocalPronos,
  loadPrefs,
  loadWatchedMap,
  resetWatchedDemo,
  saveActivePlayer,
  saveLocalPronos,
  savePrefs,
  saveWatchedMap,
  upsertSupabaseProno,
} from "./storage.js";

const SVG = {
  check: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`,
  lock: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
  shieldOk: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>`,
  star: `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
  clock: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
  ext: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>`,
  eye: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
};

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function badgeInkColor(hex) {
  const clean = String(hex || "").replace("#", "");
  if (clean.length !== 6) return "#FFFFFF";
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(clean.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.26 ? "#0B0C10" : "#FFFFFF";
}

function renderNumBadge(number, color, size = "md") {
  const bg = color || "#334155";
  const fg = badgeInkColor(bg);
  const label = number ? `#${number}` : "—";
  return `<span class="num-badge ${size}" style="--badge-bg:${esc(bg)};--badge-fg:${fg}">${esc(label)}</span>`;
}

function driverTeamLabel(series, d) {
  return resolveTeamMeta(series, d).teamDisplay;
}

function driverTeamColor(series, d) {
  return resolveTeamMeta(series, d).teamColor;
}

function renderSprintTag(round) {
  return roundHasSprint(round) ? `<span class="sprint-pill">Sprint</span>` : "";
}

function formatParisFull(iso) {
  if (!iso) return "Horaire à confirmer";
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      timeZone: "Europe/Paris",
      weekday: "short",
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatRelativeFr(iso) {
  if (!iso) return "";
  const diffMs = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diffMs)) return "";
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return "À l'instant";
  if (mins < 60) return `Il y a ${mins} min`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `Il y a ${hrs}h`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `Il y a ${days}j`;
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" }).format(
    new Date(iso)
  );
}

function formatDelta(delta) {
  if (!delta) return "";
  if (delta > 0) return `<span class="pos-delta up">▲${delta}</span>`;
  return `<span class="pos-delta down">▼${Math.abs(delta)}</span>`;
}

function renderStars(exc) {
  if (!exc) return "";
  const cls = exc.rating >= 3.5 ? "stars" : "stars is-mid";
  return `<span class="${cls}" title="${esc(exc.label)}">${exc.rating.toFixed(1)} ${SVG.star}</span>`;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function shortDriverName(full) {
  const parts = String(full || "").trim().split(/\s+/);
  return parts.length > 1 ? parts[parts.length - 1] : full;
}

const prefs = loadPrefs();
const urlParams = new URLSearchParams(window.location.search);
if (["f1", "motogp"].includes(urlParams.get("series"))) prefs.series = urlParams.get("series");
if (["2026", "2027"].includes(urlParams.get("season"))) prefs.season = Number(urlParams.get("season"));
if (["paddock", "standings", "stats", "news", "pronos"].includes(urlParams.get("tab"))) prefs.tab = urlParams.get("tab");

const state = {
  series: prefs.series || "f1",
  season: Number(prefs.season) || 2026,
  tab: prefs.tab || "paddock",
  standingsSub: "drivers",
  statsSort: "points",
  expandedRound: null,
  expandedSprintRound: null,
  newsSource: "all",
  newsFoldOpen: false,
  revealedNewsIds: new Set(),
  player: loadActivePlayer(),
  pronoRound: null,
  datasets: {},
  news: { f1: [], motogp: [] },
  meta: null,
  syncMode: isSupabaseConfigured() ? "supabase" : "local",
  syncError: null,
};

let countdownTimer = null;
let toastTimer = null;

function showToast(msg) {
  const el = document.getElementById("appToast");
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2400);
}

async function fetchJson(path) {
  const r = await fetch(path, { cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status} sur ${path}`);
  return r.json();
}

async function ensureDataLoaded() {
  const keys = ["f1_2026", "f1_2027", "motogp_2026", "motogp_2027"];
  const missing = keys.filter((k) => !state.datasets[k]);
  if (missing.length) {
    const tasks = missing.map(async (k) => {
      state.datasets[k] = await fetchJson(`./data/${k}.json`);
    });
    if (!state.meta) {
      tasks.push(
        fetchJson(`./data/meta.json`).then((m) => {
          state.meta = m;
        })
      );
      tasks.push(
        fetchJson(`./data/news.json`)
          .then((n) => {
            state.news = n;
          })
          .catch(() => {
            state.news = { f1: [], motogp: [] };
          })
      );
    }
    await Promise.all(tasks);
  }
}

function currentDataset() {
  return state.datasets[`${state.series}_${state.season}`] || { rounds: [], roster: [] };
}

function currentNextYearDataset() {
  return state.datasets[`${state.series}_2027`] || { rounds: [] };
}

function currentWatched() {
  return loadWatchedMap(state.series, state.season, currentDataset().rounds);
}

function updateWatched(mutator) {
  const data = currentDataset();
  const map = { ...currentWatched() };
  mutator(map, data.rounds);
  saveWatchedMap(state.series, state.season, map);
  render();
}

function syncHeaderControls() {
  document.documentElement.setAttribute("data-series", state.series);
  document.querySelectorAll("[data-series-btn]").forEach((btn) => {
    const active = btn.dataset.seriesBtn === state.series;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
  document.querySelectorAll("[data-season-btn]").forEach((btn) => {
    const active = Number(btn.dataset.seasonBtn) === state.season;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
  document.querySelectorAll("[data-tab-btn]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tabBtn === state.tab);
  });

  const data = currentDataset();
  const watched = currentWatched();
  const progress = countWatchedProgress(data.rounds, watched);
  const newsFiltered = filterNewsAntiSpoiler(state.news[state.series] || [], state.series, data.rounds, watched);
  const seasonLabel = state.season === 2026 ? "Démo 2026" : "Saison 2027";

  const pill = document.getElementById("shieldStatusPill");
  if (pill) {
    if (progress.unwatchedAvailableRounds > 0) {
      pill.className = "status-chip is-shielded";
      pill.innerHTML = `<span class="status-dot"></span> ${seasonLabel} · ${progress.unwatchedAvailableRounds} GP protégé${progress.unwatchedAvailableRounds > 1 ? "s" : ""}`;
    } else {
      pill.className = "status-chip is-safe";
      pill.innerHTML = `<span class="status-dot"></span> ${seasonLabel} · 0 spoiler`;
    }
  }

  const newsBtn = document.querySelector('[data-tab-btn="news"]');
  if (newsBtn) {
    const oldBadge = newsBtn.querySelector(".nav-badge");
    if (oldBadge) oldBadge.remove();
    if (newsFiltered.lockedCount > 0) {
      const b = document.createElement("span");
      b.className = "nav-badge";
      b.textContent = String(newsFiltered.lockedCount);
      newsBtn.appendChild(b);
    }
  }
}

function renderSessionChips(round, watched) {
  const keys = getRoundSessionKeys(round);
  return keys
    .map((k) => {
      const isW = isSessionWatched(watched, round.round, k);
      const hasRes = Boolean(round.sessions[k]?.hasResults);
      return `<button type="button" class="sess-chip${isW ? " checked" : ""}${!hasRes ? " is-empty" : ""}" data-toggle-round="${round.round}" data-toggle-session="${k}" aria-pressed="${isW}">
        ${isW ? SVG.check : ""} ${esc(SESSION_LABELS[k] || k)}
      </button>`;
    })
    .join("");
}

function renderFrenchStrip(drivers, series) {
  const fr = drivers.filter((d) => {
    const nat = (d.nationality || "").toLowerCase();
    if (nat === "french" || nat === "fr" || nat === "fra" || nat === "france") return true;
    const n = (d.name || "").toLowerCase();
    return ["zarco", "quartararo"].some((t) => n.includes(t));
  });
  if (!fr.length) return "";
  return `
    <div class="french-strip">
      <div class="french-strip-lbl">Français</div>
      <div class="french-strip-row">
        ${fr
          .map(
            (f) => `<span class="french-pill">
              ${renderNumBadge(f.number, driverTeamColor(series, f), "sm")}
              <span>${esc(f.code)} · P${f.position} (${f.points})</span>
              <span class="sub">${esc(driverTeamLabel(series, f))}</span>
            </span>`
          )
          .join("")}
      </div>
    </div>`;
}

function renderPaddock(container) {
  const data = currentDataset();
  const watched = currentWatched();
  const progress = countWatchedProgress(data.rounds, watched);
  const unwatched = getUnwatchedAvailableRounds(data.rounds, watched);
  const standings = computeStandings(state.series, data.rounds, watched);

  const nextCurrent = getNextUpcomingSession(data.rounds);
  const nextUpcoming = nextCurrent || (state.season === 2026 ? getNextUpcomingSession(currentNextYearDataset().rounds) : null);

  const firstUnwatched = unwatched[0] || null;
  const heroHeading = standings.lastWatchedRound
    ? `Arrêté au ${esc(standings.lastWatchedRound.name)} (R${standings.lastWatchedRound.round})`
    : progress.availableRounds === 0
      ? `Saison ${state.season} prête au départ`
      : `Aucune séance encore cochée`;

  const heroBadge =
    progress.unwatchedAvailableRounds > 0
      ? `<span class="amber-pill">${progress.unwatchedAvailableRounds} GP protégé${progress.unwatchedAvailableRounds > 1 ? "s" : ""}</span>`
      : `<span class="status-chip is-safe" style="width:fit-content"><span class="status-dot"></span> Tout est débloqué · 0 spoiler</span>`;

  const unwatchedRowsHtml = unwatched.length
    ? `<div class="unwatched-list">
        ${unwatched
          .slice(0, 3)
          .map((r) => {
            const exc = r.excitement;
            const tags = (exc?.tags || []).map((t) => `<span class="neutral-tag">${esc(t)}</span>`).join("");
            return `<div class="unwatched-row">
              <div class="unwatched-row-top">
                <div>
                  <div class="round-label">R${r.round} · ${esc(r.name)} ${renderSprintTag(r)}</div>
                  <div class="round-sub">${esc(r.circuit || r.locality)}</div>
                </div>
                ${
                  exc
                    ? `<div class="excitement-inline">
                        ${renderStars(exc)}
                        <span class="excitement-text">${esc(exc.label)}</span>
                      </div>`
                    : ""
                }
              </div>
              ${tags ? `<div class="tags-row">${tags}</div>` : ""}
              <div class="session-chips">
                ${renderSessionChips(r, watched)}
              </div>
            </div>`;
          })
          .join("")}
      </div>`
    : progress.availableRounds === 0
      ? `<div class="empty-state-inline">Aucune séance disputée pour le moment. Dès le premier Grand Prix, le bouclier anti-spoiler et les coches apparaîtront ici automatiquement.</div>`
      : `<div class="empty-state-inline">Toutes les séances disponibles sont marquées vues. Classements, stats et actus sont entièrement débloqués.</div>`;

  const primaryCta = firstUnwatched
    ? `<button type="button" class="btn btn-cta-pill" data-mark-round-all="${firstUnwatched.round}">J'ai vu R${firstUnwatched.round} · Tout débloquer</button>`
    : "";

  const utilityBar = `
    <div class="utility-actions">
      <button type="button" class="btn btn-secondary btn-sm" id="openChecklistBtn">Calendrier (${progress.watchedRounds}/${progress.totalRounds})</button>
      ${
        state.season === 2026
          ? `<div class="utility-actions-group">
              <button type="button" class="btn btn-secondary btn-sm" id="resetDemoBtn">Réinitialiser</button>
              <button type="button" class="btn btn-secondary btn-sm" id="markAllWatchedBtn">Tout vu</button>
            </div>`
          : ""
      }
    </div>`;

  const top3 = standings.drivers.slice(0, 3);
  const top3Html = top3.length
    ? `<div class="top3-grid">
        ${top3
          .map(
            (d) => `<div class="top3-card">
              ${renderNumBadge(d.number, driverTeamColor(state.series, d), "md")}
              <div class="top3-code">${esc(d.code)}</div>
              <div class="top3-pts num">${d.points}</div>
              <div class="top3-team">${esc(driverTeamLabel(state.series, d))}</div>
            </div>`
          )
          .join("")}
      </div>`
    : `<div class="empty-state-inline">Coche une course ci-dessus pour afficher le Top 3 sans spoiler.</div>`;

  const leclercRow =
    state.series === "f1"
      ? standings.drivers.find((d) => d.name.toLowerCase().includes("leclerc"))
      : null;
  const focusStrip =
    state.series === "f1" && leclercRow
      ? `<div class="leclerc-strip">
          ${renderNumBadge(leclercRow.number || 16, "#E8002D", "sm")}
          <span>${esc(leclercRow.name)}</span>
          <span class="meta num">P${leclercRow.position} · ${leclercRow.points} pts</span>
        </div>`
      : state.series === "motogp" && standings.drivers.length
        ? renderFrenchStrip(standings.drivers, state.series)
        : "";

  const nextHtml = nextUpcoming
    ? `<section class="card countdown-card">
        <div class="card-head" style="margin-bottom:0">
          <div>
            <h2 class="card-title">Prochaine séance${!nextCurrent ? " (2027)" : ""}</h2>
            <p class="card-sub">${esc(nextUpcoming.roundName)} · ${esc(nextUpcoming.circuit)}</p>
          </div>
          <span class="neutral-tag">${SVG.clock} ${esc(nextUpcoming.sessionLabel)}</span>
        </div>
        <div class="countdown-main">
          <div>
            <div class="countdown-date">${formatParisFull(nextUpcoming.startUtc)}</div>
            <div class="countdown-note">Heure française${nextUpcoming.timesEstimated ? " (estimée)" : ""}</div>
          </div>
          <div class="countdown-clock" id="countdownClock" data-target-utc="${esc(nextUpcoming.startUtc)}">
            <div class="cd-unit"><span class="cd-num num" data-cd="d">--</span><span class="cd-lbl">j</span></div>
            <div class="cd-unit"><span class="cd-num num" data-cd="h">--</span><span class="cd-lbl">h</span></div>
            <div class="cd-unit"><span class="cd-num num" data-cd="m">--</span><span class="cd-lbl">min</span></div>
            <div class="cd-unit"><span class="cd-num num" data-cd="s">--</span><span class="cd-lbl">s</span></div>
          </div>
        </div>
      </section>`
    : "";

  container.innerHTML = `
    <section class="hero-checkin">
      <div>
        <div class="hero-eyebrow">Check-in anti-spoiler</div>
        <h2 class="hero-title">${heroHeading}</h2>
        ${heroBadge}
      </div>
      ${unwatchedRowsHtml}
      ${primaryCta}
    </section>

    ${utilityBar}

    <div class="section-heading">
      <h3>Top 3 provisoire${standings.lastWatchedRound ? ` (R${standings.lastWatchedRound.round})` : ""}</h3>
      <button type="button" class="btn btn-secondary btn-sm" data-goto-tab="standings">Tout voir</button>
    </div>
    ${top3Html}
    ${focusStrip}

    ${nextHtml}

    <div class="footer-links">
      <a href="./widget.html">Vue Widget Android</a>
      <span>·</span>
      <a href="./carte-noel.html">Carte de Noël &amp; QR Code</a>
      <span>·</span>
      <span>Maj : ${state.meta?.updatedUtc ? esc(formatRelativeFr(state.meta.updatedUtc)) : "locale"}</span>
    </div>
  `;

  container.querySelector("#openChecklistBtn")?.addEventListener("click", openChecklistDialog);
  container.querySelector("#resetDemoBtn")?.addEventListener("click", () => {
    resetWatchedDemo(state.series, state.season, data.rounds);
    showToast("Démo 2026 réinitialisée (3 derniers GP protégés)");
    render();
  });
  container.querySelector("#markAllWatchedBtn")?.addEventListener("click", () => {
    updateWatched((map, rounds) => {
      for (const r of rounds) {
        map[String(r.round)] = {};
        for (const k of getRoundSessionKeys(r)) map[String(r.round)][k] = true;
      }
    });
    showToast("Toutes les séances sont marquées vues");
  });
  bindSessionToggleButtons(container);
  container.querySelectorAll("[data-goto-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.gotoTab));
  });

  startCountdownTick();
}

function startCountdownTick() {
  clearInterval(countdownTimer);
  const el = document.getElementById("countdownClock");
  if (!el) return;
  const targetMs = Date.parse(el.dataset.targetUtc);
  function tick() {
    const diff = Math.max(0, targetMs - Date.now());
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    const set = (k, v) => {
      const node = el.querySelector(`[data-cd="${k}"]`);
      if (node) node.textContent = k === "d" ? String(v) : String(v).padStart(2, "0");
    };
    set("d", d);
    set("h", h);
    set("m", m);
    set("s", s);
  }
  tick();
  countdownTimer = setInterval(tick, 1000);
}

function bindSessionToggleButtons(root, onAfterChange = null) {
  root.querySelectorAll("[data-toggle-round]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const rnd = btn.dataset.toggleRound;
      const sess = btn.dataset.toggleSession;
      updateWatched((map) => {
        if (!map[rnd]) map[rnd] = {};
        map[rnd][sess] = !map[rnd][sess];
      });
      if (onAfterChange) onAfterChange();
    });
  });
  root.querySelectorAll("[data-mark-round-all]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const rndNum = Number(btn.dataset.markRoundAll);
      updateWatched((map, rounds) => {
        const target = rounds.find((r) => r.round === rndNum);
        if (!target) return;
        map[String(rndNum)] = {};
        for (const k of getRoundSessionKeys(target)) map[String(rndNum)][k] = true;
      });
      showToast(`Manche R${rndNum} débloquée`);
      if (onAfterChange) onAfterChange();
    });
  });
}

function openChecklistDialog() {
  const dlg = document.getElementById("checklistDialog");
  const body = document.getElementById("checklistBody");
  if (!dlg || !body) return;
  const data = currentDataset();
  const watched = currentWatched();

  body.innerHTML = data.rounds
    .map((r) => {
      const full = isRoundFullyWatched(r, watched);
      const hasAnyRes = getRoundSessionKeys(r).some((k) => r.sessions[k]?.hasResults);
      return `
        <div class="checklist-row${full ? " is-watched" : ""}">
          <div class="unwatched-row-top">
            <div>
              <div class="round-label">R${r.round} · ${esc(r.name)} ${renderSprintTag(r)}</div>
              <div class="round-sub">${esc(r.dateEnd || r.dateStart)} · ${esc(r.circuit)}</div>
            </div>
            ${r.excitement ? renderStars(r.excitement) : ""}
          </div>
          <div class="session-chips">
            ${renderSessionChips(r, watched)}
            ${hasAnyRes && !full ? `<button type="button" class="btn btn-safe btn-sm" style="margin-left:auto" data-mark-round-all="${r.round}">Tout vu</button>` : ""}
          </div>
        </div>`;
    })
    .join("");

  bindSessionToggleButtons(body, () => {
    if (dlg.open) openChecklistDialog();
  });

  if (!dlg.open) dlg.showModal();
}

function renderLeaderCard(leader, series) {
  const color = driverTeamColor(series, leader);
  const teamText = driverTeamLabel(series, leader);
  return `
    <div class="leader-card" style="--leader-color:${esc(color)}">
      <div>
        <div class="leader-rank num">${pad2(leader.position)}</div>
        <div class="leader-name">${esc(leader.name)}</div>
        <div class="leader-team">${esc(teamText)}</div>
        <div class="leader-pts num">${leader.points}<span>PTS</span></div>
      </div>
      <div class="leader-num-graphic" aria-hidden="true">
        <svg class="leader-crest-bg" viewBox="0 0 120 96" fill="none">
          <path d="M22 10 L56 48 L22 86" stroke="${esc(color)}" stroke-width="2" opacity="0.55"/>
          <path d="M44 6 L82 48 L44 90" stroke="${esc(color)}" stroke-width="2.5" opacity="0.35"/>
          <path d="M68 12 L100 48 L68 84" stroke="${esc(color)}" stroke-width="1.5" opacity="0.25"/>
        </svg>
        <div class="leader-big-num num"><span class="hash">#</span>${esc(leader.number || leader.code)}</div>
      </div>
    </div>`;
}

function renderStandings(container) {
  const data = currentDataset();
  const watched = currentWatched();
  const standings = computeStandings(state.series, data.rounds, watched);
  const progress = countWatchedProgress(data.rounds, watched);
  const hasAnySprint = data.rounds.some((r) => roundHasSprint(r));

  const subTabs = `
    <div class="sub-tabs" role="tablist">
      <button type="button" class="sub-tab${state.standingsSub === "drivers" ? " active" : ""}" data-st-sub="drivers">Pilotes</button>
      <button type="button" class="sub-tab${state.standingsSub === "constructors" ? " active" : ""}" data-st-sub="constructors">${state.series === "f1" ? "Écuries" : "Constructeurs"}</button>
      <button type="button" class="sub-tab${state.standingsSub === "rounds" ? " active" : ""}" data-st-sub="rounds">GP</button>
    </div>
  `;

  const statusLine = standings.lastWatchedRound
    ? `<div class="inline-status${progress.unwatchedAvailableRounds > 0 ? " is-shielded" : ""}"><span class="dot"></span> Arrêté à R${standings.lastWatchedRound.round} · ${progress.unwatchedAvailableRounds > 0 ? `${progress.unwatchedAvailableRounds} GP protégé${progress.unwatchedAvailableRounds > 1 ? "s" : ""}` : "0 spoiler"}</div>`
    : `<div class="inline-status is-shielded"><span class="dot"></span> En attente de la première séance vue</div>`;

  let bodyHtml = "";
  if (state.standingsSub === "drivers") {
    if (!standings.drivers.length) {
      bodyHtml = `<div class="empty-state-inline">Aucune course cochée comme vue. Coche des séances dans l'Accueil pour calculer le classement.</div>`;
    } else {
      const [leader, ...rest] = standings.drivers;
      const rowsHtml = rest
        .map((d) => {
          const isLec = state.series === "f1" && d.name.toLowerCase().includes("leclerc");
          const teamColor = driverTeamColor(state.series, d);
          const teamLabel = driverTeamLabel(state.series, d);
          const sprintTxt = d.sprints > 0 ? ` · ${d.sprints}S` : "";
          return `<div class="standing-row${isLec ? " is-leclerc" : ""}">
            <div class="standing-pos num"><span>${pad2(d.position)}</span>${formatDelta(d.deltaPos)}</div>
            ${renderNumBadge(d.number, teamColor, "md")}
            <div class="standing-info">
              <div class="standing-name"><span class="name-txt">${esc(d.name)}</span>${isLec ? `<span class="lec-tag">#16</span>` : ""}</div>
              <div class="standing-team">${esc(teamLabel)}</div>
            </div>
            <div class="standing-right">
              <div class="standing-pts num">${d.points}<span>PTS</span></div>
              <div class="standing-micro num">${d.wins}V · ${d.podiums}P${sprintTxt}</div>
            </div>
          </div>`;
        })
        .join("");

      const frStrip = state.series === "motogp" ? renderFrenchStrip(standings.drivers, state.series) : "";
      bodyHtml = `
        ${renderLeaderCard(leader, state.series)}
        <div class="standings-list">${rowsHtml}</div>
        ${frStrip}
      `;
    }
  } else if (state.standingsSub === "constructors") {
    const ruleNote =
      state.series === "motogp"
        ? `<p class="card-sub" style="margin:-4px 0 4px">Règle MotoGP : seul le meilleur pilote de chaque constructeur marque par séance (Sprint et Course). Les équipes satellites apparaissent dans le classement Pilotes.</p>`
        : `<p class="card-sub" style="margin:-4px 0 4px">Règle F1 : cumul des points des deux pilotes de chaque écurie${hasAnySprint ? " (Course + Sprint)" : ""}.</p>`;
    bodyHtml = standings.constructors.length
      ? `${ruleNote}
        <div class="standings-list">
          ${standings.constructors
            .map((c) => {
              const parentColor = c.constructorColor || c.teamColor;
              const sprTxt = c.sprints > 0 ? ` · ${c.sprints}S` : "";
              return `<div class="standing-row ctor-row">
                <div class="standing-pos num"><span>${pad2(c.position)}</span>${formatDelta(c.deltaPos)}</div>
                <span class="ctor-swatch" style="background:${esc(parentColor)}"></span>
                <div class="standing-info">
                  <div class="standing-name"><span class="name-txt">${esc(c.constructor)}</span></div>
                  <div class="standing-team num">${c.wins} victoire${c.wins > 1 ? "s" : ""} · ${c.podiums} podium${c.podiums > 1 ? "s" : ""} · ${c.poles} pole${c.poles > 1 ? "s" : ""}</div>
                </div>
                <div class="standing-right">
                  <div class="standing-pts num">${c.points}<span>PTS</span></div>
                  <div class="standing-micro num">${c.gapToLeader === 0 ? "Leader" : c.gapToLeader}${sprTxt}</div>
                </div>
              </div>`;
            })
            .join("")}
        </div>`
      : `<div class="empty-state-inline">Aucun constructeur classé pour les séances vues.</div>`;
  } else {
    const ordered = [...data.rounds].sort((a, b) => b.round - a.round);
    bodyHtml = ordered
      .map((r) => {
        const hasSprint = roundHasSprint(r);
        const hasAnyRes = getRoundSessionKeys(r).some((k) => r.sessions[k]?.hasResults);
        if (!hasAnyRes) {
          return `<div class="round-card">
            <div class="round-card-head">
              <div>
                <div class="round-label">R${r.round} · ${esc(r.name)} ${renderSprintTag(r)}</div>
                <div class="round-sub">${esc(r.dateEnd || r.dateStart)} · ${esc(r.circuit)}</div>
              </div>
              <span class="neutral-tag">À venir</span>
            </div>
          </div>`;
        }

        const qWatched = isSessionWatched(watched, r.round, "qualif");
        const sWatched = hasSprint && isSessionWatched(watched, r.round, "sprint");
        const rWatched = isSessionWatched(watched, r.round, "race");
        const anyWatched = qWatched || sWatched || rWatched;

        const qualPole = qWatched ? r.sessions.qualif?.results?.find((x) => x.position === 1) : null;
        const sprRows = hasSprint && sWatched ? r.sessions.sprint?.results || [] : [];
        const sprHasRes = hasSprint && Boolean(r.sessions.sprint?.hasResults);
        const raceRows = rWatched ? r.sessions.race?.results || [] : [];
        const raceHasRes = Boolean(r.sessions.race?.hasResults);
        const isRaceExpanded = state.expandedRound === r.round;
        const isSprintExpanded = state.expandedSprintRound === r.round;

        const podiumGrid = (rows, showGap = true) => `
          <div class="podium-grid">
            ${rows
              .slice(0, 3)
              .map(
                (p) => `<div class="podium-slot">
                  <div class="podium-slot-top">
                    <span class="podium-pos">P${p.position}</span>
                    ${renderNumBadge(p.number, driverTeamColor(state.series, p), "sm")}
                  </div>
                  <div class="podium-name">${esc(shortDriverName(p.name))}</div>
                  <div class="podium-gap num">${showGap ? esc(p.gap || `${p.points} pts`) : `${p.points} pts`}</div>
                </div>`
              )
              .join("")}
          </div>`;

        const poleBlock = qualPole
          ? `<div class="round-sub" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <span>Pole :</span>
              ${renderNumBadge(qualPole.number, driverTeamColor(state.series, qualPole), "sm")}
              <strong style="color:var(--text-primary)">${esc(shortDriverName(qualPole.name))}</strong>
              <span class="num">${esc(qualPole.bestTime || "")}</span>
            </div>`
          : "";

        const sprintBlock = hasSprint
          ? sWatched && sprRows.length
            ? `<div>
                <div class="sub-block-label">
                  <span>Podium Sprint</span>
                  <button type="button" class="btn btn-secondary btn-sm" data-expand-sprint="${r.round}">${isSprintExpanded ? "Masquer" : "Top 8 Sprint"}</button>
                </div>
                ${podiumGrid(sprRows, false)}
                ${
                  isSprintExpanded
                    ? `<div class="table-wrap" style="margin-top:8px"><table class="data-table">
                        <thead><tr><th>Pos</th><th>Pilote</th><th class="r">Pts</th><th class="r">Écart</th></tr></thead>
                        <tbody>
                          ${sprRows
                            .slice(0, 8)
                            .map(
                              (row) => `<tr>
                                <td class="num"><strong>${row.position ?? "NC"}</strong></td>
                                <td><div class="driver-cell">${renderNumBadge(row.number, driverTeamColor(state.series, row), "sm")}<div><div class="driver-name">${esc(row.name)}</div><div class="driver-team">${esc(driverTeamLabel(state.series, row))}</div></div></div></td>
                                <td class="r num pts-cell">${row.points}</td>
                                <td class="r num">${esc(row.dnf ? "Abandon" : row.gap || "")}</td>
                              </tr>`
                            )
                            .join("")}
                        </tbody>
                      </table></div>`
                    : ""
                }
              </div>`
            : sprHasRes
              ? `<div class="shield-inline-msg">${SVG.lock} Sprint masquée — <button type="button" class="btn btn-safe btn-sm" data-toggle-round="${r.round}" data-toggle-session="sprint">Débloquer la Sprint</button></div>`
              : ""
          : "";

        const raceBlock =
          rWatched && raceRows.length
            ? `<div>
                <div class="sub-block-label">
                  <span>Podium Course</span>
                  <button type="button" class="btn btn-secondary btn-sm" data-expand-round="${r.round}">${isRaceExpanded ? "Masquer" : "Top 10 Course"}</button>
                </div>
                ${podiumGrid(raceRows, true)}
                ${
                  isRaceExpanded
                    ? `<div class="table-wrap" style="margin-top:8px"><table class="data-table">
                        <thead><tr><th>Pos</th><th>Pilote</th><th class="r">Grille</th><th class="r">Pts</th><th class="r">Écart</th></tr></thead>
                        <tbody>
                          ${raceRows
                            .slice(0, 10)
                            .map(
                              (row) => `<tr>
                                <td class="num"><strong>${row.position ?? "NC"}</strong></td>
                                <td><div class="driver-cell">${renderNumBadge(row.number, driverTeamColor(state.series, row), "sm")}<div><div class="driver-name">${esc(row.name)}</div><div class="driver-team">${esc(driverTeamLabel(state.series, row))}</div></div></div></td>
                                <td class="r num">${row.grid || "—"}</td>
                                <td class="r num pts-cell">${row.points}</td>
                                <td class="r num">${esc(row.dnf ? "Abandon" : row.gap || "")}</td>
                              </tr>`
                            )
                            .join("")}
                        </tbody>
                      </table></div>`
                    : ""
                }
              </div>`
            : raceHasRes
              ? `<div class="shield-inline-msg">${SVG.lock} Course masquée — <button type="button" class="btn btn-safe btn-sm" data-toggle-round="${r.round}" data-toggle-session="race">Débloquer la Course</button></div>`
              : "";

        return `<div class="round-card${!anyWatched ? " is-shielded" : ""}">
          <div class="round-card-head">
            <div>
              <div class="round-label">R${r.round} · ${esc(r.name)} ${renderSprintTag(r)}</div>
              <div class="round-sub">${esc(r.circuit)}</div>
            </div>
            ${r.excitement ? renderStars(r.excitement) : ""}
          </div>
          ${!anyWatched && r.excitement ? `<div class="round-sub">${esc(r.excitement.label)} · Résultats protégés.</div>` : ""}
          <div class="session-chips">
            ${renderSessionChips(r, watched)}
            ${!isRoundFullyWatched(r, watched) ? `<button type="button" class="btn btn-safe btn-sm" style="margin-left:auto" data-mark-round-all="${r.round}">Tout vu</button>` : ""}
          </div>
          ${poleBlock}
          ${sprintBlock}
          ${raceBlock}
        </div>`;
      })
      .join("");
  }

  container.innerHTML = `
    <div class="page-head">
      <h2 class="page-title">Classements</h2>
      <span class="page-meta num">${standings.watchedRoundsCount}/${data.rounds.length} GP vus</span>
    </div>
    ${subTabs}
    ${statusLine}
    ${bodyHtml}
  `;

  container.querySelectorAll("[data-st-sub]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.standingsSub = btn.dataset.stSub;
      render();
    });
  });
  container.querySelectorAll("[data-expand-round]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const r = Number(btn.dataset.expandRound);
      state.expandedRound = state.expandedRound === r ? null : r;
      render();
    });
  });
  container.querySelectorAll("[data-expand-sprint]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const r = Number(btn.dataset.expandSprint);
      state.expandedSprintRound = state.expandedSprintRound === r ? null : r;
      render();
    });
  });
  bindSessionToggleButtons(container);
}

function renderStats(container) {
  const data = currentDataset();
  const watched = currentWatched();
  const stats = computeStats(state.series, data.rounds, watched);

  const leftHighlight =
    state.series === "f1" && stats.leclercSpotlight
      ? `<div class="spotlight-velvet">
          <span class="spotlight-watermark num" aria-hidden="true">16</span>
          <div class="spotlight-eyebrow">#16 Leclerc · P${stats.leclercSpotlight.position}</div>
          <div class="spotlight-stats-grid">
            <div class="sp-stat"><div class="val num">${stats.leclercSpotlight.wins}</div><div class="lbl">Victoire${stats.leclercSpotlight.wins > 1 ? "s" : ""}</div></div>
            <div class="sp-stat"><div class="val num">${stats.leclercSpotlight.podiums}</div><div class="lbl">Podium${stats.leclercSpotlight.podiums > 1 ? "s" : ""}</div></div>
            <div class="sp-stat"><div class="val num">${stats.leclercSpotlight.fastestLaps}</div><div class="lbl">MT</div></div>
            <div class="sp-stat"><div class="val num">${stats.leclercSpotlight.avgFinish ? `P${stats.leclercSpotlight.avgFinish}` : "—"}</div><div class="lbl">Moyenne</div></div>
          </div>
        </div>`
      : stats.frenchFocus.length
        ? `<div class="french-stats-card">
            <div class="card-title">Pilotes français</div>
            ${stats.frenchFocus
              .map(
                (f) => `<div class="french-rider-item">
                  ${renderNumBadge(f.number, driverTeamColor(state.series, f), "sm")}
                  <div style="min-width:0;flex:1">
                    <div class="driver-name" style="font-size:0.84rem">${esc(f.name)}</div>
                    <div class="driver-team">${esc(driverTeamLabel(state.series, f))}</div>
                  </div>
                  <div class="num" style="text-align:right">
                    <strong>${f.points}</strong>
                    <div class="driver-team">P${f.position}</div>
                  </div>
                </div>`
              )
              .join("")}
          </div>`
        : `<div class="bilan-card">
            <div class="card-title">Progression</div>
            <div class="bilan-row"><span class="bilan-val num">${stats.watchedRoundsCount}</span><span class="bilan-lbl">/ ${stats.totalRounds} GP vus</span></div>
          </div>`;

  const bilanRows = [
    `<div class="bilan-row"><span class="bilan-val num">${stats.kpis.distinctWinners}</span><span class="bilan-lbl">Vainqueurs</span></div>`,
    `<div class="bilan-row"><span class="bilan-val num">${stats.kpis.distinctPoleSitters}</span><span class="bilan-lbl">Polemen</span></div>`,
    stats.hasAnySprint
      ? `<div class="bilan-row"><span class="bilan-val num">${stats.kpis.totalSprintsWatched}</span><span class="bilan-lbl">Sprints vus</span></div>`
      : "",
    `<div class="bilan-row"><span class="bilan-val num">${stats.kpis.totalDnfs}</span><span class="bilan-lbl">Abandons</span></div>`,
  ]
    .filter(Boolean)
    .join("");

  const f1Extras =
    state.series === "f1" && stats.teammateDuels.length
      ? `<section class="card">
          <div class="card-head" style="margin-bottom:6px">
            <div>
              <h3 class="card-title">Duels coéquipiers</h3>
              <p class="card-sub">Confrontations directes sur les séances vues</p>
            </div>
          </div>
          <div class="duel-list">${renderDuelBars(stats.teammateDuels)}</div>
        </section>
        <section class="card card-tight">
          <div class="card-head" style="padding:4px 4px 0">
            <div>
              <h3 class="card-title">Plus belles remontées</h3>
              <p class="card-sub">Places gagnées entre la grille et l'arrivée</p>
            </div>
          </div>
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Pilote</th><th>GP</th><th class="c">Grille → Arr.</th><th class="r">Gain</th></tr></thead>
            <tbody>
              ${stats.biggestOvertakes
                .map(
                  (o) => `<tr>
                    <td><div class="driver-cell">${renderNumBadge(o.number, driverTeamColor(state.series, o), "sm")}<strong>${esc(shortDriverName(o.name))}</strong></div></td>
                    <td>R${o.round} · ${esc(o.roundName.replace(/^GP (d'|de |du |des )/, ""))}</td>
                    <td class="c num">P${o.grid} → P${o.finish}</td>
                    <td class="r num" style="color:var(--safe);font-weight:800">+${o.gained}</td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table></div>
        </section>`
      : "";

  const sortCol = state.statsSort;
  const sortedDrivers = [...stats.standings.drivers].sort((a, b) => {
    if (sortCol === "avgFinish") return (a.avgFinish ?? 99) - (b.avgFinish ?? 99);
    return (b[sortCol] ?? 0) - (a[sortCol] ?? 0) || b.points - a.points;
  });

  const sortBtn = (col, lbl) =>
    `<button type="button" class="btn-ghost${sortCol === col ? " is-sorted" : ""}" data-sort="${col}">${lbl}</button>`;

  const fullTable = sortedDrivers.length
    ? `<section class="card card-tight">
        <div class="card-head" style="padding:4px 4px 0">
          <div>
            <h3 class="card-title">Tableau détaillé</h3>
            <p class="card-sub">Touche un en-tête pour trier</p>
          </div>
        </div>
        <div class="table-wrap"><table class="data-table">
          <thead>
            <tr>
              <th>Pilote</th>
              <th class="r">${sortBtn("points", "Pts")}</th>
              <th class="r">${sortBtn("wins", "V")}</th>
              <th class="r">${sortBtn("podiums", "Pod")}</th>
              <th class="r">${sortBtn("poles", "PP")}</th>
              ${stats.hasAnySprint ? `<th class="r">${sortBtn("sprints", "Spr")}</th>` : ""}
              <th class="r">${sortBtn("fastestLaps", "MT")}</th>
              <th class="r">${sortBtn("dnfs", "Abd")}</th>
              <th class="r">${sortBtn("avgFinish", "Moy")}</th>
            </tr>
          </thead>
          <tbody>
            ${sortedDrivers
              .map(
                (d) => `<tr class="${state.series === "f1" && d.name.toLowerCase().includes("leclerc") ? "is-leclerc" : ""}">
                  <td><div class="driver-cell">${renderNumBadge(d.number, driverTeamColor(state.series, d), "sm")}<div><div class="driver-name">${esc(d.name)}</div><div class="driver-team">${esc(driverTeamLabel(state.series, d))}</div></div></div></td>
                  <td class="r num pts-cell">${d.points}</td>
                  <td class="r num">${d.wins}</td>
                  <td class="r num">${d.podiums}</td>
                  <td class="r num">${d.poles}</td>
                  ${stats.hasAnySprint ? `<td class="r num">${d.sprints}</td>` : ""}
                  <td class="r num">${d.fastestLaps}</td>
                  <td class="r num">${d.dnfs}</td>
                  <td class="r num">${d.avgFinish ?? "—"}</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table></div>
      </section>`
    : "";

  container.innerHTML = `
    <div class="page-head">
      <h2 class="page-title">Statistiques</h2>
      <span class="page-meta num">${stats.watchedRoundsCount}/${stats.totalRounds} GP vus</span>
    </div>
    <p class="card-sub" style="margin:-10px 0 2px">Calculées uniquement sur les séances cochées${stats.lastRoundName ? ` (jusqu'à ${esc(stats.lastRoundName)})` : ""} · Anti-spoiler</p>

    <section class="card">
      <div class="card-head">
        <div>
          <h3 class="card-title">Évolution des points</h3>
          <p class="card-sub">Touche une légende pour isoler · Glisse sur la courbe pour les détails</p>
        </div>
      </div>
      <div id="progressionChartBox"></div>
    </section>

    <div class="stats-highlight-grid">
      ${leftHighlight}
      <div class="bilan-card">
        <div class="card-title">Bilan${stats.watchedRoundsCount ? ` R1–R${stats.watchedRoundsCount}` : ""}</div>
        ${bilanRows}
      </div>
    </div>

    ${f1Extras}
    ${fullTable}
  `;

  renderProgressionChart(container.querySelector("#progressionChartBox"), stats.progression);
  container.querySelectorAll("[data-sort]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.statsSort = btn.dataset.sort;
      render();
    });
  });
}

function renderNews(container) {
  const data = currentDataset();
  const watched = currentWatched();
  const rawItems = state.news[state.series] || [];
  const filtered = filterNewsAntiSpoiler(rawItems, state.series, data.rounds, watched);

  const sources = ["all", ...new Set(rawItems.map((x) => x.source).filter(Boolean))];
  if (!sources.includes(state.newsSource)) state.newsSource = "all";

  const maskedItems = filtered.items.filter((i) => i.locked && !state.revealedNewsIds.has(i.id));
  const visibleItems = filtered.items.filter(
    (i) => (!i.locked || state.revealedNewsIds.has(i.id)) && (state.newsSource === "all" || i.source === state.newsSource)
  );

  // A3 Option 6.2 — Compact folded anti-spoiler banner (zero photo thumbnails)
  const foldBar =
    maskedItems.length > 0
      ? `<div class="spoiler-fold-wrap">
          <button type="button" class="spoiler-fold-bar" id="toggleNewsFoldBtn" aria-expanded="${state.newsFoldOpen}">
            <span class="spoiler-fold-left">${SVG.lock} <span>${maskedItems.length} article${maskedItems.length > 1 ? "s" : ""} masqué${maskedItems.length > 1 ? "s" : ""} · ${esc(filtered.cutoffInfo.blockingRoundName)} (${esc(filtered.cutoffInfo.blockingSessionLabel)}) non vu</span></span>
            <span class="spoiler-fold-action">${state.newsFoldOpen ? "Masquer ▴" : "Afficher ▾"}</span>
          </button>
          ${
            state.newsFoldOpen
              ? `<div class="spoiler-fold-drawer">
                  ${maskedItems
                    .map(
                      (item) => `<div class="masked-item">
                        <div class="masked-item-meta">
                          <span class="masked-item-title">${SVG.lock} Article protégé</span>
                          <span>${esc(item.source)} · ${esc(formatRelativeFr(item.publishedUtc))}</span>
                        </div>
                        <button type="button" class="btn btn-secondary btn-sm" data-reveal-news="${esc(item.id)}">${SVG.eye} Révéler</button>
                      </div>`
                    )
                    .join("")}
                </div>`
              : ""
          }
        </div>`
      : `<div class="spoiler-fold-wrap is-safe">
          <div class="spoiler-fold-bar">
            <span class="spoiler-fold-left">${SVG.shieldOk} <span>Bouclier levé — Toutes les actus ${state.series === "f1" ? "F1" : "MotoGP"} sont débloquées.</span></span>
          </div>
        </div>`;

  const pillsHtml = `<div class="source-pills" role="group" aria-label="Filtrer par source">
    ${sources
      .map(
        (src) => `<button type="button" class="source-pill${state.newsSource === src ? " active" : ""}" data-news-source="${esc(src)}">${src === "all" ? "Toutes" : esc(src)}</button>`
      )
      .join("")}
  </div>`;

  const feedHtml = visibleItems.length
    ? `<div class="news-editorial-list">
        ${visibleItems
          .map(
            (item) => `<article class="news-row">
              <div class="news-row-meta">
                <span class="src-dot"></span>
                <span>${esc(item.source)}</span>
                <span>·</span>
                <span>${esc(formatRelativeFr(item.publishedUtc))}</span>
              </div>
              <h3 class="news-row-title">
                <a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.title)} ${SVG.ext}</a>
              </h3>
              ${item.summary ? `<p class="news-row-deck">${esc(item.summary)}</p>` : ""}
            </article>`
          )
          .join("")}
      </div>`
    : `<div class="empty-state-inline">${rawItems.length ? "Aucun article sans spoiler pour cette source." : "Aucune actualité disponible pour le moment."}</div>`;

  container.innerHTML = `
    <div class="page-head">
      <h2 class="page-title">Actus</h2>
      <span class="page-meta">${rawItems.length} articles FR</span>
    </div>
    ${foldBar}
    ${pillsHtml}
    ${feedHtml}
  `;

  container.querySelector("#toggleNewsFoldBtn")?.addEventListener("click", () => {
    state.newsFoldOpen = !state.newsFoldOpen;
    render();
  });
  container.querySelectorAll("[data-news-source]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.newsSource = btn.dataset.newsSource;
      render();
    });
  });
  container.querySelectorAll("[data-reveal-news]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.revealedNewsIds.add(btn.dataset.revealNews);
      render();
    });
  });
}

function getPronosRoster() {
  const data = currentDataset();
  if (data.roster && data.roster.length) return data.roster;
  return state.datasets[`${state.series}_2026`]?.roster || [];
}

function renderPronos(container) {
  const data = currentDataset();
  const watched = currentWatched();
  const pronos = loadLocalPronos(state.series, state.season);
  const scoreRes = scorePronos(data.rounds, watched, pronos);
  const roster = getPronosRoster();
  const rosterById = new Map(roster.map((d) => [d.driverId, d]));

  if (!state.pronoRound || !data.rounds.some((r) => r.round === state.pronoRound)) {
    const firstUnwatched = data.rounds.find((r) => !isSessionWatched(watched, r.round, "race"));
    state.pronoRound = firstUnwatched ? firstUnwatched.round : data.rounds[0]?.round || 1;
  }

  const selectedRound = data.rounds.find((r) => r.round === state.pronoRound) || null;
  const hasSprint = roundHasSprint(selectedRound);
  const activePick = pronos?.[state.player]?.[String(state.pronoRound)] || {
    pole: "",
    sprint: "",
    p1: "",
    p2: "",
    p3: "",
  };

  const driverOptions = (selected) =>
    `<option value="">— Choisir —</option>` +
    roster
      .map(
        (d) =>
          `<option value="${esc(d.driverId)}"${d.driverId === selected ? " selected" : ""}>${d.number ? `#${d.number} ` : ""}${esc(d.name)} (${esc(driverTeamLabel(state.series, d))})</option>`
      )
      .join("");

  const slotHtml = (id, label, selectedId, extraClass = "") => {
    const chosen = rosterById.get(selectedId);
    const preview = chosen
      ? renderNumBadge(chosen.number, driverTeamColor(state.series, chosen), "sm")
      : `<span class="num-badge sm" style="--badge-bg:#252b3b;--badge-fg:#7d879d">—</span>`;
    return `<div class="prono-slot-box ${extraClass}">
      <div class="prono-slot-head">
        <label for="${id}">${label}</label>
        <span data-preview-for="${id}">${preview}</span>
      </div>
      <div class="prono-slot-select-row">
        <select id="${id}">${driverOptions(selectedId)}</select>
      </div>
    </div>`;
  };

  const syncBadge =
    state.syncMode === "supabase"
      ? `<button type="button" class="status-chip is-safe" id="syncPronosBtn" title="Actualiser les pronos"><span class="status-dot"></span> Synchro auto</button>`
      : `<span class="page-meta">Stockage local</span>`;

  const scoreCards = APP_CONFIG.defaultPlayers
    .map((p) => {
      const entry = scoreRes.leaderboard.find((x) => x.player === p.id) || {
        totalPoints: 0,
        exactPoles: 0,
        exactSprints: 0,
        exactPodiums: 0,
      };
      const sprMeta = entry.exactSprints > 0 ? ` · ${entry.exactSprints} spr.` : "";
      return `<button type="button" class="player-duel-card${state.player === p.id ? " is-active" : ""}" data-select-player="${p.id}">
        <span class="player-duel-name">${esc(p.label)}${state.player === p.id ? " (actif)" : ""}</span>
        <span class="player-duel-pts num">${entry.totalPoints}<span>pts</span></span>
        <span class="player-duel-meta num">${entry.exactPoles} pole${entry.exactPoles > 1 ? "s" : ""}${sprMeta} · ${entry.exactPodiums} exact${entry.exactPodiums > 1 ? "s" : ""}</span>
      </button>`;
    })
    .join("");

  const roundOptions = data.rounds
    .map(
      (r) =>
        `<option value="${r.round}"${r.round === state.pronoRound ? " selected" : ""}>R${r.round} · ${esc(r.name)}${roundHasSprint(r) ? " · Sprint" : ""}</option>`
    )
    .join("");

  const roundReveal = scoreRes.byRound[String(state.pronoRound)];
  const maskedNotice =
    roundReveal && !(roundReveal.revealedQualif && roundReveal.revealedRace && (!hasSprint || roundReveal.revealedSprint))
      ? `<span class="amber-pill">Points masqués avant visionnage</span>`
      : `<span class="status-chip is-safe" style="width:fit-content"><span class="status-dot"></span> Manche débloquée</span>`;

  const historyRows = data.rounds
    .filter((r) => {
      const br = scoreRes.byRound[String(r.round)];
      return br && (br.scores.stouf.hasPick || br.scores.jacques.hasPick);
    })
    .map((r) => {
      const br = scoreRes.byRound[String(r.round)];
      const anyRev = br.revealedQualif || br.revealedSprint || br.revealedRace;
      const stPts = anyRev ? `${br.scores.stouf.total} pts` : "Masqué";
      const jaPts = anyRev ? `${br.scores.jacques.total} pts` : "Masqué";
      return `<tr>
        <td><strong>R${r.round}</strong> · ${esc(r.name)} ${renderSprintTag(r)}</td>
        <td class="r num">${br.scores.stouf.hasPick ? stPts : "—"}</td>
        <td class="r num">${br.scores.jacques.hasPick ? jaPts : "—"}</td>
      </tr>`;
    })
    .join("");

  container.innerHTML = `
    <div class="page-head">
      <h2 class="page-title">Pronos · Stouf vs Jacques</h2>
      ${syncBadge}
    </div>

    <div class="prono-duel-wrap">
      ${scoreCards}
      <div class="duel-vs-badge" aria-hidden="true">VS</div>
    </div>

    <section class="card" style="display:flex;flex-direction:column;gap:13px">
      <div style="display:flex;flex-direction:column;gap:7px">
        <div class="card-title">Pronostic de ${esc(state.player === "stouf" ? "Stouf" : "Jacques")} ${selectedRound ? renderSprintTag(selectedRound) : ""}</div>
        ${maskedNotice}
        <p class="card-sub">Barème : +3 Pole${hasSprint ? " · +3 Sprint" : ""} · +5 Podium exact · +2 Sur le podium · +5 Ordre exact.</p>
      </div>

      <div class="field">
        <label for="pronoRoundSel">Grand Prix</label>
        <select id="pronoRoundSel">${roundOptions}</select>
      </div>

      <div class="prono-slots-grid">
        ${slotHtml("pronoPole", "Pole position (+3)", activePick.pole)}
        ${hasSprint ? slotHtml("pronoSprint", "Vainqueur Sprint (+3)", activePick.sprint, "is-sprint") : ""}
        ${slotHtml("pronoP1", "P1 · Vainqueur", activePick.p1)}
        ${slotHtml("pronoP2", "P2", activePick.p2)}
        ${slotHtml("pronoP3", "P3", activePick.p3)}
      </div>

      <button type="button" class="btn btn-cta-pill" id="savePronoBtn">Valider mon prono</button>
      ${data.rosterProvisional ? `<span class="card-sub" style="text-align:center">Grille provisoire basée sur 2026</span>` : ""}
    </section>

    <section class="card card-tight">
      <div class="card-head" style="padding:4px 4px 0">
        <h3 class="card-title">Manches précédentes</h3>
      </div>
      ${
        historyRows
          ? `<div class="table-wrap"><table class="data-table">
              <thead><tr><th>Grand Prix</th><th class="r">Stouf</th><th class="r">Jacques</th></tr></thead>
              <tbody>${historyRows}</tbody>
            </table></div>`
          : `<div class="empty-state-inline">Aucun prono enregistré pour ${state.series === "f1" ? "la F1" : "le MotoGP"} ${state.season}. Choisis un GP ci-dessus !</div>`
      }
    </section>
  `;

  container.querySelector("#syncPronosBtn")?.addEventListener("click", async () => {
    const ok = await syncPronosIfEnabled();
    if (ok) showToast("Pronos synchronisés !");
    else showToast("Synchro indisponible (hors ligne)");
    render();
  });

  container.querySelectorAll("[data-select-player]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.player = btn.dataset.selectPlayer;
      saveActivePlayer(state.player);
      render();
    });
  });

  container.querySelector("#pronoRoundSel")?.addEventListener("change", (e) => {
    state.pronoRound = Number(e.target.value);
    render();
  });

  // Live squircle preview when changing a dropdown
  ["pronoPole", "pronoSprint", "pronoP1", "pronoP2", "pronoP3"].forEach((id) => {
    const sel = container.querySelector(`#${id}`);
    if (!sel) return;
    sel.addEventListener("change", () => {
      const box = container.querySelector(`[data-preview-for="${id}"]`);
      if (!box) return;
      const chosen = rosterById.get(sel.value);
      box.innerHTML = chosen
        ? renderNumBadge(chosen.number, driverTeamColor(state.series, chosen), "sm")
        : `<span class="num-badge sm" style="--badge-bg:#252b3b;--badge-fg:#7d879d">—</span>`;
    });
  });

  container.querySelector("#savePronoBtn")?.addEventListener("click", async () => {
    const sprintSel = container.querySelector("#pronoSprint");
    const pick = {
      pole: container.querySelector("#pronoPole").value,
      sprint: hasSprint && sprintSel ? sprintSel.value : "",
      p1: container.querySelector("#pronoP1").value,
      p2: container.querySelector("#pronoP2").value,
      p3: container.querySelector("#pronoP3").value,
    };
    const nextMap = { ...loadLocalPronos(state.series, state.season) };
    if (!nextMap[state.player]) nextMap[state.player] = {};
    nextMap[state.player][String(state.pronoRound)] = pick;
    saveLocalPronos(state.series, state.season, nextMap);

    if (isSupabaseConfigured()) {
      try {
        await upsertSupabaseProno(state.series, state.season, state.player, state.pronoRound, pick);
        showToast("Prono enregistré et synchronisé !");
      } catch {
        showToast("Sauvé en local (synchro indisponible)");
      }
    } else {
      showToast("Prono enregistré sur cet appareil");
    }
    render();
  });
}

function switchTab(tab) {
  state.tab = tab;
  savePrefs({ series: state.series, season: state.season, tab: state.tab });
  window.scrollTo({ top: 0, behavior: "instant" });
  render();
  if (tab === "pronos" && isSupabaseConfigured()) {
    syncPronosIfEnabled().then((ok) => {
      if (ok && state.tab === "pronos") render();
    });
  }
}

function render() {
  clearInterval(countdownTimer);
  syncHeaderControls();
  const main = document.getElementById("appMain");
  if (!main) return;

  if (state.tab === "paddock") renderPaddock(main);
  else if (state.tab === "standings") renderStandings(main);
  else if (state.tab === "stats") renderStats(main);
  else if (state.tab === "news") renderNews(main);
  else if (state.tab === "pronos") renderPronos(main);
}

async function syncPronosIfEnabled() {
  if (!isSupabaseConfigured()) return false;
  try {
    const remote = await fetchSupabasePronos(state.series, state.season);
    if (remote) {
      const local = loadLocalPronos(state.series, state.season);
      const merged = {
        stouf: { ...(local.stouf || {}), ...(remote.stouf || {}) },
        jacques: { ...(local.jacques || {}), ...(remote.jacques || {}) },
      };
      saveLocalPronos(state.series, state.season, merged);
      state.syncMode = "supabase";
      state.syncError = null;
      return true;
    }
    return false;
  } catch (err) {
    state.syncError = String(err);
    return false;
  }
}

async function boot() {
  document.querySelectorAll("[data-series-btn]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.series = btn.dataset.seriesBtn;
      state.expandedRound = null;
      state.expandedSprintRound = null;
      state.pronoRound = null;
      state.newsSource = "all";
      state.newsFoldOpen = false;
      savePrefs({ series: state.series, season: state.season, tab: state.tab });
      await syncPronosIfEnabled();
      render();
    });
  });

  document.querySelectorAll("[data-season-btn]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.season = Number(btn.dataset.seasonBtn);
      state.expandedRound = null;
      state.expandedSprintRound = null;
      state.pronoRound = null;
      savePrefs({ series: state.series, season: state.season, tab: state.tab });
      await syncPronosIfEnabled();
      render();
    });
  });

  document.querySelectorAll("[data-tab-btn]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tabBtn));
  });

  document.getElementById("closeChecklistBtn")?.addEventListener("click", () => {
    document.getElementById("checklistDialog")?.close();
  });

  try {
    await ensureDataLoaded();
    await syncPronosIfEnabled();
    render();
  } catch (err) {
    const main = document.getElementById("appMain");
    if (main) {
      main.innerHTML = `<div class="card">
        <h2 class="card-title">Impossible de charger les données</h2>
        <p class="card-sub">${esc(err.message)}. Vérifie que le serveur est lancé depuis le dossier <code>web/</code> et que le bot Python a généré <code>web/data/*.json</code>.</p>
      </div>`;
    }
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

boot();
