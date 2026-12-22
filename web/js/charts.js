/**
 * Crisp responsive SVG charts for "Ambiançage de pro".
 * Obsidian spatial telemetry style (A1/A2 palette): matte #13161E surfaces,
 * subtle hairlines, leader area fade, and crisp disambiguated right-edge labels.
 */

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderProgressionChart(container, progression = [], options = {}) {
  if (!container) return;
  const activeSeries = progression.filter((p) => p.pointsByRound && p.pointsByRound.length > 0);
  if (!activeSeries.length) {
    container.innerHTML = `<div class="empty-state-inline">Coche au moins un Grand Prix avec résultat pour tracer l'évolution des points.</div>`;
    return;
  }

  const rounds = activeSeries[0].pointsByRound.map((pt) => pt.round);
  const maxPts = Math.max(
    10,
    ...activeSeries.flatMap((p) => p.pointsByRound.map((pt) => pt.cumulative))
  );
  const yMax = Math.ceil(maxPts / 50) * 50 || 50;

  const W = 680;
  const H = 264;
  const padL = 42;
  const padR = 64;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xOf = (idx) =>
    rounds.length <= 1 ? padL + plotW / 2 : padL + (idx / (rounds.length - 1)) * plotW;
  const yOf = (val) => padT + plotH - (val / yMax) * plotH;

  // Gridlines (4 horizontal steps)
  let gridSvg = "";
  const ySteps = 4;
  for (let i = 0; i <= ySteps; i += 1) {
    const val = Math.round((yMax / ySteps) * i);
    const y = yOf(val);
    gridSvg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="#1E2330" stroke-width="1" />`;
    gridSvg += `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#8E97AB" font-size="11" class="svg-num">${val}</text>`;
  }

  // X ticks
  const tickStep = Math.max(1, Math.ceil(rounds.length / 8));
  let xTicksSvg = "";
  rounds.forEach((rnd, idx) => {
    if (idx % tickStep === 0 || idx === rounds.length - 1) {
      const x = xOf(idx);
      xTicksSvg += `<text x="${x.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="#8E97AB" font-size="11" class="svg-num">R${rnd}</text>`;
    }
  });

  // Disambiguate colliding driver codes (e.g. MotoGP Marquez #93 vs Martin #89)
  const codeFreq = new Map();
  for (const p of activeSeries) {
    codeFreq.set(p.code, (codeFreq.get(p.code) || 0) + 1);
  }
  const displayCode = (p) =>
    codeFreq.get(p.code) > 1 && p.number ? `${p.code}${p.number}` : p.code;

  // Compute end labels with collision avoidance
  const endLabels = activeSeries
    .map((p) => {
      const last = p.pointsByRound[p.pointsByRound.length - 1];
      return {
        driverId: p.driverId,
        code: displayCode(p),
        color: p.teamColor,
        pts: last.cumulative,
        y: yOf(last.cumulative),
        isLeclerc: p.isLeclerc,
      };
    })
    .sort((a, b) => a.y - b.y);

  const minGap = 14;
  for (let i = 1; i < endLabels.length; i += 1) {
    if (endLabels[i].y - endLabels[i - 1].y < minGap) {
      endLabels[i].y = endLabels[i - 1].y + minGap;
    }
  }
  const maxLabelY = H - padB + 4;
  for (let i = endLabels.length - 1; i >= 0; i -= 1) {
    if (endLabels[i].y > maxLabelY) {
      endLabels[i].y = maxLabelY - (endLabels.length - 1 - i) * minGap;
    }
  }

  const labelById = new Map(endLabels.map((l) => [l.driverId, l]));

  // Area gradient beneath leader series
  const leader = activeSeries[0];
  const leaderColor = leader.teamColor || "#E10600";
  const gradId = `leaderFade_${Math.abs(leaderColor.split("").reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) % 9999}`;
  const leaderPtsArr = leader.pointsByRound.map((pt, idx) => `${xOf(idx).toFixed(1)},${yOf(pt.cumulative).toFixed(1)}`);
  const firstX = xOf(0).toFixed(1);
  const lastX = xOf(leader.pointsByRound.length - 1).toFixed(1);
  const baseY = (padT + plotH).toFixed(1);
  const leaderAreaSvg = `
    <defs>
      <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${esc(leaderColor)}" stop-opacity="0.22" />
        <stop offset="100%" stop-color="${esc(leaderColor)}" stop-opacity="0.01" />
      </linearGradient>
    </defs>
    <polygon points="${firstX},${baseY} ${leaderPtsArr.join(" ")} ${lastX},${baseY}" fill="url(#${gradId})" />
  `;

  // Keep distinct strokes if riders/drivers share same color
  const colorCounts = new Map();
  const linesSvg = activeSeries
    .map((p, sIdx) => {
      const seen = colorCounts.get(p.teamColor) || 0;
      colorCounts.set(p.teamColor, seen + 1);
      const dash = seen > 0 ? 'stroke-dasharray="5 3"' : "";
      const ptsStr = p.pointsByRound
        .map((pt, idx) => `${xOf(idx).toFixed(1)},${yOf(pt.cumulative).toFixed(1)}`)
        .join(" ");
      const lastPt = p.pointsByRound[p.pointsByRound.length - 1];
      const lx = xOf(p.pointsByRound.length - 1);
      const ly = yOf(lastPt.cumulative);
      const label = labelById.get(p.driverId);
      const sw = sIdx === 0 || p.isLeclerc ? 2.6 : 1.9;
      return `
        <g class="chart-series" data-driver="${esc(p.driverId)}">
          <polyline fill="none" stroke="${esc(p.teamColor)}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" ${dash} points="${ptsStr}" opacity="0.95" />
          <circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="${sIdx === 0 || p.isLeclerc ? 4.2 : 3.1}" fill="${esc(p.teamColor)}" stroke="#13161E" stroke-width="1.5" />
          <text x="${(W - padR + 9).toFixed(1)}" y="${(label.y + 4).toFixed(1)}" fill="${esc(p.teamColor)}" font-size="11" font-weight="700" class="svg-num">${esc(label.code)}</text>
        </g>`;
    })
    .join("");

  const legendHtml = activeSeries
    .map((p) => {
      const last = p.pointsByRound[p.pointsByRound.length - 1];
      const extraClass = p.isLeclerc ? " is-leclerc" : "";
      return `
        <button type="button" class="chart-legend-item${extraClass}" data-focus-driver="${esc(p.driverId)}" title="${esc(p.name)} · ${esc(p.teamDisplay || p.constructor)}">
          <span class="team-dot" style="background:${esc(p.teamColor)}"></span>
          <span>${esc(displayCode(p))}${p.isLeclerc && !displayCode(p).includes("16") ? " #16" : ""}</span>
          <strong class="num">${last.cumulative}</strong>
        </button>`;
    })
    .join("");

  container.innerHTML = `
    <div class="chart-wrap">
      <svg viewBox="0 0 ${W} ${H}" class="progression-svg" role="img" aria-label="Évolution des points au championnat">
        ${leaderAreaSvg}
        ${gridSvg}
        ${xTicksSvg}
        <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="#283042" stroke-width="1" />
        ${linesSvg}
        <line id="chartCrosshair" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" stroke="#647088" stroke-width="1" stroke-dasharray="3 3" opacity="0" />
      </svg>
      <div class="chart-tooltip" hidden></div>
    </div>
    <div class="chart-legend">${legendHtml}</div>
  `;

  // Highlight driver on legend tap
  let focused = options.highlightDriverId || null;
  const seriesGroups = container.querySelectorAll(".chart-series");
  const legendBtns = container.querySelectorAll(".chart-legend-item");

  function applyFocus() {
    seriesGroups.forEach((g) => {
      const match = !focused || g.dataset.driver === focused;
      g.style.opacity = match ? "1" : "0.18";
    });
    legendBtns.forEach((b) => {
      b.classList.toggle("active", focused === b.dataset.focusDriver);
    });
  }
  applyFocus();

  legendBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.focusDriver;
      focused = focused === id ? null : id;
      applyFocus();
    });
  });

  // Pointer scrubbing tooltip
  const svg = container.querySelector(".progression-svg");
  const tooltip = container.querySelector(".chart-tooltip");
  const crosshair = container.querySelector("#chartCrosshair");

  function updateTooltip(clientX) {
    const rect = svg.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * W;
    const ratio = Math.max(0, Math.min(1, (relX - padL) / plotW));
    const idx = rounds.length <= 1 ? 0 : Math.round(ratio * (rounds.length - 1));
    const cx = xOf(idx);
    crosshair.setAttribute("x1", cx.toFixed(1));
    crosshair.setAttribute("x2", cx.toFixed(1));
    crosshair.setAttribute("opacity", "1");

    const refPt = activeSeries[0].pointsByRound[idx];
    const hasSprintPts = activeSeries.some((p) => Number(p.pointsByRound[idx]?.sprintPoints || 0) > 0);
    const rowsHtml = activeSeries
      .map((p) => {
        const pt = p.pointsByRound[idx];
        const spr = Number(pt?.sprintPoints || 0);
        const rac = Number(pt?.racePoints || 0);
        const detail = hasSprintPts && spr > 0 ? ` <span class="tt-sub">(+${spr}S/+${rac}C)</span>` : "";
        return `<div class="tt-row"><span class="team-dot" style="background:${esc(p.teamColor)}"></span><span>${esc(displayCode(p))}</span><strong class="num">${pt ? pt.cumulative : 0}${detail}</strong></div>`;
      })
      .join("");
    tooltip.innerHTML = `<div class="tt-head">R${refPt.round} · ${esc(refPt.shortName)}${hasSprintPts ? " · Week-end Sprint" : ""}</div>${rowsHtml}`;
    tooltip.hidden = false;
  }

  svg.addEventListener("pointermove", (e) => updateTooltip(e.clientX));
  svg.addEventListener("pointerdown", (e) => updateTooltip(e.clientX));
  svg.addEventListener("pointerleave", () => {
    tooltip.hidden = true;
    crosshair.setAttribute("opacity", "0");
  });
}

