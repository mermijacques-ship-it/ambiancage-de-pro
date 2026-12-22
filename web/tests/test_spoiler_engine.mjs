import assert from "node:assert/strict";
import test from "node:test";
import {
  computeSpoilerCutoffUtc,
  computeStandings,
  computeStats,
  filterNewsAntiSpoiler,
  getDefaultWatchedState,
  resolveTeamMeta,
  roundHasSprint,
  scorePronos,
} from "../js/spoiler-engine.js";

const F1_FIXTURE = [
  {
    round: 1,
    name: "GP d'Australie",
    hasSprint: false,
    sessions: {
      qualif: {
        startUtc: "2026-03-07T05:00:00Z",
        hasResults: true,
        results: [
          { position: 1, driverId: "leclerc", code: "LEC", number: 16, name: "Charles Leclerc", nationality: "Monegasque", constructor: "Ferrari", teamColor: "#E8002D" },
          { position: 2, driverId: "hamilton", code: "HAM", number: 44, name: "Lewis Hamilton", nationality: "British", constructor: "Ferrari", teamColor: "#E8002D" },
          { position: 3, driverId: "antonelli", code: "ANT", number: 12, name: "Kimi Antonelli", nationality: "Italian", constructor: "Mercedes", teamColor: "#27F4D2" },
        ],
      },
      race: {
        startUtc: "2026-03-08T04:00:00Z",
        hasResults: true,
        results: [
          { position: 1, grid: 1, driverId: "leclerc", code: "LEC", number: 16, name: "Charles Leclerc", nationality: "Monegasque", constructor: "Ferrari", teamColor: "#E8002D", points: 25, dnf: false, fastestLap: true },
          { position: 2, grid: 3, driverId: "antonelli", code: "ANT", number: 12, name: "Kimi Antonelli", nationality: "Italian", constructor: "Mercedes", teamColor: "#27F4D2", points: 18, dnf: false, fastestLap: false },
          { position: 3, grid: 2, driverId: "hamilton", code: "HAM", number: 44, name: "Lewis Hamilton", nationality: "British", constructor: "Ferrari", teamColor: "#E8002D", points: 15, dnf: false, fastestLap: false },
        ],
      },
    },
  },
  {
    round: 2,
    name: "GP de Chine",
    hasSprint: true,
    sessions: {
      qualif: {
        startUtc: "2026-03-14T07:00:00Z",
        hasResults: true,
        results: [
          { position: 1, driverId: "antonelli", code: "ANT", number: 12, name: "Kimi Antonelli", nationality: "Italian", constructor: "Mercedes", teamColor: "#27F4D2" },
          { position: 2, driverId: "leclerc", code: "LEC", number: 16, name: "Charles Leclerc", nationality: "Monegasque", constructor: "Ferrari", teamColor: "#E8002D" },
        ],
      },
      sprint: {
        startUtc: "2026-03-14T03:00:00Z",
        hasResults: true,
        results: [
          { position: 1, driverId: "antonelli", code: "ANT", number: 12, name: "Kimi Antonelli", nationality: "Italian", constructor: "Mercedes", teamColor: "#27F4D2", points: 8, dnf: false },
          { position: 2, driverId: "leclerc", code: "LEC", number: 16, name: "Charles Leclerc", nationality: "Monegasque", constructor: "Ferrari", teamColor: "#E8002D", points: 7, dnf: false },
        ],
      },
      race: {
        startUtc: "2026-03-15T07:00:00Z",
        hasResults: true,
        results: [
          { position: 1, grid: 1, driverId: "antonelli", code: "ANT", number: 12, name: "Kimi Antonelli", nationality: "Italian", constructor: "Mercedes", teamColor: "#27F4D2", points: 25, dnf: false },
          { position: 2, grid: 4, driverId: "leclerc", code: "LEC", number: 16, name: "Charles Leclerc", nationality: "Monegasque", constructor: "Ferrari", teamColor: "#E8002D", points: 18, dnf: false },
        ],
      },
    },
  },
];

