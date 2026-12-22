/**
 * Pure Anti-Spoiler Engine for "Ambiançage de pro".
 * Zero DOM dependencies: runs identically in browser and Node.js tests.
 */

export const SESSION_ORDER = ["qualif", "sprint", "race"];
export const SESSION_LABELS = {
  qualif: "Qualifs",
  sprint: "Sprint",
  race: "Course",
};

const MOTOGP_CONSTRUCTOR_COLORS = {
  Aprilia: "#A855F7",
  Ducati: "#E10600",
  KTM: "#F97316",
  Honda: "#EF4444",
  Yamaha: "#2563EB",
};

const MOTOGP_SATELLITE_TEAMS = [
  ["trackhouse", "Trackhouse", "#0EA5E9"],
  ["gresini", "Gresini", "#60A5FA"],
  ["vr46", "VR46", "#FACC15"],
  ["lcr", "LCR", "#22C55E"],
  ["pramac", "Pramac", "#C026D3"],
  ["tech3", "Tech3", "#F97316"],
];

export function roundHasSprint(round) {
  return Boolean(round && round.hasSprint && round.sessions && round.sessions.sprint);
}

export function resolveTeamMeta(series, row = {}) {
  const ctor = row.constructor || "Autre";
  if (series === "motogp") {
    if (row.teamDisplay && row.constructorColor && row.teamColor) {
      return {
        teamDisplay: row.teamDisplay,
        teamColor: row.teamColor,
        constructorColor: row.constructorColor,
        isSatellite: Boolean(row.isSatellite),
      };
    }
    let ctorColor = MOTOGP_CONSTRUCTOR_COLORS[ctor];
    if (!ctorColor) {
      const low = ctor.toLowerCase();
      const found = Object.entries(MOTOGP_CONSTRUCTOR_COLORS).find(([k]) => low.includes(k.toLowerCase()));
      ctorColor = found ? found[1] : row.constructorColor || "#94A3B8";
    }
    const teamLow = String(row.team || "").toLowerCase();
    for (const [token, shortName, satColor] of MOTOGP_SATELLITE_TEAMS) {
      if (teamLow.includes(token)) {
        return {
          teamDisplay: `${shortName} (${ctor})`,
          teamColor: satColor || ctorColor,
          constructorColor: ctorColor,
          isSatellite: true,
        };
      }
    }
    return {
      teamDisplay: ctor,
      teamColor: ctorColor,
      constructorColor: ctorColor,
      isSatellite: false,
    };
  }
  const color = row.constructorColor || row.teamColor || "#94A3B8";
  return {
    teamDisplay: ctor,
    teamColor: row.teamColor || color,
    constructorColor: color,
    isSatellite: false,
  };
}

const HOUR_MS = 3600 * 1000;

export function getRoundSessionKeys(round) {
  if (!round || !round.sessions) return [];
  return SESSION_ORDER.filter((k) => Boolean(round.sessions[k]));
}

export function getDefaultWatchedState(series, season, rounds = []) {
  const state = {};
  const isDemo2026 = Number(season) === 2026 && rounds.length > 3;
  const watchedCutoff = isDemo2026 ? rounds.length - 3 : 0;

  for (let i = 0; i < rounds.length; i += 1) {
    const r = rounds[i];
    const entry = {};
    const markWatched = isDemo2026 && i < watchedCutoff;
    for (const k of getRoundSessionKeys(r)) {
      entry[k] = markWatched;
    }
    state[String(r.round)] = entry;
  }
  return state;
}

export function isSessionWatched(watched, roundNum, sessionKey) {
  return Boolean(watched && watched[String(roundNum)] && watched[String(roundNum)][sessionKey]);
}

export function isRoundFullyWatched(round, watched) {
  const keys = getRoundSessionKeys(round);
  if (!keys.length) return false;
  return keys.every((k) => isSessionWatched(watched, round.round, k));
}

