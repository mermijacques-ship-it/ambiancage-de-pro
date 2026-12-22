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
  check: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`,
  shield: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
  shieldOk: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>`,
  lock: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
  star: `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
  clock: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
  ext: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>`,
  eye: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
};

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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
  if (hrs < 24) return `Il y a ${hrs} h`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `Il y a ${days} j`;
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
  return `<span class="stars" title="${esc(exc.label)}">${SVG.star} ${exc.rating.toFixed(1)}</span>`;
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
  revealedNewsIds: new Set(),
  player: loadActivePlayer(),
  pronoRound: 1,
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
    btn.classList.toggle("active", btn.dataset.seriesBtn === state.series);
    btn.setAttribute("aria-pressed", String(btn.dataset.seriesBtn === state.series));
  });
  document.querySelectorAll("[data-season-btn]").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.seasonBtn) === state.season);
    btn.setAttribute("aria-pressed", String(Number(btn.dataset.seasonBtn) === state.season));
  });
  document.querySelectorAll("[data-tab-btn]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tabBtn === state.tab);
  });

  const data = currentDataset();
  const watched = currentWatched();
  const progress = countWatchedProgress(data.rounds, watched);
  const newsFiltered = filterNewsAntiSpoiler(state.news[state.series] || [], state.series, data.rounds, watched);

  const pill = document.getElementById("shieldStatusPill");
  if (pill) {
    if (progress.unwatchedAvailableRounds > 0) {
      pill.className = "shield-pill is-shielded";
      pill.innerHTML = `${SVG.shield} ${progress.unwatchedAvailableRounds} GP protégé${progress.unwatchedAvailableRounds > 1 ? "s" : ""}`;
    } else {
      pill.className = "shield-pill is-safe";
      pill.innerHTML = `${SVG.shieldOk} 0 spoiler`;
    }
  }

  // Badge on Actus tab when articles are locked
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