const MOTOGP_FIXTURE = [
  {
    round: 1,
    name: "GP de Thaïlande",
    hasSprint: true,
    noteTimesLocal: true,
    sessions: {
      qualif: { startUtc: "2026-02-28T11:15:00Z", hasResults: true, results: [{ position: 1, driverId: "bez", code: "BEZ", number: 72, name: "Marco Bezzecchi", constructor: "Aprilia", teamColor: "#A855F7" }] },
      sprint: {
        startUtc: "2026-02-28T15:00:00Z",
        hasResults: true,
        results: [
          { position: 1, driverId: "bez", code: "BEZ", number: 72, name: "Marco Bezzecchi", constructor: "Aprilia", teamColor: "#A855F7", points: 12, dnf: false },
          { position: 2, driverId: "mar", code: "MAR", number: 89, name: "Jorge Martín", constructor: "Aprilia", teamColor: "#A855F7", points: 9, dnf: false },
          { position: 3, driverId: "mm93", code: "MAR", number: 93, name: "Marc Márquez", constructor: "Ducati", teamColor: "#E10600", points: 7, dnf: false },
        ],
      },
      race: {
        startUtc: "2026-03-01T15:00:00Z",
        hasResults: true,
        condition: "Wet",
        results: [
          { position: 1, driverId: "mar", code: "MAR", number: 89, name: "Jorge Martín", constructor: "Aprilia", teamColor: "#A855F7", points: 25, dnf: false },
          { position: 2, driverId: "bez", code: "BEZ", number: 72, name: "Marco Bezzecchi", constructor: "Aprilia", teamColor: "#A855F7", points: 20, dnf: false },
          { position: 3, driverId: "mm93", code: "MAR", number: 93, name: "Marc Márquez", constructor: "Ducati", teamColor: "#E10600", points: 16, dnf: false },
        ],
      },
    },
  },
];

test("default 2026 demo leaves last 3 rounds unwatched", () => {
  const five = [1, 2, 3, 4, 5].map((n) => ({
    round: n,
    sessions: { qualif: { hasResults: true }, race: { hasResults: true } },
  }));
  const w = getDefaultWatchedState("f1", 2026, five);
  assert.equal(w["1"].race, true);
  assert.equal(w["2"].race, true);
  assert.equal(w["3"].race, false);
  assert.equal(w["4"].race, false);
  assert.equal(w["5"].race, false);
});

test("anti-spoiler standings ignore unwatched rounds completely", () => {
  const watchedOnlyR1 = {
    "1": { qualif: true, race: true },
    "2": { qualif: false, sprint: false, race: false },
  };
  const st = computeStandings("f1", F1_FIXTURE, watchedOnlyR1);
  assert.equal(st.drivers[0].driverId, "leclerc");
  assert.equal(st.drivers[0].points, 25);
  assert.equal(st.constructors.find((c) => c.constructor === "Ferrari").points, 40);

  const watchedAll = {
    "1": { qualif: true, race: true },
    "2": { qualif: true, sprint: true, race: true },
  };
  const stAll = computeStandings("f1", F1_FIXTURE, watchedAll);
  assert.equal(stAll.drivers[0].driverId, "antonelli");
  assert.equal(stAll.drivers[0].points, 51);
  assert.equal(stAll.drivers[0].deltaPos, 1); // jumped from P2 to P1
});

test("MotoGP constructor standings count ONLY top rider per session", () => {
  const watched = { "1": { qualif: true, sprint: true, race: true } };
  const st = computeStandings("motogp", MOTOGP_FIXTURE, watched);
  assert.equal(st.constructors[0].constructor, "Aprilia");
  assert.equal(st.constructors[0].points, 37); // 12 (sprint) + 25 (race), NOT 66
  assert.equal(st.constructors[1].constructor, "Ducati");
  assert.equal(st.constructors[1].points, 23);
  assert.equal(st.drivers.find((d) => d.driverId === "mar").points, 34);
  assert.equal(st.drivers.find((d) => d.driverId === "bez").points, 32);
});