export function countWatchedProgress(rounds = [], watched = {}) {
  let watchedRounds = 0;
  let watchedSessions = 0;
  let totalSessions = 0;
  let availableRounds = 0;
  let unwatchedAvailableRounds = 0;

  for (const r of rounds) {
    const keys = getRoundSessionKeys(r);
    const hasAnyResults = keys.some((k) => r.sessions[k]?.hasResults);
    if (hasAnyResults) availableRounds += 1;

    let allWatched = keys.length > 0;
    let hasUnwatchedResult = false;
    for (const k of keys) {
      totalSessions += 1;
      const w = isSessionWatched(watched, r.round, k);
      if (w) watchedSessions += 1;
      else allWatched = false;
      if (r.sessions[k]?.hasResults && !w) hasUnwatchedResult = true;
    }
    if (allWatched) watchedRounds += 1;
    if (hasUnwatchedResult) unwatchedAvailableRounds += 1;
  }

  return {
    watchedRounds,
    totalRounds: rounds.length,
    watchedSessions,
    totalSessions,
    availableRounds,
    unwatchedAvailableRounds,
  };
}

function compareFinish(a, b) {
  if (b.points !== a.points) return b.points - a.points;
  if (b.wins !== a.wins) return b.wins - a.wins;
  if (b.podiums !== a.podiums) return b.podiums - a.podiums;
  const ab = a.bestFinish || 999;
  const bb = b.bestFinish || 999;
  if (ab !== bb) return ab - bb;
  return a.name.localeCompare(b.name, "fr");
}

