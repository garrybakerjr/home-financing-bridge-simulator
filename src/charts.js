/**
 * Crisp, zero-dependency SVG charts with ResizeObserver responsiveness,
 * >= 11.5px readable label floor on mobile, colorblind/B&W hatching & dash patterns,
 * hover/tap tooltips, and screen-reader accessible descriptions.
 */

const COLORS = {
  ink: "#182026",
  muted: "#525C65",
  grid: "#E4E0D8",
  axis: "#B8B2A6",
  emerald: "#15614B",
  emeraldTint: "#E7F3EE",
  navy: "#234E70",
  navyMid: "#3E7096",
  amber: "#8A4F07",
  amberBorder: "#C47A1C",
  terracotta: "#A63223",
  terracottaTint: "#FCECE9",
  stone: "#6B7280",
};

function fmtK(val) {
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 100000) return `${sign}$${(abs / 1000).toFixed(0)}k`;
  if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return `${sign}$${Math.round(abs).toLocaleString()}`;
}

function fmtUsd(val, decimals = 0) {
  const sign = val < 0 ? "-" : "";
  return `${sign}$${Math.abs(val).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function esc(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function svgDefs(prefix) {
  return `
    <defs>
      <pattern id="${prefix}-hatch-red" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="8" height="8" fill="${COLORS.terracottaTint}" />
        <line x1="0" y1="0" x2="0" y2="8" stroke="${COLORS.terracotta}" stroke-width="1.5" stroke-opacity="0.45" />
      </pattern>
      <pattern id="${prefix}-hatch-navy" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="${COLORS.navy}" />
        <line x1="0" y1="0" x2="0" y2="6" stroke="#ffffff" stroke-width="1.4" stroke-opacity="0.32" />
      </pattern>
      <pattern id="${prefix}-hatch-emerald" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
        <rect width="6" height="6" fill="${COLORS.emerald}" />
        <line x1="0" y1="0" x2="0" y2="6" stroke="#ffffff" stroke-width="1.4" stroke-opacity="0.28" />
      </pattern>
      <pattern id="${prefix}-hatch-stone" width="6" height="6" patternUnits="userSpaceOnUse">
        <rect width="6" height="6" fill="#6B7280" />
        <line x1="0" y1="3" x2="6" y2="3" stroke="#ffffff" stroke-width="1.2" stroke-opacity="0.35" />
      </pattern>
    </defs>
  `;
}

function measureWidth(container, fallback = 620) {
  const rect = container?.getBoundingClientRect?.();
  if (rect && rect.width > 200) return Math.round(rect.width);
  return fallback;
}

/**
 * Chart 1: Monthly Out-of-Pocket Payment Timeline (Step Chart, Months 1-36)
 */
export function renderMonthlyPaymentChart(container, simResult, labels) {
  if (!container) return;
  const W = Math.max(320, measureWidth(container, 640));
  const H = W < 440 ? 250 : 275;
  const pad = { top: 26, right: 20, bottom: 42, left: 60 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const { paths, state } = simResult;
  const T = state.refiMonth;

  const seriesA = paths.A.rows.slice(0, 36).map((r) => r.totalPaymentCents / 100);
  const seriesB = paths.B.rows.slice(0, 36).map((r) => r.totalPaymentCents / 100);
  const seriesC = paths.C.rows.slice(0, 36).map((r) => r.totalPaymentCents / 100);

  const allVals = [...seriesA, ...seriesB, ...seriesC].filter(Number.isFinite);
  const rawMax = Math.max(...allVals, 1000);
  const yMax = Math.ceil((rawMax * 1.12) / 250) * 250;
  const yMin = 0;

  const xScale = (m) => pad.left + ((m - 1) / 35) * plotW;
  const yScale = (v) => pad.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

  const buildStepPath = (arr) => {
    let d = "";
    for (let i = 0; i < arr.length; i++) {
      const x = xScale(i + 1);
      const y = yScale(arr[i]);
      if (i === 0) {
        d += `M ${x.toFixed(1)} ${y.toFixed(1)}`;
      } else {
        d += ` H ${x.toFixed(1)} V ${y.toFixed(1)}`;
      }
    }
    return d;
  };

  // Y grid ticks
  const yTicks = 4;
  let gridSvg = "";
  for (let i = 0; i <= yTicks; i++) {
    const v = yMin + (i / yTicks) * (yMax - yMin);
    const y = yScale(v);
    gridSvg += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="${COLORS.grid}" stroke-width="1" />`;
    gridSvg += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${COLORS.muted}" font-size="11.5" font-family="ui-monospace, Menlo, monospace">${fmtUsd(v)}</text>`;
  }

  // X ticks
  const xTicks = [1, 6, 12, 18, 24, 30, 36];
  let xAxisSvg = "";
  for (const m of xTicks) {
    const x = xScale(m);
    xAxisSvg += `<line x1="${x.toFixed(1)}" y1="${pad.top + plotH}" x2="${x.toFixed(1)}" y2="${pad.top + plotH + 5}" stroke="${COLORS.axis}" />`;
    xAxisSvg += `<text x="${x.toFixed(1)}" y="${pad.top + plotH + 20}" text-anchor="middle" fill="${COLORS.muted}" font-size="11.5">Mo ${m}</text>`;
  }

  // Refi vertical milestone marker
  const refiX = xScale(Math.min(36, T + 0.5));
  const refiMarker = `
    <line x1="${refiX.toFixed(1)}" y1="${pad.top}" x2="${refiX.toFixed(1)}" y2="${pad.top + plotH}" stroke="${COLORS.amberBorder}" stroke-width="1.5" stroke-dasharray="4 3" />
    <rect x="${Math.min(W - pad.right - 96, Math.max(pad.left, refiX - 44)).toFixed(1)}" y="${pad.top - 19}" width="92" height="17" rx="3" fill="#FEF6EA" stroke="${COLORS.amberBorder}" stroke-width="0.9" />
    <text x="${Math.min(W - pad.right - 50, Math.max(pad.left + 46, refiX + 2)).toFixed(1)}" y="${pad.top - 7}" text-anchor="middle" fill="${COLORS.amber}" font-size="11" font-weight="600">Refi (Mo ${T})</text>
  `;

  // Marker circles at key months for colorblind clarity
  const markerMonths = [1, Math.min(36, T + 1), 36];
  let markersSvg = "";
  for (const m of markerMonths) {
    const idx = m - 1;
    const x = xScale(m);
    // Path A square
    markersSvg += `<rect x="${(x - 3.5).toFixed(1)}" y="${(yScale(seriesA[idx]) - 3.5).toFixed(1)}" width="7" height="7" fill="${COLORS.navy}" stroke="#fff" stroke-width="1" />`;
    // Path B diamond
    const yB = yScale(seriesB[idx]);
    markersSvg += `<polygon points="${x.toFixed(1)},${(yB - 4.5).toFixed(1)} ${(x + 4.5).toFixed(1)},${yB.toFixed(1)} ${x.toFixed(1)},${(yB + 4.5).toFixed(1)} ${(x - 4.5).toFixed(1)},${yB.toFixed(1)}" fill="${COLORS.navyMid}" stroke="#fff" stroke-width="1" />`;
    // Path C circle
    markersSvg += `<circle cx="${x.toFixed(1)}" cy="${yScale(seriesC[idx]).toFixed(1)}" r="4" fill="${COLORS.emerald}" stroke="#fff" stroke-width="1.2" />`;
  }

  // Interactive hover targets for every month
  const sliceW = plotW / 35;
  let hitSvg = "";
  for (let m = 1; m <= 36; m++) {
    const idx = m - 1;
    const x = xScale(m) - sliceW / 2;
    hitSvg += `<rect class="chart-hit" x="${Math.max(pad.left, x).toFixed(1)}" y="${pad.top}" width="${sliceW.toFixed(1)}" height="${plotH}" fill="transparent"
      data-tip-title="Month ${m}${m === T ? " (Refi Month)" : ""}"
      data-tip-a="Bank Hold: ${fmtUsd(seriesA[idx], 2)}/mo"
      data-tip-b="Bank + Refi: ${fmtUsd(seriesB[idx], 2)}/mo"
      data-tip-c="${esc(labels.parents)} Bridge: ${fmtUsd(seriesC[idx], 2)}/mo" />`;
  }

  container.innerHTML = `
    <div class="chart-legend" role="list" aria-label="Monthly payment series legend">
      <span class="legend-item" role="listitem"><span class="legend-swatch swatch-navy-solid"></span>Path A: Bank Hold (■ ${fmtUsd(seriesA[0], 0)}/mo)</span>
      <span class="legend-item" role="listitem"><span class="legend-swatch swatch-navy-dashed"></span>Path B: Bank + Refi (◆ ${fmtUsd(seriesB[0], 0)} → ${fmtUsd(seriesB[Math.min(35, T)], 0)})</span>
      <span class="legend-item" role="listitem"><span class="legend-swatch swatch-emerald-solid"></span>Path C: ${esc(labels.parents)} Bridge (● ${fmtUsd(seriesC[0], 0)} → ${fmtUsd(seriesC[Math.min(35, T)], 0)})</span>
    </div>
    <div class="svg-wrap">
      <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="chart-monthly-title chart-monthly-desc">
        <title id="chart-monthly-title">Monthly Payment Timeline (Months 1 to 36)</title>
        <desc id="chart-monthly-desc">Step chart comparing monthly P and I plus MI payments across Path A (${fmtUsd(seriesA[0], 2)}), Path B (${fmtUsd(seriesB[0], 2)} dropping to ${fmtUsd(seriesB[Math.min(35, T)], 2)} after Month ${T}), and Path C (${fmtUsd(seriesC[0], 2)} changing to ${fmtUsd(seriesC[Math.min(35, T)], 2)} after Month ${T}).</desc>
        ${svgDefs("mp")}
        ${gridSvg}
        <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="${COLORS.axis}" stroke-width="1" />
        ${xAxisSvg}
        ${refiMarker}
        <path d="${buildStepPath(seriesA)}" fill="none" stroke="${COLORS.navy}" stroke-width="2.4" />
        <path d="${buildStepPath(seriesB)}" fill="none" stroke="${COLORS.navyMid}" stroke-width="2.3" stroke-dasharray="6 4" />
        <path d="${buildStepPath(seriesC)}" fill="none" stroke="${COLORS.emerald}" stroke-width="2.6" />
        ${markersSvg}
        ${hitSvg}
      </svg>
      <div class="chart-tooltip" hidden></div>
    </div>
  `;

  attachTooltip(container);
}