test("spoiler cutoff and RSS news shielding hide post-session articles", () => {
  const watchedOnlyR1 = {
    "1": { qualif: true, race: true },
    "2": { qualif: false, sprint: false, race: false },
  };
  const cutoff = computeSpoilerCutoffUtc(F1_FIXTURE, watchedOnlyR1, "2026-03-20T12:00:00Z");
  assert.equal(cutoff.blockingRound, 2);
  // Sprint starts chronologically at 03:00Z before qualif (07:00Z) -> cutoff must be 01:00Z
  assert.equal(cutoff.blockingSession, "sprint");
  assert.equal(cutoff.cutoffUtc, "2026-03-14T01:00:00.000Z");

  const news = [
    { id: "old", series: "f1", title: "Analyse Australie", publishedUtc: "2026-03-10T10:00:00Z" },
    { id: "new", series: "f1", title: "Antonelli écrase la Chine !", publishedUtc: "2026-03-15T10:00:00Z" },
  ];
  const filtered = filterNewsAntiSpoiler(news, "f1", F1_FIXTURE, watchedOnlyR1, "2026-03-20T12:00:00Z");
  assert.equal(filtered.lockedCount, 1);
  assert.equal(filtered.items[0].locked, false);
  assert.equal(filtered.items[1].locked, true);
});

test("stats compute teammate duels, overtakes and Leclerc spotlight safely", () => {
  const watchedOnlyR1 = {
    "1": { qualif: true, race: true },
    "2": { qualif: false, sprint: false, race: false },
  };
  const stats = computeStats("f1", F1_FIXTURE, watchedOnlyR1);
  assert.equal(stats.kpis.totalRacesWatched, 1);
  assert.equal(stats.leclercSpotlight.wins, 1);
  assert.equal(stats.biggestOvertakes[0].driverId, "antonelli");
  assert.equal(stats.biggestOvertakes[0].gained, 1);
  const ferrariDuel = stats.teammateDuels.find((d) => d.constructor === "Ferrari");
  assert.ok(ferrariDuel);
  assert.equal(ferrariDuel.a.qualWins + ferrariDuel.b.qualWins, 1);
});

test("pronos points remain hidden until qualif and race are watched", () => {
  const pronos = {
    stouf: { "1": { pole: "leclerc", p1: "leclerc", p2: "antonelli", p3: "hamilton" } }, // 3 + 5+5+5 + 5 = 23
    jacques: { "1": { pole: "antonelli", p1: "antonelli", p2: "leclerc", p3: "hamilton" } }, // 0 + 2+2+5 = 9
  };
  const unwatched = { "1": { qualif: false, race: false } };
  const s0 = scorePronos(F1_FIXTURE.slice(0, 1), unwatched, pronos);
  assert.equal(s0.leaderboard[0].totalPoints, 0);

  const watched = { "1": { qualif: true, race: true } };
  const s1 = scorePronos(F1_FIXTURE.slice(0, 1), watched, pronos);
  assert.equal(s1.leaderboard[0].player, "stouf");
  assert.equal(s1.leaderboard[0].totalPoints, 23);
  assert.equal(s1.leaderboard[1].player, "jacques");
  assert.equal(s1.leaderboard[1].totalPoints, 9);
});