function _computeStandingsCore(series, rounds, watched, maxRoundInclusive = Infinity) {
  const bestRiderPerCtor = series === "motogp";
  const driversMap = new Map();
  const ctorsMap = new Map();
  let watchedRoundsWithData = 0;
  let lastWatchedRound = null;

  function ensureDriver(row) {
    const meta = resolveTeamMeta(series, row);
    if (!driversMap.has(row.driverId)) {
      driversMap.set(row.driverId, {
        driverId: row.driverId,
        code: row.code || row.name.slice(0, 3).toUpperCase(),
        number: row.number || 0,
        name: row.name,
        nationality: row.nationality || "",
        constructorId: row.constructorId || row.constructor || "",
        constructor: row.constructor || "Autre",
        team: row.team || row.constructor || "Autre",
        teamDisplay: meta.teamDisplay,
        teamColor: meta.teamColor,
        constructorColor: meta.constructorColor,
        isSatellite: meta.isSatellite,
        points: 0,
        wins: 0,
        podiums: 0,
        poles: 0,
        sprints: 0,
        sprintPodiums: 0,
        fastestLaps: 0,
        dnfs: 0,
        racesCount: 0,
        finishSum: 0,
        finishCount: 0,
        bestFinish: 999,
        history: [],
      });
    }
    const d = driversMap.get(row.driverId);
    // Keep latest team metadata
    d.constructor = row.constructor || d.constructor;
    d.team = row.team || d.team;
    d.teamDisplay = meta.teamDisplay || d.teamDisplay;
    d.teamColor = meta.teamColor || d.teamColor;
    d.constructorColor = meta.constructorColor || d.constructorColor;
    d.isSatellite = meta.isSatellite;
    return d;
  }

  function ensureCtor(row) {
    const cname = row.constructor || "Autre";
    const meta = resolveTeamMeta(series, row);
    if (!ctorsMap.has(cname)) {
      ctorsMap.set(cname, {
        constructor: cname,
        constructorId: row.constructorId || cname.toLowerCase(),
        teamColor: meta.constructorColor,
        constructorColor: meta.constructorColor,
        points: 0,
        wins: 0,
        podiums: 0,
        poles: 0,
        sprints: 0,
      });
    }
    return ctorsMap.get(cname);
  }

  const sortedRounds = [...rounds].sort((a, b) => a.round - b.round);

  for (const r of sortedRounds) {
    if (r.round > maxRoundInclusive) break;
    let roundTouched = false;
    let roundSprintPts = new Map();
    let roundRacePts = new Map();

    // Qualifs
    const qSess = r.sessions?.qualif;
    if (qSess?.hasResults && isSessionWatched(watched, r.round, "qualif")) {
      roundTouched = true;
      for (const row of qSess.results) {
        const d = ensureDriver(row);
        const c = ensureCtor(row);
        if (row.position === 1) {
          d.poles += 1;
          c.poles += 1;
        }
      }
    }

    // Sprint
    const sSess = r.sessions?.sprint;
    if (sSess?.hasResults && isSessionWatched(watched, r.round, "sprint")) {
      roundTouched = true;
      const ctorBest = new Map();
      for (const row of sSess.results) {
        const d = ensureDriver(row);
        const c = ensureCtor(row);
        const pts = Number(row.points || 0);
        d.points += pts;
        roundSprintPts.set(d.driverId, (roundSprintPts.get(d.driverId) || 0) + pts);
        if (row.position === 1) {
          d.sprints += 1;
          c.sprints += 1;
        }
        if (row.position >= 1 && row.position <= 3) {
          d.sprintPodiums += 1;
        }
        if (bestRiderPerCtor) {
          const prev = ctorBest.get(c.constructor);
          if (prev === undefined || pts > prev) ctorBest.set(c.constructor, pts);
        } else {
          c.points += pts;
        }
      }
      if (bestRiderPerCtor) {
        for (const [cname, pts] of ctorBest.entries()) {
          ctorsMap.get(cname).points += pts;
        }
      }
    }

    // Race
    const rSess = r.sessions?.race;
    if (rSess?.hasResults && isSessionWatched(watched, r.round, "race")) {
      roundTouched = true;
      const ctorBest = new Map();
      for (const row of rSess.results) {
        const d = ensureDriver(row);
        const c = ensureCtor(row);
        const pts = Number(row.points || 0);
        d.points += pts;
        d.racesCount += 1;
        roundRacePts.set(d.driverId, (roundRacePts.get(d.driverId) || 0) + pts);

        if (row.dnf) {
          d.dnfs += 1;
        } else if (typeof row.position === "number" && row.position > 0) {
          d.finishSum += row.position;
          d.finishCount += 1;
          if (row.position < d.bestFinish) d.bestFinish = row.position;
        }
        if (row.position === 1) {
          d.wins += 1;
          c.wins += 1;
        }
        if (row.position >= 1 && row.position <= 3) {
          d.podiums += 1;
          c.podiums += 1;
        }
        if (row.fastestLap) {
          d.fastestLaps += 1;
        }
        if (bestRiderPerCtor) {
          const prev = ctorBest.get(c.constructor);
          if (prev === undefined || pts > prev) ctorBest.set(c.constructor, pts);
        } else {
          c.points += pts;
        }
      }
      if (bestRiderPerCtor) {
        for (const [cname, pts] of ctorBest.entries()) {
          ctorsMap.get(cname).points += pts;
        }
      }
    }

    if (roundTouched) {
      watchedRoundsWithData += 1;
      lastWatchedRound = r;
      if (roundRacePts.size > 0 || roundSprintPts.size > 0) {
        const shortName = r.name.replace(/^GP (d'|de |du |des |de la )/, "").slice(0, 12);
        for (const d of driversMap.values()) {
          d.history.push({
            round: r.round,
            shortName,
            raceName: r.name,
            cumulative: Number(d.points.toFixed(2)),
            racePoints: roundRacePts.get(d.driverId) || 0,
            sprintPoints: roundSprintPts.get(d.driverId) || 0,
          });
        }
      }
    }
  }

  const drivers = [...driversMap.values()].sort(compareFinish).map((d, idx) => ({
    ...d,
    points: Number(d.points.toFixed(2)),
    position: idx + 1,
    avgFinish: d.finishCount > 0 ? Number((d.finishSum / d.finishCount).toFixed(1)) : null,
    bestFinish: d.bestFinish === 999 ? null : d.bestFinish,
  }));

  const constructors = [...ctorsMap.values()]
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (b.podiums !== a.podiums) return b.podiums - a.podiums;
      return a.constructor.localeCompare(b.constructor, "fr");
    })
    .map((c, idx) => ({
      ...c,
      points: Number(c.points.toFixed(2)),
      position: idx + 1,
    }));

  return { drivers, constructors, watchedRoundsCount: watchedRoundsWithData, lastWatchedRound };
}

