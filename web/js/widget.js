import {
  getNextUpcomingSession,
  getUnwatchedAvailableRounds,
} from "./spoiler-engine.js";
import { loadWatchedMap } from "./storage.js";

function formatShortCountdown(msDiff) {
  if (msDiff <= 0) return "En cours";
  const totalMin = Math.floor(msDiff / 60000);
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `J-${days} · ${hours}h`;
  return `${hours}h ${String(mins).padStart(2, "0")}m`;
}

function formatParisShort(iso) {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      timeZone: "Europe/Paris",
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

async function fetchJson(path) {
  const r = await fetch(path, { cache: "no-store" });
  if (!r.ok) throw new Error(path);
  return r.json();
}

async function renderWidget() {
  const grid = document.getElementById("widgetGrid");
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  const specs = [
    { key: "f1", label: "F1", color: "#E10600" },
    { key: "motogp", label: "MotoGP", color: "#F97316" },
  ];

  const html = [];
  for (const sp of specs) {
    try {
      const [d26, d27] = await Promise.all([
        fetchJson(`./data/${sp.key}_2026.json`),
        fetchJson(`./data/${sp.key}_2027.json`),
      ]);
      const w26 = loadWatchedMap(sp.key, 2026, d26.rounds);
      const unwatched26 = getUnwatchedAvailableRounds(d26.rounds, w26);
      const next27 = getNextUpcomingSession(d27.rounds, nowIso);
      const nextExc = unwatched26[0]?.excitement || null;

      html.push(`
        <a class="w-col" href="./index.html?series=${sp.key}">
          <div class="w-series">
            <span><span class="dot" style="background:${sp.color}"></span>${sp.label}</span>
            ${nextExc ? `<span class="w-stars">${nextExc.rating.toFixed(1)}★</span>` : ""}
          </div>
          ${
            next27
              ? `<div class="w-gp">${next27.roundName}</div>
                 <div class="w-sub">${next27.sessionLabel} · ${formatParisShort(next27.startUtc)}</div>
                 <div class="w-cd">${formatShortCountdown(Date.parse(next27.startUtc) - nowMs)}</div>`
              : `<div class="w-gp">Hors saison</div><div class="w-sub">Calendrier prêt</div>`
          }
          ${
            unwatched26.length > 0
              ? `<span class="w-badge warn">${unwatched26.length} GP 2026 non vu${unwatched26.length > 1 ? "s" : ""}</span>`
              : `<span class="w-badge ok">À jour · 0 spoiler</span>`
          }
        </a>
      `);
    } catch {
      html.push(`<div class="w-col"><div class="w-gp">${sp.label}</div><div class="w-sub">Données indisponibles</div></div>`);
    }
  }
  grid.innerHTML = html.join("");
}

renderWidget();
setInterval(renderWidget, 60000);