/**
 * Chart 2A: External Dollars Paid to Banks & Fees (Side-by-Side Unstacked Bars)
 * Chart 2B: Parents' Bridge Return vs Current Account vs 4% HYSA (Horizontal Bars)
 */
export function renderCostAndParentsCharts(costContainer, parentsContainer, simResult, labels) {
  const { paths, parentsBridgeSummary, state, horizonMonths } = simResult;
  const horizonLabel =
    state.horizonMonths === "T" ? `Mo ${state.refiMonth}` : `${horizonMonths / 12} Yrs`;

  // --- 2A: External Paid to Banks & Fees ---
  if (costContainer) {
    const W = Math.max(290, measureWidth(costContainer, 420));
    const H = 235;
    const pad = { top: 28, right: 16, bottom: 48, left: 56 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const items = [
      {
        label: "Path A\nBank Hold",
        val: paths.A.metrics.externalPaidToBanksAndFees,
        fill: `url(#ext-hatch-navy)`,
        stroke: COLORS.navy,
      },
      {
        label: "Path B\nBank + Refi",
        val: paths.B.metrics.externalPaidToBanksAndFees,
        fill: COLORS.navyMid,
        stroke: COLORS.navy,
      },
      {
        label: `Path C\n${labels.parents} Bridge`,
        val: paths.C.metrics.externalPaidToBanksAndFees,
        fill: paths.C.eligible ? `url(#ext-hatch-emerald)` : `url(#ext-hatch-red)`,
        stroke: paths.C.eligible ? COLORS.emerald : COLORS.terracotta,
      },
    ];

    const maxVal = Math.max(...items.map((x) => x.val), 5000);
    const yMax = Math.ceil((maxVal * 1.18) / 5000) * 5000;
    const yScale = (v) => pad.top + plotH - (v / yMax) * plotH;

    let grid = "";
    for (let i = 0; i <= 4; i++) {
      const v = (i / 4) * yMax;
      const y = yScale(v);
      grid += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="${COLORS.grid}" />`;
      grid += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${COLORS.muted}" font-size="11.5" font-family="ui-monospace, Menlo, monospace">${fmtK(v)}</text>`;
    }

    const colW = plotW / 3;
    const barW = Math.min(68, colW * 0.56);
    let bars = "";
    items.forEach((it, idx) => {
      const cx = pad.left + colW * idx + colW / 2;
      const y = yScale(it.val);
      const bh = Math.max(2, pad.top + plotH - y);
      const [line1, line2] = it.label.split("\n");
      bars += `<rect x="${(cx - barW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${it.fill}" stroke="${it.stroke}" stroke-width="1.3" />`;
      bars += `<text x="${cx.toFixed(1)}" y="${(y - 7).toFixed(1)}" text-anchor="middle" fill="${COLORS.ink}" font-size="12" font-weight="700" font-family="ui-monospace, Menlo, monospace">${fmtK(it.val)}</text>`;
      bars += `<text x="${cx.toFixed(1)}" y="${pad.top + plotH + 17}" text-anchor="middle" fill="${COLORS.ink}" font-size="11.5" font-weight="600">${esc(line1)}</text>`;
      bars += `<text x="${cx.toFixed(1)}" y="${pad.top + plotH + 31}" text-anchor="middle" fill="${COLORS.muted}" font-size="11">${esc(line2)}</text>`;
    });

    costContainer.innerHTML = `
      <div class="svg-wrap">
        <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="External dollars paid to banks and closing fees over ${horizonLabel}">
          <title>External Paid to Lenders and Fees (${horizonLabel})</title>
          <desc>Path A: ${fmtUsd(items[0].val)}. Path B: ${fmtUsd(items[1].val)}. Path C: ${fmtUsd(items[2].val)}. Excludes interest kept inside the family.</desc>
          ${svgDefs("ext")}
          ${grid}
          <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="${COLORS.axis}" />
          ${bars}
        </svg>
      </div>
      <p class="chart-caption">Pure external dollars leaving the family (bank interest + MI + closing fees) over <strong>${horizonLabel}</strong>. Interest paid to ${esc(labels.parents)} stays inside the family and is excluded here.</p>
    `;
  }

  // --- 2B: Parents' Bridge Return vs Current Account vs 4% HYSA ---
  if (parentsContainer) {
    const W = Math.max(290, measureWidth(parentsContainer, 420));
    const H = 220;
    const pad = { top: 18, right: 78, bottom: 26, left: 122 };
    const plotW = Math.max(90, W - pad.left - pad.right);
    const p = parentsBridgeSummary;

    const barsData = [
      {
        label: `Current Acct (${state.parentAltYield.toFixed(1)}%)`,
        val: p.benchmarkEarnedCurrent,
        fill: `url(#par-hatch-stone)`,
        stroke: COLORS.stone,
      },
      {
        label: "4.0% HYSA / T-Bill",
        val: p.benchmarkEarnedHysa4,
        fill: `url(#par-hatch-navy)`,
        stroke: COLORS.navy,
      },
      {
        label: `Family Bridge (${state.parentRate.toFixed(2)}%)`,
        val: p.totalInterestEarned,
        fill: `url(#par-hatch-emerald)`,
        stroke: COLORS.emerald,
      },
    ];

    const maxV = Math.max(...barsData.map((d) => d.val), 500);
    const rowH = 48;
    const barH = 26;
    let rowsSvg = "";
    barsData.forEach((d, idx) => {
      const y = pad.top + idx * rowH;
      const bw = Math.max(3, (d.val / maxV) * plotW);
      rowsSvg += `<text x="${pad.left - 10}" y="${y + 17}" text-anchor="end" fill="${COLORS.ink}" font-size="11.5" font-weight="${idx === 2 ? "700" : "500"}">${esc(d.label)}</text>`;
      rowsSvg += `<rect x="${pad.left}" y="${y}" width="${bw.toFixed(1)}" height="${barH}" rx="3" fill="${d.fill}" stroke="${d.stroke}" stroke-width="1.2" />`;
      rowsSvg += `<text x="${(pad.left + bw + 8).toFixed(1)}" y="${y + 17}" text-anchor="start" fill="${idx === 2 ? COLORS.emerald : COLORS.ink}" font-size="12" font-weight="700" font-family="ui-monospace, Menlo, monospace">${fmtUsd(d.val)}</text>`;
    });

    parentsContainer.innerHTML = `
      <div class="svg-wrap">
        <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(labels.parents)} interest earned during the ${p.bridgeMonths}-month bridge compared to current account and 4 percent HYSA">
          <title>${esc(labels.parents)} Interest Comparison (${p.bridgeMonths}-Month Bridge)</title>
          <desc>Current account: ${fmtUsd(p.benchmarkEarnedCurrent)}. 4% HYSA: ${fmtUsd(p.benchmarkEarnedHysa4)}. Family Bridge: ${fmtUsd(p.totalInterestEarned)}.</desc>
          ${svgDefs("par")}
          <line x1="${pad.left}" y1="${pad.top - 4}" x2="${pad.left}" y2="${pad.top + rowH * 3 - 14}" stroke="${COLORS.axis}" />
          ${rowsSvg}
        </svg>
      </div>
      <p class="chart-caption">Gross interest earned by ${esc(labels.parents)} on <strong>${fmtUsd(p.principalDeployed)}</strong> during the <strong>${p.bridgeMonths}-month</strong> bridge period before full principal payback.</p>
    `;
  }
}

/**
 * Chart 3: Refi Timing Curve (Months 6..36 at Fixed Horizon) with Ineligible Dead Zone Shading
 */
export function renderRefiTimingChart(container, sweepData, state, labels, metricMode = "family") {
  if (!container) return;
  const W = Math.max(320, measureWidth(container, 640));
  const H = W < 440 ? 255 : 280;
  const pad = { top: 26, right: 20, bottom: 42, left: 64 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const pts = sweepData.points;
  const keyA = metricMode === "family" ? "pathA_family" : "pathA_buyer";
  const keyB = metricMode === "family" ? "pathB_family" : "pathB_buyer";
  const keyC = metricMode === "family" ? "pathC_family" : "pathC_buyer";

  const vals = pts.flatMap((p) => [p[keyA], p[keyB], p[keyC]]);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const spread = Math.max(2000, maxVal - minVal);
  const yMin = Math.floor((minVal - spread * 0.12) / 2000) * 2000;
  const yMax = Math.ceil((maxVal + spread * 0.12) / 2000) * 2000;

  const xScale = (m) => pad.left + ((m - 6) / 30) * plotW;
  const yScale = (v) => pad.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

  let grid = "";
  for (let i = 0; i <= 4; i++) {
    const v = yMin + (i / 4) * (yMax - yMin);
    const y = yScale(v);
    grid += `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}" stroke="${COLORS.grid}" />`;
    grid += `<text x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${COLORS.muted}" font-size="11.5" font-family="ui-monospace, Menlo, monospace">${fmtK(v)}</text>`;
  }

  let xAxis = "";
  for (const m of [6, 12, 18, 24, 30, 36]) {
    const x = xScale(m);
    xAxis += `<line x1="${x.toFixed(1)}" y1="${pad.top + plotH}" x2="${x.toFixed(1)}" y2="${pad.top + plotH + 5}" stroke="${COLORS.axis}" />`;
    xAxis += `<text x="${x.toFixed(1)}" y="${pad.top + plotH + 20}" text-anchor="middle" fill="${COLORS.muted}" font-size="11.5">Mo ${m}</text>`;
  }

  // Hatched ineligible zone for Months 7-11 when unrecorded
  let deadZoneSvg = "";
  if (!state.recordFamilyLien) {
    const x7 = xScale(6.6);
    const x11 = xScale(11.4);
    deadZoneSvg = `
      <rect x="${x7.toFixed(1)}" y="${pad.top}" width="${(x11 - x7).toFixed(1)}" height="${plotH}" fill="url(#rt-hatch-red)" stroke="${COLORS.terracotta}" stroke-opacity="0.4" />
      <text x="${((x7 + x11) / 2).toFixed(1)}" y="${pad.top + 16}" text-anchor="middle" fill="${COLORS.terracotta}" font-size="11" font-weight="700">Mo 7–11</text>
      <text x="${((x7 + x11) / 2).toFixed(1)}" y="${pad.top + 30}" text-anchor="middle" fill="${COLORS.terracotta}" font-size="11">Ineligible</text>
    `;
  }

  const linePath = (key) =>
    pts
      .map((p, i) => `${i === 0 ? "M" : "L"} ${xScale(p.month).toFixed(1)} ${yScale(p[key]).toFixed(1)}`)
      .join(" ");

  // Current selected Refi Month vertical indicator
  const curX = xScale(state.refiMonth);
  const curPt = pts.find((p) => p.month === state.refiMonth) || pts[0];

  const sliceW = plotW / 30;
  let hitSvg = "";
  for (const p of pts) {
    const x = xScale(p.month) - sliceW / 2;
    hitSvg += `<rect class="chart-hit" x="${Math.max(pad.left, x).toFixed(1)}" y="${pad.top}" width="${sliceW.toFixed(1)}" height="${plotH}" fill="transparent"
      data-tip-title="Refi at Month ${p.month}${!p.pathC_eligible ? " (Path C Ineligible)" : ""}"
      data-tip-a="Bank Hold: ${fmtUsd(p[keyA])}"
      data-tip-b="Bank + Refi: ${fmtUsd(p[keyB])}"
      data-tip-c="${esc(labels.parents)} Bridge: ${fmtUsd(p[keyC])}" />`;
  }

  container.innerHTML = `
    <div class="chart-legend" role="list">
      <span class="legend-item" role="listitem"><span class="legend-swatch swatch-navy-solid"></span>Path A: Bank Hold (flat reference)</span>
      <span class="legend-item" role="listitem"><span class="legend-swatch swatch-navy-dashed"></span>Path B: Bank + Refi</span>
      <span class="legend-item" role="listitem"><span class="legend-swatch swatch-emerald-solid"></span>Path C: ${esc(labels.parents)} Bridge</span>
    </div>
    <div class="svg-wrap">
      <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Net cost by refinance month from Month 6 to Month 36 evaluated at fixed ${sweepData.fixedHorizonMonths / 12}-year horizon">
        <title>Refinance Timing Curve (Fixed ${sweepData.fixedHorizonMonths / 12}-Year Horizon)</title>
        <desc>Compares ${metricMode === "family" ? "Combined Family" : labels.buyer} net cost as refinance timing moves from Month 6 to Month 36. Lower is better.</desc>
        ${svgDefs("rt")}
        ${grid}
        ${deadZoneSvg}
        <line x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}" stroke="${COLORS.axis}" />
        ${xAxis}
        <line x1="${curX.toFixed(1)}" y1="${pad.top}" x2="${curX.toFixed(1)}" y2="${pad.top + plotH}" stroke="${COLORS.amberBorder}" stroke-width="1.5" stroke-dasharray="4 3" />
        <path d="${linePath(keyA)}" fill="none" stroke="${COLORS.navy}" stroke-width="2" />
        <path d="${linePath(keyB)}" fill="none" stroke="${COLORS.navyMid}" stroke-width="2.2" stroke-dasharray="6 4" />
        <path d="${linePath(keyC)}" fill="none" stroke="${COLORS.emerald}" stroke-width="2.6" />
        <circle cx="${curX.toFixed(1)}" cy="${yScale(curPt[keyC]).toFixed(1)}" r="5" fill="${curPt.pathC_eligible ? COLORS.emerald : COLORS.terracotta}" stroke="#fff" stroke-width="1.5" />
        <text x="${Math.min(W - pad.right - 46, Math.max(pad.left + 46, curX)).toFixed(1)}" y="${pad.top - 8}" text-anchor="middle" fill="${COLORS.amber}" font-size="11" font-weight="600">Selected: Mo ${state.refiMonth}</text>
        ${hitSvg}
      </svg>
      <div class="chart-tooltip" hidden></div>
    </div>
  `;

  attachTooltip(container);
}

/**
 * Chart 4: Compact Points vs. Down Payment Break-Even Crossing Chart (Months 1-120)
 */
export function renderOptimizerCrossingChart(container, optData, refiMonth) {
  if (!container) return;
  const W = Math.max(280, measureWidth(container, 520));
  const H = 170;
  const pad = { top: 20, right: 18, bottom: 32, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const pts = optData.breakEvenCurve;
  if (!pts.length) return;

  const vals = pts.map((p) => p.ptsAdvantageVsDp);
  const yMin = Math.min(...vals, -optData.effectivePtsSpend, -1000);
  const yMax = Math.max(...vals, 2000);
  const xScale = (m) => pad.left + ((m - 1) / 119) * plotW;
  const yScale = (v) => pad.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

  const yZero = yScale(0);
  const pathD = pts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${xScale(p.month).toFixed(1)} ${yScale(p.ptsAdvantageVsDp).toFixed(1)}`)
    .join(" ");

  const refiX = xScale(Math.min(120, refiMonth));
  const beMo = optData.discountPoints.activeBreakEvenMo;
  const beSvg =
    beMo && beMo <= 120
      ? `<circle cx="${xScale(beMo).toFixed(1)}" cy="${yZero.toFixed(1)}" r="4.5" fill="${COLORS.emerald}" stroke="#fff" stroke-width="1.3" />
         <text x="${Math.min(W - pad.right - 95, xScale(beMo) + 8).toFixed(1)}" y="${(yZero + 16).toFixed(1)}" fill="${COLORS.emerald}" font-size="11" font-weight="700">Break-even Mo ${beMo}</text>`
      : "";

  container.innerHTML = `
    <div class="svg-wrap">
      <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Discount points net advantage versus bigger down payment over 10 years">
        <title>Points vs. Down Payment Break-Even Curve</title>
        <line x1="${pad.left}" y1="${yZero.toFixed(1)}" x2="${W - pad.right}" y2="${yZero.toFixed(1)}" stroke="${COLORS.axis}" stroke-width="1.3" />
        <text x="${pad.left - 8}" y="${(yZero + 4).toFixed(1)}" text-anchor="end" fill="${COLORS.ink}" font-size="11" font-family="ui-monospace, Menlo, monospace">$0</text>
        <text x="${pad.left - 8}" y="${(pad.top + 8).toFixed(1)}" text-anchor="end" fill="${COLORS.emerald}" font-size="11" font-family="ui-monospace, Menlo, monospace">+${fmtK(yMax)}</text>
        <text x="${pad.left - 8}" y="${(pad.top + plotH).toFixed(1)}" text-anchor="end" fill="${COLORS.terracotta}" font-size="11" font-family="ui-monospace, Menlo, monospace">${fmtK(yMin)}</text>
        <line x1="${refiX.toFixed(1)}" y1="${pad.top}" x2="${refiX.toFixed(1)}" y2="${pad.top + plotH}" stroke="${COLORS.terracotta}" stroke-width="1.5" stroke-dasharray="4 3" />
        <text x="${Math.min(W - pad.right - 36, Math.max(pad.left + 36, refiX)).toFixed(1)}" y="${pad.top - 5}" text-anchor="middle" fill="${COLORS.terracotta}" font-size="11" font-weight="600">Refi Mo ${refiMonth}</text>
        <path d="${pathD}" fill="none" stroke="${COLORS.navy}" stroke-width="2.4" />
        ${beSvg}
        <text x="${pad.left}" y="${H - 8}" fill="${COLORS.muted}" font-size="11">Mo 1</text>
        <text x="${xScale(60).toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="${COLORS.muted}" font-size="11">Yr 5 (Mo 60)</text>
        <text x="${W - pad.right}" y="${H - 8}" text-anchor="end" fill="${COLORS.muted}" font-size="11">Yr 10 (Mo 120)</text>
      </svg>
    </div>
  `;
}

function attachTooltip(container) {
  const tip = container.querySelector(".chart-tooltip");
  const wrap = container.querySelector(".svg-wrap");
  if (!tip || !wrap) return;

  const showTip = (el, clientX, clientY) => {
    const title = el.getAttribute("data-tip-title");
    const a = el.getAttribute("data-tip-a");
    const b = el.getAttribute("data-tip-b");
    const c = el.getAttribute("data-tip-c");
    tip.innerHTML = `<strong>${esc(title)}</strong><div>${esc(a)}</div><div>${esc(b)}</div><div>${esc(c)}</div>`;
    tip.hidden = false;
    const rect = wrap.getBoundingClientRect();
    const relX = clientX - rect.left;
    const relY = clientY - rect.top;
    const left = Math.min(rect.width - 195, Math.max(8, relX + 12));
    const top = Math.max(8, relY - 72);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };

  wrap.querySelectorAll(".chart-hit").forEach((el) => {
    el.addEventListener("mousemove", (e) => showTip(el, e.clientX, e.clientY));
    el.addEventListener("click", (e) => showTip(el, e.clientX, e.clientY));
  });
  wrap.addEventListener("mouseleave", () => {
    tip.hidden = true;
  });
}