export function computeStandings(series, rounds = [], watched = {}) {
  const current = _computeStandingsCore(series, rounds, watched, Infinity);
  const leaderPts = current.drivers[0]?.points || 0;
  const ctorLeaderPts = current.constructors[0]?.points || 0;

  let prevDriverPos = new Map();
  let prevCtorPos = new Map();
  if (current.lastWatchedRound && current.watchedRoundsCount > 1) {
    const prev = _computeStandingsCore(series, rounds, watched, current.lastWatchedRound.round - 1);
    prevDriverPos = new Map(prev.drivers.map((d) => [d.driverId, d.position]));
    prevCtorPos = new Map(prev.constructors.map((c) => [c.constructor, c.position]));
  }

  const drivers = current.drivers.map((d) => ({
    ...d,
    gapToLeader: Number((d.points - leaderPts).toFixed(2)),
    deltaPos: prevDriverPos.has(d.driverId) ? prevDriverPos.get(d.driverId) - d.position : 0,
  }));

  const constructors = current.constructors.map((c) => ({
    ...c,
    gapToLeader: Number((c.points - ctorLeaderPts).toFixed(2)),
    deltaPos: prevCtorPos.has(c.constructor) ? prevCtorPos.get(c.constructor) - c.position : 0,
  }));

  return {
    drivers,
    constructors,
    watchedRoundsCount: current.watchedRoundsCount,
    lastWatchedRound: current.lastWatchedRound,
  };
}

export function computeSpoilerCutoffUtc(rounds = [], watched = {}, nowUtc = new Date().toISOString()) {
  const nowMs = Date.parse(nowUtc);
  const sortedRounds = [...rounds].sort((a, b) => a.round - b.round);

  for (const r of sortedRounds) {
    const bufferHours = r.noteTimesLocal ? 10 : 2;
    const orderedKeys = [...getRoundSessionKeys(r)].sort((a, b) => {
      const am = r.sessions[a]?.startUtc ? Date.parse(r.sessions[a].startUtc) : NaN;
      const bm = r.sessions[b]?.startUtc ? Date.parse(r.sessions[b].startUtc) : NaN;
      if (Number.isFinite(am) && Number.isFinite(bm) && am !== bm) return am - bm;
      return SESSION_ORDER.indexOf(a) - SESSION_ORDER.indexOf(b);
    });
    for (const k of orderedKeys) {
      const s = r.sessions[k];
      if (!s) continue;
      const startMs = s.startUtc ? Date.parse(s.startUtc) : NaN;
      const started = Number.isFinite(startMs) && startMs <= nowMs;
      if ((s.hasResults || started) && !isSessionWatched(watched, r.round, k)) {
        const cutoffMs = Number.isFinite(startMs)
          ? startMs - bufferHours * HOUR_MS
          : nowMs - 24 * HOUR_MS;
        return {
          cutoffUtc: new Date(cutoffMs).toISOString(),
          blockingRound: r.round,
          blockingRoundName: r.name,
          blockingSession: k,
          blockingSessionLabel: SESSION_LABELS[k] || k,
        };
      }
    }
  }

  return {
    cutoffUtc: null,
    blockingRound: null,
    blockingRoundName: null,
    blockingSession: null,
    blockingSessionLabel: null,
  };
}

export function filterNewsAntiSpoiler(
  newsItems = [],
  series,
  rounds = [],
  watched = {},
  nowUtc = new Date().toISOString()
) {
  const cutoffInfo = computeSpoilerCutoffUtc(rounds, watched, nowUtc);
  const cutoffMs = cutoffInfo.cutoffUtc ? Date.parse(cutoffInfo.cutoffUtc) : null;
  let lockedCount = 0;

  const items = newsItems
    .filter((item) => !series || !item.series || item.series === series)
    .map((item) => {
      if (cutoffMs === null) {
        return { ...item, locked: false, lockReason: null };
      }
      const pubMs = item.publishedUtc ? Date.parse(item.publishedUtc) : NaN;
      const locked = !Number.isFinite(pubMs) || pubMs >= cutoffMs;
      if (locked) lockedCount += 1;
      return {
        ...item,
        locked,
        lockReason: locked
          ? `Publié après le début non vu de : ${cutoffInfo.blockingRoundName} (${cutoffInfo.blockingSessionLabel})`
          : null,
        blockingRound: locked ? cutoffInfo.blockingRound : null,
        blockingRoundName: locked ? cutoffInfo.blockingRoundName : null,
        blockingSession: locked ? cutoffInfo.blockingSession : null,
      };
    });

  return { cutoffInfo, items, lockedCount };
}

function isFrenchEntity(entity) {
  const nat = (entity.nationality || "").toLowerCase();
  if (nat === "french" || nat === "fr" || nat === "fra" || nat === "france") return true;
  const n = (entity.name || "").toLowerCase();
  return ["leclerc", "gasly", "ocon", "hadjar", "zarco", "quartararo"].some(
    (token) => token !== "leclerc" && n.includes(token)
  );
}