test("MotoGP satellite teams use satellite display/color while constructors keep parent color", () => {
  const trackhouse = resolveTeamMeta("motogp", {
    team: "SuperFile Trackhouse MotoGP Team",
    constructor: "Aprilia",
  });
  assert.equal(trackhouse.isSatellite, true);
  assert.equal(trackhouse.teamDisplay, "Trackhouse (Aprilia)");
  assert.equal(trackhouse.teamColor, "#0EA5E9");
  assert.equal(trackhouse.constructorColor, "#A855F7");

  const vr46 = resolveTeamMeta("motogp", {
    team: "Pertamina Enduro VR46 Racing Team",
    constructor: "Ducati",
  });
  assert.equal(vr46.isSatellite, true);
  assert.equal(vr46.teamDisplay, "VR46 (Ducati)");
  assert.equal(vr46.teamColor, "#FACC15");
  assert.equal(vr46.constructorColor, "#E10600");

  const fixture = [
    {
      round: 1,
      name: "GP Test",
      hasSprint: true,
      sessions: {
        race: {
          hasResults: true,
          results: [
            {
              position: 1,
              driverId: "ogu",
              code: "OGU",
              number: 79,
              name: "Ai Ogura",
              constructor: "Aprilia",
              team: "SuperFile Trackhouse MotoGP Team",
              points: 25,
              dnf: false,
            },
            {
              position: 2,
              driverId: "dig",
              code: "GIA",
              number: 49,
              name: "Fabio Di Giannantonio",
              constructor: "Ducati",
              team: "Pertamina Enduro VR46 Racing Team",
              points: 20,
              dnf: false,
            },
          ],
        },
      },
    },
  ];
  const st = computeStandings("motogp", fixture, { "1": { race: true } });
  assert.equal(st.drivers[0].teamDisplay, "Trackhouse (Aprilia)");
  assert.equal(st.drivers[0].teamColor, "#0EA5E9");
  assert.equal(st.drivers[1].teamDisplay, "VR46 (Ducati)");
  assert.equal(st.drivers[1].teamColor, "#FACC15");
  assert.equal(st.constructors.find((c) => c.constructor === "Aprilia").teamColor, "#A855F7");
  assert.equal(st.constructors.find((c) => c.constructor === "Ducati").teamColor, "#E10600");
});

test("scorePronos awards Sprint +3 only on real Sprint rounds once sprint is watched", () => {
  assert.equal(roundHasSprint(F1_FIXTURE[0]), false);
  assert.equal(roundHasSprint(F1_FIXTURE[1]), true);

  const pronos = {
    stouf: {
      "1": { sprint: "leclerc", p1: "leclerc" }, // R1 has NO sprint -> sprint ignored
      "2": { sprint: "antonelli" }, // R2 HAS sprint -> +3 once watched
    },
    jacques: {
      "2": { sprint: "leclerc" },
    },
  };

  const beforeSprint = {
    "1": { qualif: true, race: true },
    "2": { qualif: true, sprint: false, race: false },
  };
  const s0 = scorePronos(F1_FIXTURE, beforeSprint, pronos);
  assert.equal(s0.byRound["1"].hasSprint, false);
  assert.equal(s0.byRound["1"].scores.stouf.sprintPts, 0);
  assert.equal(s0.byRound["2"].hasSprint, true);
  assert.equal(s0.byRound["2"].revealedSprint, false);
  assert.equal(s0.byRound["2"].scores.stouf.sprintPts, 0);
  assert.equal(s0.leaderboard.find((x) => x.player === "stouf").exactSprints, 0);

  const afterSprint = {
    "1": { qualif: true, race: true },
    "2": { qualif: true, sprint: true, race: false },
  };
  const s1 = scorePronos(F1_FIXTURE, afterSprint, pronos);
  assert.equal(s1.byRound["2"].revealedSprint, true);
  assert.equal(s1.byRound["2"].scores.stouf.sprintPts, 3);
  assert.equal(s1.byRound["2"].scores.jacques.sprintPts, 0);
  assert.equal(s1.leaderboard.find((x) => x.player === "stouf").exactSprints, 1);
  assert.equal(s1.leaderboard.find((x) => x.player === "stouf").totalPoints, 8); // 5 (R1 P1) + 3 (R2 Sprint)
});