function renderPaddock(container) {
  const data = currentDataset();
  const watched = currentWatched();
  const progress = countWatchedProgress(data.rounds, watched);
  const unwatched = getUnwatchedAvailableRounds(data.rounds, watched);
  const standings = computeStandings(state.series, data.rounds, watched);

  const nextCurrent = getNextUpcomingSession(data.rounds);
  const nextUpcoming = nextCurrent || (state.season === 2026 ? getNextUpcomingSession(currentNextYearDataset().rounds) : null);

  const demoNotice =
    state.season === 2026
      ? `<div class="notice-bar">
          <div><strong>Mode Démo 2026</strong> — Vraie saison 2026 (${progress.watchedRounds}/${progress.totalRounds} GP vus).</div>
          <div class="notice-actions">
            <button type="button" class="btn btn-secondary btn-sm" id="resetDemoBtn">Réinitialiser</button>
            <button type="button" class="btn btn-secondary btn-sm" id="markAllWatchedBtn">Tout vu</button>
          </div>
        </div>`
      : `<div class="notice-bar">
          <div><strong>Saison 2027</strong> — ${data.rounds.length} Grands Prix officiels (${progress.watchedRounds}/${progress.totalRounds} vus).</div>
          <div class="notice-actions">
            <button type="button" class="btn btn-secondary btn-sm" id="openChecklistBtn2">Calendrier</button>
          </div>
        </div>`;

  const checkInHtml = unwatched.length
    ? unwatched
        .slice(0, 4)
        .map((r) => {
          const exc = r.excitement;
          const tags = (exc?.tags || []).map((t) => `<span class="neutral-tag">${esc(t)}</span>`).join("");
          return `
            <div class="checkin-item">
              <div class="checkin-top">
                <div>
                  <div class="round-name"><span class="round-badge">R${r.round}</span> ${esc(r.name)}</div>
                  <div class="round-circuit">${esc(r.circuit || r.locality)}</div>
                </div>
                ${
                  exc
                    ? `<div class="excitement-wrap">
                        ${renderStars(exc)}
                        <span class="excitement-label">${esc(exc.label)}</span>
                      </div>`
                    : ""
                }
              </div>
              ${tags ? `<div class="tags-row">${tags}</div>` : ""}
              <div class="session-chips">
                ${renderSessionChips(r, watched)}
                <button type="button" class="btn btn-safe btn-sm" style="margin-left:auto" data-mark-round-all="${r.round}">Tout vu</button>
              </div>
            </div>`;
        })
        .join("")
    : progress.availableRounds === 0
      ? `<div class="empty-state-inline">
          Aucune séance disputée pour le moment. Dès le premier Grand Prix, le bouclier anti-spoiler et les coches apparaîtront ici automatiquement.
        </div>`
      : `<div class="empty-state-inline">
          Toutes les séances disponibles sont marquées comme vues. Les classements, statistiques et actus sont entièrement débloqués.
        </div>`;

  const nextHtml = nextUpcoming
    ? `<section class="panel countdown-panel">
        <div class="panel-header" style="margin-bottom:0">
          <div>
            <h2 class="panel-title">Prochaine séance${!nextCurrent ? " (2027)" : ""}</h2>
            <p class="panel-sub">${esc(nextUpcoming.roundName)} · ${esc(nextUpcoming.circuit)}</p>
          </div>
          <span class="neutral-tag">${SVG.clock} ${esc(nextUpcoming.sessionLabel)}</span>
        </div>
        <div class="countdown-main">
          <div>
            <div class="countdown-title">${formatParisFull(nextUpcoming.startUtc)}</div>
            <div class="countdown-time">Heure française${nextUpcoming.timesEstimated ? " (estimée, à confirmer)" : ""}</div>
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

  const top5Rows = standings.drivers.slice(0, 5);
  const previewHtml = top5Rows.length
    ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>Pos</th><th>${state.series === "f1" ? "Pilote" : "Pilote MotoGP"}</th><th class="r">Pts</th><th class="r">V</th></tr></thead>
        <tbody>
          ${top5Rows
            .map((d) => {
              const isLec = state.series === "f1" && d.name.toLowerCase().includes("leclerc");
              return `<tr class="${isLec ? "is-leclerc" : ""}">
                <td class="num"><span class="pos-num">${d.position}</span>${formatDelta(d.deltaPos)}</td>
                <td><div class="driver-cell"><span class="team-dot" style="background:${esc(d.teamColor)}"></span><div><div class="driver-name">${esc(d.name)}${isLec ? `<span class="lec-tag">#16</span>` : ""}</div><div class="driver-team">${esc(d.constructor)}</div></div></div></td>
                <td class="r num pts-cell">${d.points}</td>
                <td class="r num">${d.wins}</td>
              </tr>`;
            })
            .join("")}
        </tbody>
      </table></div>`
    : `<div class="empty-state-inline">Coche une course ci-dessus pour afficher le classement sans spoiler.</div>`;

  container.innerHTML = `
    ${demoNotice}
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2 class="panel-title">Qu'as-tu déjà regardé ?</h2>
          <p class="panel-sub">Tant qu'une séance n'est pas cochée, ses résultats et les actus récentes restent masqués.</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="openChecklistBtn">Tout voir</button>
      </div>
      <div class="checkin-list">${checkInHtml}</div>
    </section>

    ${nextHtml}

    <section class="panel">
      <div class="panel-header">
        <div>
          <h2 class="panel-title">Top 5 championnat (sans spoiler)</h2>
          <p class="panel-sub">${
            standings.lastWatchedRound
              ? `Mis à jour jusqu'à : ${esc(standings.lastWatchedRound.name)}`
              : "Aucune séance vue pour le moment"
          }</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-goto-tab="standings">Classement complet</button>
      </div>
      ${previewHtml}
    </section>

    <div class="footer-links">
      <a href="./widget.html">Vue Widget Android</a>
      <span>·</span>
      <a href="./carte-noel.html">Carte de Noël &amp; QR Code</a>
      <span>·</span>
      <span>Maj : ${state.meta?.updatedUtc ? esc(formatRelativeFr(state.meta.updatedUtc)) : "locale"}</span>
    </div>
  `;

  container.querySelector("#openChecklistBtn")?.addEventListener("click", openChecklistDialog);
  container.querySelector("#openChecklistBtn2")?.addEventListener("click", openChecklistDialog);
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

function bindSessionToggleButtons(root) {
  root.querySelectorAll("[data-toggle-round]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const rnd = btn.dataset.toggleRound;
      const sess = btn.dataset.toggleSession;
      updateWatched((map) => {
        if (!map[rnd]) map[rnd] = {};
        map[rnd][sess] = !map[rnd][sess];
      });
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
      showToast(`Manche ${rndNum} débloquée`);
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
      return `
        <div class="checkin-item${full ? " is-watched" : ""}">
          <div class="checkin-top">
            <div>
              <div class="round-name"><span class="round-badge">R${r.round}</span> ${esc(r.name)}</div>
              <div class="round-circuit">${esc(r.dateEnd || r.dateStart)} · ${esc(r.circuit)}</div>
            </div>
            ${r.excitement ? renderStars(r.excitement) : ""}
          </div>
          <div class="session-chips">
            ${renderSessionChips(r, watched)}
          </div>
        </div>`;
    })
    .join("");

  bindSessionToggleButtons(body);
  // Re-render dialog body when clicking inside
  body.querySelectorAll("[data-toggle-round]").forEach((btn) => {
    btn.addEventListener("click", () => setTimeout(openChecklistDialog, 0));
  });

  if (!dlg.open) dlg.showModal();
}

function renderStandings(container) {
  const data = currentDataset();
  const watched = currentWatched();
  const standings = computeStandings(state.series, data.rounds, watched);

  const subTabs = `
    <div class="sub-tabs" role="tablist">
      <button type="button" class="sub-tab${state.standingsSub === "drivers" ? " active" : ""}" data-st-sub="drivers">Pilotes</button>
      <button type="button" class="sub-tab${state.standingsSub === "constructors" ? " active" : ""}" data-st-sub="constructors">${state.series === "f1" ? "Écuries" : "Constructeurs"}</button>
      <button type="button" class="sub-tab${state.standingsSub === "rounds" ? " active" : ""}" data-st-sub="rounds">Résultats GP</button>
    </div>
  `;

  let bodyHtml = "";
  if (state.standingsSub === "drivers") {
    bodyHtml = standings.drivers.length
      ? `<section class="panel panel-tight">
          <div class="table-wrap"><table class="data-table">
            <thead>
              <tr><th>Pos</th><th>Pilote</th><th class="r">Pts</th><th class="r">V</th><th class="r">Pod</th><th class="r">PP</th><th class="r">Écart</th></tr>
            </thead>
            <tbody>
              ${standings.drivers
                .map((d) => {
                  const isLec = state.series === "f1" && d.name.toLowerCase().includes("leclerc");
                  return `<tr class="${isLec ? "is-leclerc" : ""}">
                    <td class="num"><span class="pos-num">${d.position}</span>${formatDelta(d.deltaPos)}</td>
                    <td>
                      <div class="driver-cell">
                        <span class="team-dot" style="background:${esc(d.teamColor)}"></span>
                        <div>
                          <div class="driver-name">${esc(d.name)}${isLec ? `<span class="lec-tag">#16</span>` : ""}</div>
                          <div class="driver-team">${esc(d.constructor)}</div>
                        </div>
                      </div>
                    </td>
                    <td class="r num pts-cell">${d.points}</td>
                    <td class="r num">${d.wins}</td>
                    <td class="r num">${d.podiums}</td>
                    <td class="r num">${d.poles}</td>
                    <td class="r num">${d.gapToLeader === 0 ? "—" : d.gapToLeader}</td>
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table></div>
        </section>`
      : `<div class="empty-state-inline">Aucune course cochée comme vue. Coche des séances dans l'onglet Paddock pour calculer le classement.</div>`;
  } else if (state.standingsSub === "constructors") {
    const ruleNote =
      state.series === "motogp"
        ? `<p class="panel-sub" style="margin-bottom:8px">Règle MotoGP : seul le meilleur pilote de chaque constructeur marque par séance (Sprint et Course).</p>`
        : `<p class="panel-sub" style="margin-bottom:8px">Règle F1 : cumul des points des deux pilotes de chaque écurie.</p>`;
    bodyHtml = standings.constructors.length
      ? `<section class="panel panel-tight">
          ${ruleNote}
          <div class="table-wrap"><table class="data-table">
            <thead>
              <tr><th>Pos</th><th>${state.series === "f1" ? "Écurie" : "Constructeur"}</th><th class="r">Pts</th><th class="r">V</th><th class="r">Pod</th><th class="r">PP</th><th class="r">Écart</th></tr>
            </thead>
            <tbody>
              ${standings.constructors
                .map(
                  (c) => `<tr>
                    <td class="num"><span class="pos-num">${c.position}</span>${formatDelta(c.deltaPos)}</td>
                    <td><div class="driver-cell"><span class="team-dot" style="background:${esc(c.teamColor)}"></span><span class="driver-name">${esc(c.constructor)}</span></div></td>
                    <td class="r num pts-cell">${c.points}</td>
                    <td class="r num">${c.wins}</td>
                    <td class="r num">${c.podiums}</td>
                    <td class="r num">${c.poles}</td>
                    <td class="r num">${c.gapToLeader === 0 ? "—" : c.gapToLeader}</td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table></div>
        </section>`
      : `<div class="empty-state-inline">Aucun constructeur classé pour les séances vues.</div>`;
  } else {
    const ordered = [...data.rounds].sort((a, b) => b.round - a.round);
    bodyHtml = ordered
      .map((r) => {
        const hasAnyRes = getRoundSessionKeys(r).some((k) => r.sessions[k]?.hasResults);
        if (!hasAnyRes) {
          return `<div class="round-result-card">
            <div class="checkin-top">
              <div>
                <div class="round-name"><span class="round-badge">R${r.round}</span> ${esc(r.name)}</div>
                <div class="round-circuit">${esc(r.dateEnd || r.dateStart)} · ${esc(r.circuit)}</div>
              </div>
              <span class="neutral-tag">À venir</span>
            </div>
          </div>`;
        }
        const rWatched = isSessionWatched(watched, r.round, "race");
        const qWatched = isSessionWatched(watched, r.round, "qualif");
        const sWatched = isSessionWatched(watched, r.round, "sprint");

        if (!rWatched && !qWatched && !sWatched) {
          const tags = (r.excitement?.tags || []).map((t) => `<span class="neutral-tag">${esc(t)}</span>`).join("");
          return `<div class="shield-card">
            <div class="checkin-top">
              <div class="shield-card-top">${SVG.lock} R${r.round} · ${esc(r.name)}</div>
              ${r.excitement ? renderStars(r.excitement) : ""}
            </div>
            <p>${r.excitement ? `${esc(r.excitement.label)} · ` : ""}Résultats masqués tant que tu n'as pas vu ce Grand Prix.</p>
            ${tags ? `<div class="tags-row">${tags}</div>` : ""}
            <div class="shield-actions">
              <button type="button" class="btn btn-safe btn-sm" data-mark-round-all="${r.round}">J'ai vu — débloquer</button>
            </div>
          </div>`;
        }

        const raceRows = rWatched ? r.sessions.race?.results || [] : [];
        const qualPole = qWatched ? r.sessions.qualif?.results?.find((x) => x.position === 1) : null;
        const sprP1 = sWatched ? r.sessions.sprint?.results?.find((x) => x.position === 1) : null;
        const isExpanded = state.expandedRound === r.round;

        return `<div class="round-result-card">
          <div class="checkin-top">
            <div>
              <div class="round-name"><span class="round-badge">R${r.round}</span> ${esc(r.name)}</div>
              <div class="round-circuit">${esc(r.circuit)}${qualPole ? ` · Pole : ${esc(qualPole.code)}` : ""}${sprP1 ? ` · Sprint : ${esc(sprP1.code)}` : ""}</div>
            </div>
            ${r.excitement ? renderStars(r.excitement) : ""}
          </div>
          ${
            rWatched && raceRows.length
              ? `<div class="podium-grid">
                  ${raceRows
                    .slice(0, 3)
                    .map(
                      (p) => `<div class="podium-slot">
                        <span class="podium-pos">P${p.position}</span>
                        <span class="podium-name"><span class="team-dot" style="background:${esc(p.teamColor)};margin-right:4px"></span>${esc(p.name)}</span>
                        <span class="podium-gap num">${esc(p.gap || "")}</span>
                      </div>`
                    )
                    .join("")}
                </div>
                <div>
                  <button type="button" class="btn btn-secondary btn-sm" data-expand-round="${r.round}">
                    ${isExpanded ? "Masquer le Top 10" : "Voir le Top 10"}
                  </button>
                </div>
                ${
                  isExpanded
                    ? `<div class="table-wrap"><table class="data-table">
                        <thead><tr><th>Pos</th><th>Pilote</th><th class="r">Grille</th><th class="r">Pts</th><th class="r">Écart</th></tr></thead>
                        <tbody>
                          ${raceRows
                            .slice(0, 10)
                            .map(
                              (row) => `<tr>
                                <td class="num pos-num">${row.position ?? "NC"}</td>
                                <td><span class="team-dot" style="background:${esc(row.teamColor)};margin-right:5px"></span>${esc(row.name)}</td>
                                <td class="r num">${row.grid || "—"}</td>
                                <td class="r num pts-cell">${row.points}</td>
                                <td class="r num">${esc(row.dnf ? "Abandon" : row.gap || "")}</td>
                              </tr>`
                            )
                            .join("")}
                        </tbody>
                      </table></div>`
                    : ""
                }`
              : `<div class="shield-actions"><button type="button" class="btn btn-safe btn-sm" data-toggle-round="${r.round}" data-toggle-session="race">Débloquer la course</button></div>`
          }
        </div>`;
      })
      .join("");
  }

  container.innerHTML = `
    <div class="section-heading">
      <h2>Classements ${state.series === "f1" ? "F1" : "MotoGP"} ${state.season}</h2>
      <span class="section-meta num">${standings.watchedRoundsCount}/${data.rounds.length} GP vus</span>
    </div>
    ${subTabs}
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
  bindSessionToggleButtons(container);
}

function renderStats(container) {
  const data = currentDataset();
  const watched = currentWatched();
  const stats = computeStats(state.series, data.rounds, watched);

  const banner = `<div class="notice-bar">
    <div><strong>Stats anti-spoiler</strong> — Calculées uniquement sur <strong>${stats.watchedRoundsCount}/${stats.totalRounds} GP vus</strong>${stats.lastRoundName ? ` (jusqu'à ${esc(stats.lastRoundName)})` : ""}.</div>
  </div>`;

  const kpis = `
    <div class="kpi-strip">
      <div class="kpi-cell"><div class="kpi-val num">${stats.kpis.totalRacesWatched}</div><div class="kpi-lbl">Courses vues</div></div>
      <div class="kpi-cell"><div class="kpi-val num">${stats.kpis.distinctWinners}</div><div class="kpi-lbl">Vainqueurs distincts</div></div>
      <div class="kpi-cell"><div class="kpi-val num">${stats.kpis.distinctPoleSitters}</div><div class="kpi-lbl">Polemen distincts</div></div>
      <div class="kpi-cell"><div class="kpi-val num">${state.series === "motogp" ? stats.kpis.totalSprintsWatched : stats.kpis.totalDnfs}</div><div class="kpi-lbl">${state.series === "motogp" ? "Sprints vus" : "Abandons cumulés"}</div></div>
    </div>
  `;

  const lecCard = stats.leclercSpotlight
    ? `<section class="panel" style="border-color: rgba(232, 0, 45, 0.35);">
        <div class="panel-header" style="margin-bottom:0">
          <div>
            <h3 class="panel-title">Charles Leclerc <span class="lec-tag">#16</span></h3>
            <p class="panel-sub">Scuderia Ferrari · Clin d'œil suivi sur les GP vus</p>
          </div>
          <span class="neutral-tag num">P${stats.leclercSpotlight.position}</span>
        </div>
        <div class="spotlight-grid">
          <div class="spotlight-stat"><div class="val num">${stats.leclercSpotlight.points}</div><div class="lbl">Point${stats.leclercSpotlight.points > 1 ? "s" : ""}</div></div>
          <div class="spotlight-stat"><div class="val num">${stats.leclercSpotlight.wins}</div><div class="lbl">Victoire${stats.leclercSpotlight.wins > 1 ? "s" : ""}</div></div>
          <div class="spotlight-stat"><div class="val num">${stats.leclercSpotlight.podiums}</div><div class="lbl">Podium${stats.leclercSpotlight.podiums > 1 ? "s" : ""}</div></div>
          <div class="spotlight-stat"><div class="val num">${stats.leclercSpotlight.poles}</div><div class="lbl">Pole${stats.leclercSpotlight.poles > 1 ? "s" : ""}</div></div>
          <div class="spotlight-stat"><div class="val num">${stats.leclercSpotlight.fastestLaps}</div><div class="lbl">Meilleur${stats.leclercSpotlight.fastestLaps > 1 ? "s" : ""} tour${stats.leclercSpotlight.fastestLaps > 1 ? "s" : ""}</div></div>
          <div class="spotlight-stat"><div class="val num">${stats.leclercSpotlight.avgFinish ?? "—"}</div><div class="lbl">Moy. arrivée</div></div>
        </div>
      </section>`
    : "";

  const frenchCard = stats.frenchFocus.length
    ? `<section class="panel">
        <div class="panel-header" style="margin-bottom:8px">
          <div>
            <h3 class="panel-title">Focus pilotes français</h3>
            <p class="panel-sub">Bilan cumulé sur les séances vues</p>
          </div>
        </div>
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>Pos</th><th>Pilote</th><th class="r">Pts</th><th class="r">V</th><th class="r">Pod</th><th class="r">Moy.</th></tr></thead>
          <tbody>
            ${stats.frenchFocus
              .map(
                (f) => `<tr>
                  <td class="num pos-num">P${f.position}</td>
                  <td><span class="team-dot" style="background:${esc(f.teamColor)};margin-right:6px"></span><strong>${esc(f.name)}</strong><div class="driver-team">${esc(f.constructor)}</div></td>
                  <td class="r num pts-cell">${f.points}</td>
                  <td class="r num">${f.wins}</td>
                  <td class="r num">${f.podiums}</td>
                  <td class="r num">${f.avgFinish ?? "—"}</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table></div>
      </section>`
    : "";

  const f1Extras =
    state.series === "f1" && stats.teammateDuels.length
      ? `<section class="panel">
          <div class="panel-header">
            <div>
              <h3 class="panel-title">Duels entre coéquipiers</h3>
              <p class="panel-sub">Confrontations directes sur les séances vues</p>
            </div>
          </div>
          <div class="duel-list">${renderDuelBars(stats.teammateDuels)}</div>
        </section>
        <section class="panel">
          <div class="panel-header">
            <div>
              <h3 class="panel-title">Plus belles remontées</h3>
              <p class="panel-sub">Places gagnées entre la grille et l'arrivée</p>
            </div>
          </div>
          <div class="table-wrap"><table class="data-table">
            <thead><tr><th>Pilote</th><th>GP</th><th class="c">Grille → Arr.</th><th class="r">Gain</th></tr></thead>
            <tbody>
              ${stats.biggestOvertakes
                .map(
                  (o) => `<tr>
                    <td><span class="team-dot" style="background:${esc(o.teamColor)};margin-right:5px"></span><strong>${esc(o.name)}</strong></td>
                    <td>R${o.round} · ${esc(o.roundName.replace(/^GP (d'|de |du |des )/, ""))}</td>
                    <td class="c num">P${o.grid} → P${o.finish}</td>
                    <td class="r num" style="color:var(--safe);font-weight:700">+${o.gained}</td>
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

  const fullTable = sortedDrivers.length
    ? `<section class="panel panel-tight">
        <div class="panel-header" style="padding:4px 4px 0">
          <div>
            <h3 class="panel-title">Tableau détaillé</h3>
            <p class="panel-sub">Touche un en-tête pour trier</p>
          </div>
        </div>
        <div class="table-wrap"><table class="data-table">
          <thead>
            <tr>
              <th>Pilote</th>
              <th class="r"><button type="button" class="btn-ghost btn-sm" data-sort="points">Pts</button></th>
              <th class="r"><button type="button" class="btn-ghost btn-sm" data-sort="wins">V</button></th>
              <th class="r"><button type="button" class="btn-ghost btn-sm" data-sort="podiums">Pod</button></th>
              <th class="r"><button type="button" class="btn-ghost btn-sm" data-sort="poles">PP</button></th>
              <th class="r"><button type="button" class="btn-ghost btn-sm" data-sort="sprints">Spr</button></th>
              <th class="r"><button type="button" class="btn-ghost btn-sm" data-sort="fastestLaps">MT</button></th>
              <th class="r"><button type="button" class="btn-ghost btn-sm" data-sort="dnfs">Abd</button></th>
              <th class="r"><button type="button" class="btn-ghost btn-sm" data-sort="avgFinish">Moy</button></th>
            </tr>
          </thead>
          <tbody>
            ${sortedDrivers
              .map(
                (d) => `<tr class="${state.series === "f1" && d.name.toLowerCase().includes("leclerc") ? "is-leclerc" : ""}">
                  <td><div class="driver-cell"><span class="team-dot" style="background:${esc(d.teamColor)}"></span><span class="driver-name">${esc(d.name)}</span></div></td>
                  <td class="r num pts-cell">${d.points}</td>
                  <td class="r num">${d.wins}</td>
                  <td class="r num">${d.podiums}</td>
                  <td class="r num">${d.poles}</td>
                  <td class="r num">${d.sprints}</td>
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
    ${banner}
    ${kpis}
    <section class="panel">
      <div class="panel-header">
        <div>
          <h3 class="panel-title">Évolution des points</h3>
          <p class="panel-sub">Touche un pilote en légende pour l'isoler · Glisse sur le graphique pour les détails</p>
        </div>
      </div>
      <div id="progressionChartBox"></div>
    </section>
    ${lecCard}
    ${frenchCard}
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

  const banner = filtered.cutoffInfo.cutoffUtc
    ? `<div class="notice-bar">
        <div><strong>Bouclier actif</strong> — ${filtered.lockedCount} article${filtered.lockedCount > 1 ? "s" : ""} masqué${filtered.lockedCount > 1 ? "s" : ""} (publié${filtered.lockedCount > 1 ? "s" : ""} après <strong>${esc(filtered.cutoffInfo.blockingRoundName)} · ${esc(filtered.cutoffInfo.blockingSessionLabel)}</strong>).</div>
      </div>`
    : `<div class="notice-bar">
        <div><strong>Bouclier levé</strong> — Toutes les séances disponibles sont vues, toutes les actus sont visibles.</div>
      </div>`;

  const listHtml = filtered.items.length
    ? filtered.items
        .map((item) => {
          const revealed = !item.locked || state.revealedNewsIds.has(item.id);
          if (!revealed) {
            return `<article class="shield-card">
              <div class="shield-card-top">${SVG.lock} Article masqué (risque de spoiler)</div>
              <p>${esc(item.source)} · ${esc(formatRelativeFr(item.publishedUtc))} — ${esc(item.lockReason)}</p>
              <div class="shield-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-reveal-news="${esc(item.id)}">${SVG.eye} Révéler quand même</button>
              </div>
            </article>`;
          }
          return `<article class="news-card">
            <div class="news-meta">
              <span>${esc(item.source)}</span>
              <span>${esc(formatRelativeFr(item.publishedUtc))}</span>
            </div>
            <h3 class="news-title">
              <a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.title)} ${SVG.ext}</a>
            </h3>
            ${item.summary ? `<p class="news-summary">${esc(item.summary)}</p>` : ""}
          </article>`;
        })
        .join("")
    : `<div class="empty-state-inline">Aucune actualité disponible pour le moment.</div>`;

  container.innerHTML = `
    <div class="section-heading">
      <h2>Actus ${state.series === "f1" ? "F1" : "MotoGP"}</h2>
      <span class="section-meta">${rawItems.length} articles RSS FR</span>
    </div>
    ${banner}
    <div class="news-list">${listHtml}</div>
  `;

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
  const fallback = state.datasets[`${state.series}_2026`]?.roster || [];
  return fallback;
}

function renderPronos(container) {
  const data = currentDataset();
  const watched = currentWatched();
  const pronos = loadLocalPronos(state.series, state.season);
  const scoreRes = scorePronos(data.rounds, watched, pronos);
  const roster = getPronosRoster();

  if (!data.rounds.some((r) => r.round === state.pronoRound)) {
    const firstUnwatched = data.rounds.find((r) => !isSessionWatched(watched, r.round, "race"));
    state.pronoRound = firstUnwatched ? firstUnwatched.round : data.rounds[0]?.round || 1;
  }

  const activePick = pronos?.[state.player]?.[String(state.pronoRound)] || { pole: "", p1: "", p2: "", p3: "" };
  const driverOptions = (selected) =>
    `<option value="">— Choisir —</option>` +
    roster
      .map(
        (d) =>
          `<option value="${esc(d.driverId)}"${d.driverId === selected ? " selected" : ""}>${esc(d.name)} (${esc(d.constructor)})</option>`
      )
      .join("");

  const syncBadge =
    state.syncMode === "supabase"
      ? `<span class="shield-pill is-safe">${SVG.check} Synchro auto</span>`
      : `<span class="shield-pill">Stockage local</span>`;

  const scoreCards = APP_CONFIG.defaultPlayers
    .map((p) => {
      const entry = scoreRes.leaderboard.find((x) => x.player === p.id) || {
        totalPoints: 0,
        exactPoles: 0,
        exactPodiums: 0,
      };
      return `<button type="button" class="player-score-card${state.player === p.id ? " is-active" : ""}" data-select-player="${p.id}">
        <span class="pname">${esc(p.label)}${state.player === p.id ? " (actif)" : ""}</span>
        <span class="ppts num">${entry.totalPoints} pts</span>
        <span class="pmeta num">${entry.exactPoles} pole${entry.exactPoles > 1 ? "s" : ""} · ${entry.exactPodiums} exact${entry.exactPodiums > 1 ? "s" : ""}</span>
      </button>`;
    })
    .join("");

  const roundOptions = data.rounds
    .map(
      (r) =>
        `<option value="${r.round}"${r.round === state.pronoRound ? " selected" : ""}>R${r.round} · ${esc(r.name)}</option>`
    )
    .join("");

  const historyRows = data.rounds
    .filter((r) => {
      const br = scoreRes.byRound[String(r.round)];
      return br && (br.scores.stouf.hasPick || br.scores.jacques.hasPick);
    })
    .map((r) => {
      const br = scoreRes.byRound[String(r.round)];
      const stPts = br.revealedQualif || br.revealedRace ? `${br.scores.stouf.total} pts` : "Masqué";
      const jaPts = br.revealedQualif || br.revealedRace ? `${br.scores.jacques.total} pts` : "Masqué";
      return `<tr>
        <td><strong>R${r.round}</strong> · ${esc(r.name)}</td>
        <td class="r num">${br.scores.stouf.hasPick ? stPts : "—"}</td>
        <td class="r num">${br.scores.jacques.hasPick ? jaPts : "—"}</td>
      </tr>`;
    })
    .join("");

  container.innerHTML = `
    <div class="section-heading">
      <h2>Pronos Stouf vs Jacques</h2>
      ${syncBadge}
    </div>

    <div class="prono-scores">${scoreCards}</div>

    <section class="panel">
      <div class="panel-header">
        <div>
          <h3 class="panel-title">Pronostic de ${esc(state.player === "stouf" ? "Stouf" : "Jacques")}</h3>
          <p class="panel-sub">Barème : +3 Pole exacte · +5 Podium exact · +2 Sur le podium · +5 Ordre exact. Les points s'affichent uniquement après visionnage.</p>
        </div>
      </div>
      <div class="form-grid">
        <div class="field" style="grid-column: 1 / -1">
          <label for="pronoRoundSel">Grand Prix</label>
          <select id="pronoRoundSel">${roundOptions}</select>
        </div>
        <div class="field">
          <label for="pronoPole">Pole position</label>
          <select id="pronoPole">${driverOptions(activePick.pole)}</select>
        </div>
        <div class="field">
          <label for="pronoP1">P1 (Vainqueur)</label>
          <select id="pronoP1">${driverOptions(activePick.p1)}</select>
        </div>
        <div class="field">
          <label for="pronoP2">P2</label>
          <select id="pronoP2">${driverOptions(activePick.p2)}</select>
        </div>
        <div class="field">
          <label for="pronoP3">P3</label>
          <select id="pronoP3">${driverOptions(activePick.p3)}</select>
        </div>
      </div>
      <div style="margin-top:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <button type="button" class="btn btn-primary" id="savePronoBtn">Enregistrer ce prono</button>
        ${data.rosterProvisional ? `<span class="panel-sub">Grille provisoire basée sur 2026</span>` : ""}
      </div>
    </section>

    <section class="panel panel-tight">
      <div class="panel-header" style="padding:4px 4px 0">
        <h3 class="panel-title">Historique des manches</h3>
      </div>
      ${
        historyRows
          ? `<div class="table-wrap"><table class="data-table">
              <thead><tr><th>Grand Prix</th><th class="r">Stouf</th><th class="r">Jacques</th></tr></thead>
              <tbody>${historyRows}</tbody>
            </table></div>`
          : `<div class="empty-state-inline">Aucun prono enregistré pour ${state.series === "f1" ? "la F1" : "le MotoGP"} ${state.season}. Choisis un GP au-dessus !</div>`
      }
    </section>
  `;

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

  container.querySelector("#savePronoBtn")?.addEventListener("click", async () => {
    const pick = {
      pole: container.querySelector("#pronoPole").value,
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
  if (!isSupabaseConfigured()) return;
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
    }
  } catch (err) {
    state.syncError = String(err);
  }
}

async function boot() {
  document.querySelectorAll("[data-series-btn]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.series = btn.dataset.seriesBtn;
      state.expandedRound = null;
      savePrefs({ series: state.series, season: state.season, tab: state.tab });
      await syncPronosIfEnabled();
      render();
    });
  });

  document.querySelectorAll("[data-season-btn]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.season = Number(btn.dataset.seasonBtn);
      state.expandedRound = null;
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
      main.innerHTML = `<div class="panel">
        <h2 class="panel-title">Impossible de charger les données</h2>
        <p class="panel-sub">${esc(err.message)}. Vérifie que le serveur est lancé depuis le dossier <code>web/</code> et que le bot Python a généré <code>web/data/*.json</code>.</p>
      </div>`;
    }
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

boot();