export function computeStats(series, rounds = [], watched = {}) {
  const standings = computeStandings(series, rounds, watched);
  const sortedRounds = [...rounds].sort((a, b) => a.round - b.round);

  const winnersSet = new Set();
  const polesSet = new Set();
  let totalRacesWatched = 0;
  let totalSprintsWatched = 0;
  let totalDnfs = 0;
  let wetRaces = 0;

  const overtakeCandidates = [];
  const duelMap = new Map(); // constructor -> { constructor, teamColor, drivers: Map, rounds: [] }

  for (const r of sortedRounds) {
    const qSess = r.sessions?.qualif;
    const qWatched = qSess?.hasResults && isSessionWatched(watched, r.round, "qualif");
    if (qWatched) {
      const p1 = qSess.results.find((x) => x.position === 1);
      if (p1) polesSet.add(p1.driverId);
    }

    const sSess = r.sessions?.sprint;
    if (sSess?.hasResults && isSessionWatched(watched, r.round, "sprint")) {
      totalSprintsWatched += 1;
    }

    const rSess = r.sessions?.race;
    const rWatched = rSess?.hasResults && isSessionWatched(watched, r.round, "race");
    if (rWatched) {
      totalRacesWatched += 1;
      const cond = (rSess.condition || "").toLowerCase();
      if (["wet", "rain", "damp", "mixed"].some((k) => cond.includes(k))) {
        wetRaces += 1;
      }
      for (const row of rSess.results) {
        if (row.position === 1) winnersSet.add(row.driverId);
        if (row.dnf) totalDnfs += 1;
        if (
          series === "f1" &&
          typeof row.grid === "number" &&
          row.grid > 0 &&
          typeof row.position === "number" &&
          !row.dnf
        ) {
          const gained = row.grid - row.position;
          if (gained > 0) {
            overtakeCandidates.push({
              driverId: row.driverId,
              name: row.name,
              code: row.code,
              number: row.number || 0,
              constructor: row.constructor,
              teamDisplay: resolveTeamMeta(series, row).teamDisplay,
              teamColor: resolveTeamMeta(series, row).teamColor,
              round: r.round,
              roundName: r.name,
              grid: row.grid,
              finish: row.position,
              gained,
            });
          }
        }
      }
    }

    // F1 teammate duels
    if (series === "f1" && (qWatched || rWatched)) {
      if (qWatched) {
        const byCtor = new Map();
        for (const row of qSess.results) {
          const arr = byCtor.get(row.constructor) || [];
          arr.push(row);
          byCtor.set(row.constructor, arr);
        }
        for (const [cname, rows] of byCtor.entries()) {
          if (rows.length !== 2) continue;
          const [d1, d2] = [...rows].sort((a, b) => a.driverId.localeCompare(b.driverId));
          const key = `${cname}|${d1.driverId}|${d2.driverId}`;
          if (!duelMap.has(key)) {
            duelMap.set(key, {
              constructor: cname,
              teamColor: d1.teamColor,
              a: { driverId: d1.driverId, name: d1.name, code: d1.code, qualWins: 0, raceWins: 0, points: 0 },
              b: { driverId: d2.driverId, name: d2.name, code: d2.code, qualWins: 0, raceWins: 0, points: 0 },
            });
          }
          const entry = duelMap.get(key);
          if (d1.position < d2.position) entry.a.qualWins += 1;
          else if (d2.position < d1.position) entry.b.qualWins += 1;
        }
      }
      if (rWatched) {
        const byCtor = new Map();
        for (const row of rSess.results) {
          const arr = byCtor.get(row.constructor) || [];
          arr.push(row);
          byCtor.set(row.constructor, arr);
        }
        for (const [cname, rows] of byCtor.entries()) {
          if (rows.length !== 2) continue;
          const [d1, d2] = [...rows].sort((a, b) => a.driverId.localeCompare(b.driverId));
          const key = `${cname}|${d1.driverId}|${d2.driverId}`;
          if (!duelMap.has(key)) {
            duelMap.set(key, {
              constructor: cname,
              teamColor: d1.teamColor,
              a: { driverId: d1.driverId, name: d1.name, code: d1.code, qualWins: 0, raceWins: 0, points: 0 },
              b: { driverId: d2.driverId, name: d2.name, code: d2.code, qualWins: 0, raceWins: 0, points: 0 },
            });
          }
          const entry = duelMap.get(key);
          entry.a.points = Number((entry.a.points + Number(d1.points || 0)).toFixed(2));
          entry.b.points = Number((entry.b.points + Number(d2.points || 0)).toFixed(2));
          const p1 = d1.position ?? 999;
          const p2 = d2.position ?? 999;
          if (!d1.dnf && d2.dnf) entry.a.raceWins += 1;
          else if (!d2.dnf && d1.dnf) entry.b.raceWins += 1;
          else if (!d1.dnf && !d2.dnf && p1 < p2) entry.a.raceWins += 1;
          else if (!d1.dnf && !d2.dnf && p2 < p1) entry.b.raceWins += 1;
        }
      }
    }
  }

  // Progression series: Top 6 + always Charles Leclerc in F1
  const selectedDrivers = standings.drivers.slice(0, 6);
  if (series === "f1") {
    const leclerc = standings.drivers.find((d) => d.name.toLowerCase().includes("leclerc"));
    if (leclerc && !selectedDrivers.some((d) => d.driverId === leclerc.driverId)) {
      selectedDrivers.push(leclerc);
    }
  }

  const progression = selectedDrivers.map((d) => ({
    driverId: d.driverId,
    code: d.code,
    name: d.name,
    number: d.number,
    constructor: d.constructor,
    teamDisplay: d.teamDisplay,
    teamColor: d.teamColor,
    constructorColor: d.constructorColor,
    isSatellite: d.isSatellite,
    isLeclerc: series === "f1" && d.name.toLowerCase().includes("leclerc"),
    pointsByRound: d.history,
  }));

  // Deduplicate duels by constructor keeping the pair with the most sessions compared
  const bestDuelByCtor = new Map();
  for (const duel of duelMap.values()) {
    const total = duel.a.qualWins + duel.b.qualWins + duel.a.raceWins + duel.b.raceWins;
    const prev = bestDuelByCtor.get(duel.constructor);
    if (!prev || total > prev.total) {
      bestDuelByCtor.set(duel.constructor, { ...duel, total });
    }
  }
  const teammateDuels = [...bestDuelByCtor.values()].sort(
    (x, y) => y.a.points + y.b.points - (x.a.points + x.b.points)
  );

  const biggestOvertakes = overtakeCandidates
    .sort((a, b) => b.gained - a.gained || a.finish - b.finish)
    .slice(0, 8);

  const frenchFocus = standings.drivers.filter(isFrenchEntity);
  const leclercRow =
    series === "f1" ? standings.drivers.find((d) => d.name.toLowerCase().includes("leclerc")) || null : null;

  return {
    watchedRoundsCount: standings.watchedRoundsCount,
    totalRounds: rounds.length,
    hasAnySprint: rounds.some((r) => roundHasSprint(r)),
    lastRoundName: standings.lastWatchedRound?.name || null,
    kpis: {
      totalRacesWatched,
      totalSprintsWatched,
      distinctWinners: winnersSet.size,
      distinctPoleSitters: polesSet.size,
      totalDnfs,
      wetRaces,
    },
    standings,
    progression,
    teammateDuels,
    biggestOvertakes,
    frenchFocus,
    leclercSpotlight: leclercRow,
  };
}