export function renderDuelBars(duels = []) {
  if (!duels.length) {
    return `<div class="empty-state-inline">Aucune confrontation directe enregistrée sur les GP vus.</div>`;
  }
  return duels
    .map((d) => {
      const qTot = d.a.qualWins + d.b.qualWins || 1;
      const rTot = d.a.raceWins + d.b.raceWins || 1;
      const qaPct = Math.round((d.a.qualWins / qTot) * 100);
      const raPct = Math.round((d.a.raceWins / rTot) * 100);
      return `
        <div class="duel-row">
          <div class="duel-header">
            <span class="duel-team"><span class="team-dot" style="background:${esc(d.teamColor)}"></span>${esc(d.constructor)}</span>
            <span class="duel-drivers num"><strong>${esc(d.a.code)}</strong> vs <strong>${esc(d.b.code)}</strong></span>
          </div>
          <div class="duel-metric">
            <span class="duel-label">Qualifs</span>
            <span class="duel-val num">${d.a.qualWins}</span>
            <div class="duel-track">
              <div class="duel-fill-a" style="width:${qaPct}%;background:${esc(d.teamColor)}"></div>
              <div class="duel-fill-b" style="width:${100 - qaPct}%"></div>
            </div>
            <span class="duel-val num">${d.b.qualWins}</span>
          </div>
          <div class="duel-metric">
            <span class="duel-label">Course</span>
            <span class="duel-val num">${d.a.raceWins}</span>
            <div class="duel-track">
              <div class="duel-fill-a" style="width:${raPct}%;background:${esc(d.teamColor)}"></div>
              <div class="duel-fill-b" style="width:${100 - raPct}%"></div>
            </div>
            <span class="duel-val num">${d.b.raceWins}</span>
          </div>
        </div>
      `;
    })
    .join("");
}