export function scorePronos(rounds = [], watched = {}, pronosByPlayer = {}, players = ["stouf", "jacques"]) {
  const byRound = {};
  const totals = {};
  for (const p of players) {
    totals[p] = {
      player: p,
      totalPoints: 0,
      exactPoles: 0,
      exactSprints: 0,
      exactPodiums: 0,
      exactOrderBonuses: 0,
      scoredRounds: 0,
    };
  }

  for (const r of [...rounds].sort((a, b) => a.round - b.round)) {
    const hasSprint = roundHasSprint(r);
    const qSess = r.sessions?.qualif;
    const sSess = hasSprint ? r.sessions.sprint : null;
    const rSess = r.sessions?.race;
    const revealedQualif = Boolean(qSess?.hasResults && isSessionWatched(watched, r.round, "qualif"));
    const revealedSprint = Boolean(hasSprint && sSess?.hasResults && isSessionWatched(watched, r.round, "sprint"));
    const revealedRace = Boolean(rSess?.hasResults && isSessionWatched(watched, r.round, "race"));

    const actualPole = revealedQualif ? qSess.results.find((x) => x.position === 1)?.driverId : null;
    const actualSprintP1 = revealedSprint ? sSess.results.find((x) => x.position === 1)?.driverId : null;
    const actualP1 = revealedRace ? rSess.results.find((x) => x.position === 1)?.driverId : null;
    const actualP2 = revealedRace ? rSess.results.find((x) => x.position === 2)?.driverId : null;
    const actualP3 = revealedRace ? rSess.results.find((x) => x.position === 3)?.driverId : null;
    const podiumSet = new Set([actualP1, actualP2, actualP3].filter(Boolean));

    const roundScores = {};
    for (const p of players) {
      const pick = pronosByPlayer?.[p]?.[String(r.round)] || null;
      let polePts = 0;
      let sprintPts = 0;
      let racePts = 0;
      let exactOrder = false;
      let podiumHits = 0;

      if (pick) {
        if (revealedQualif && actualPole && pick.pole && pick.pole === actualPole) {
          polePts = 3;
          totals[p].exactPoles += 1;
        }
        if (hasSprint && revealedSprint && actualSprintP1 && pick.sprint && pick.sprint === actualSprintP1) {
          sprintPts = 3;
          totals[p].exactSprints += 1;
        }
        if (revealedRace && actualP1 && actualP2 && actualP3) {
          const picks = [
            { id: pick.p1, actual: actualP1 },
            { id: pick.p2, actual: actualP2 },
            { id: pick.p3, actual: actualP3 },
          ];
          let exactCount = 0;
          for (const slot of picks) {
            if (!slot.id) continue;
            if (slot.id === slot.actual) {
              racePts += 5;
              exactCount += 1;
              podiumHits += 1;
            } else if (podiumSet.has(slot.id)) {
              racePts += 2;
              podiumHits += 1;
            }
          }
          if (exactCount === 3) {
            racePts += 5;
            exactOrder = true;
            totals[p].exactOrderBonuses += 1;
          }
          totals[p].exactPodiums += exactCount;
          totals[p].scoredRounds += 1;
        }
      }

      const sum = polePts + sprintPts + racePts;
      totals[p].totalPoints += sum;
      roundScores[p] = {
        hasPick: Boolean(pick && (pick.pole || (hasSprint && pick.sprint) || pick.p1 || pick.p2 || pick.p3)),
        polePts,
        sprintPts,
        racePts,
        exactOrder,
        podiumHits,
        total: sum,
      };
    }

    byRound[String(r.round)] = {
      hasSprint,
      revealedQualif,
      revealedSprint,
      revealedRace,
      scores: roundScores,
    };
  }

  const leaderboard = players
    .map((p) => totals[p])
    .sort((a, b) => b.totalPoints - a.totalPoints || b.exactPodiums - a.exactPodiums);

  return { leaderboard, byRound };
}

export function getNextUpcomingSession(rounds = [], nowUtc = new Date().toISOString()) {
  const nowMs = Date.parse(nowUtc);
  let best = null;
  for (const r of rounds) {
    for (const k of getRoundSessionKeys(r)) {
      const s = r.sessions[k];
      if (!s || s.hasResults || !s.startUtc) continue;
      const ms = Date.parse(s.startUtc);
      if (!Number.isFinite(ms) || ms <= nowMs) continue;
      if (!best || ms < best.ms) {
        best = {
          ms,
          round: r.round,
          roundName: r.name,
          circuit: r.circuit,
          country: r.country,
          sessionKey: k,
          sessionLabel: SESSION_LABELS[k] || k,
          startUtc: s.startUtc,
          timesEstimated: Boolean(s.timesEstimated || r.timesEstimated),
        };
      }
    }
  }
  return best;
}

export function getUnwatchedAvailableRounds(rounds = [], watched = {}) {
  return [...rounds]
    .sort((a, b) => a.round - b.round)
    .filter((r) =>
      getRoundSessionKeys(r).some((k) => r.sessions[k]?.hasResults && !isSessionWatched(watched, r.round, k))
    );
}
