import {
  DEFAULT_STATE,
  FHA_QUOTE_CONSTANTS,
  PRESET_CONVENTIONAL,
  PRESET_FHA_QUOTE,
  build36MonthPayoutTable,
  buildTradeOffSummary,
  computeBreakEvenRefiRate,
  computeCashAllocationOptimizer,
  computeRefiTimingSweep,
  sanitizeState,
  simulatePaths,
} from "./finance-engine.js";
import {
  createDebouncedUrlSync,
  parseStateFromQuery,
  serializeStateToQuery,
} from "./url-state.js";
import {
  renderCostAndParentsCharts,
  renderMonthlyPaymentChart,
  renderOptimizerCrossingChart,
  renderRefiTimingChart,
} from "./charts.js";

const LABELS_STORAGE_KEY = "hfbs_device_labels_v1";

function loadLabels() {
  try {
    const raw = localStorage.getItem(LABELS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        buyer: (parsed.buyer || "Buyer").trim().slice(0, 24) || "Buyer",
        parents: (parsed.parents || "Parents").trim().slice(0, 24) || "Parents",
      };
    }
  } catch {
    // Ignore localStorage failures
  }
  return { buyer: "Buyer", parents: "Parents" };
}

function saveLabels(labels) {
  try {
    localStorage.setItem(LABELS_STORAGE_KEY, JSON.stringify(labels));
  } catch {
    // Ignore
  }
}

const fmtUsd = (n, decimals = 0) => {
  const val = Number(n) || 0;
  const sign = val < 0 ? "-" : "";
  return `${sign}$${Math.abs(val).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
};

const fmtPct = (n, decimals = 2) => `${(Number(n) || 0).toFixed(decimals)}%`;

function esc(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// --- Application State ---
const initialParsed = parseStateFromQuery(window.location.search);
let state = initialParsed.state;
const initialSharedQuery = initialParsed.isShared ? window.location.search : null;
let hasEditedSinceLoad = false;
let stressRestoreSnapshot = null;
let undoSnapshot = null;
let timingMetricMode = "family"; // "family" | "buyer"
let mobileTableExpanded = false;
let viewMode = window.innerWidth < 768 ? "brief" : "full"; // Clean phone brief by default on mobile
let labels = loadLabels();

const syncUrl = createDebouncedUrlSync(350);

// --- Toast Helper ---
let toastTimer = null;
function showToast(msg, actionLabel = null, onAction = null) {
  const toast = document.getElementById("toast");
  const msgEl = document.getElementById("toast-msg");
  const actBtn = document.getElementById("toast-action");
  msgEl.textContent = msg;
  if (actionLabel && onAction) {
    actBtn.textContent = actionLabel;
    actBtn.hidden = false;
    actBtn.onclick = () => {
      onAction();
      toast.hidden = true;
    };
  } else {
    actBtn.hidden = true;
    actBtn.onclick = null;
  }
  toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 4500);
}

function applyLabelsToDom() {
  document.querySelectorAll('[data-label="buyer"]').forEach((el) => {
    el.textContent = labels.buyer;
  });
  document.querySelectorAll('[data-label="parents"]').forEach((el) => {
    el.textContent = labels.parents;
  });
}

function updateState(patch, opts = {}) {
  const { recordUndo = false, fromReset = false } = opts;
  if (recordUndo) {
    undoSnapshot = { ...state };
  }
  state = sanitizeState({ ...state, ...patch });
  if (!fromReset) {
    hasEditedSinceLoad = true;
  }
  syncUrl(state);
  renderAll();
}

// --- Main Render Orchestrator ---
function renderAll() {
  const sim = simulatePaths(state);
  const breakEvenBuyer = computeBreakEvenRefiRate(state, "buyer", "A");
  const breakEvenFamily = computeBreakEvenRefiRate(state, "family", "A");
  const timingSweep = computeRefiTimingSweep(state);
  const optimizer = computeCashAllocationOptimizer(state);
  const payoutTable = build36MonthPayoutTable(sim, state.selectedPath);
  const verdict = buildTradeOffSummary(sim, breakEvenBuyer, breakEvenFamily);

  applyLabelsToDom();
  syncControlsFromState(sim);
  renderBanners(sim);
  renderVerdict(verdict);
  renderSnapshot(sim);
  renderComparisonCards(sim);
  renderMonthlyPaymentChart(document.getElementById("chart-monthly"), sim, labels);
  renderCostAndParentsCharts(
    document.getElementById("chart-external-cost"),
    document.getElementById("chart-parents-return"),
    sim,
    labels
  );
  renderTimingSection(timingSweep, breakEvenBuyer, breakEvenFamily);
  renderOptimizer(optimizer);
  renderPayoutTable(payoutTable);
  renderChecklistAndPrintMeta(sim);
}

function syncControlsFromState(sim) {
  const isFha = state.bankLoanMode === "fha_quote";

  // Preset buttons
  document.getElementById("preset-conventional").setAttribute("aria-pressed", String(!isFha));
  document.getElementById("preset-fha").setAttribute("aria-pressed", String(isFha));

  // Simple Brief vs Full Analysis view mode
  const isBrief = viewMode === "brief";
  document.body.classList.toggle("view-brief", isBrief);
  document.getElementById("view-brief")?.setAttribute("aria-pressed", String(isBrief));
  document.getElementById("view-full")?.setAttribute("aria-pressed", String(!isBrief));
  const briefBanner = document.getElementById("brief-expand-banner");
  if (briefBanner) briefBanner.hidden = !isBrief;

  // Quick Levers
  document.getElementById("num-refiMonth").value = state.refiMonth;
  document.getElementById("rng-refiMonth").value = state.refiMonth;
  document.getElementById("hint-refiMonth").textContent = !state.recordFamilyLien && state.refiMonth >= 7 && state.refiMonth <= 11
    ? "⚠ Months 7–11 ineligible without recorded family lien (12-mo cash-out seasoning)."
    : `Bridge runs ${state.refiMonth} mo before refinancing.`;

  document.getElementById("num-refiRate").value = state.refiRate;
  document.getElementById("rng-refiRate").value = Math.min(7.5, Math.max(4, state.refiRate));
  document.getElementById("hint-refiRate").textContent = `Starting bank quote: ${fmtPct(sim.paths.A.effectiveInitialRate, 2)}${
    !state.recordFamilyLien ? ` • Path C refi adds +${fmtPct(state.cashOutRefiSpread, 3)} cash-out spread.` : "."
  }`;

  document.getElementById("num-parentRate").value = state.parentRate;
  document.getElementById("rng-parentRate").value = Math.min(12, Math.max(0, state.parentRate));
  document.getElementById("hint-parentRate").textContent = `${sim.afrInfo.tier} — verify current month at irs.gov.`;

  // Quick repayment toggle
  document.getElementById("quick-pm-amort").setAttribute("aria-pressed", String(state.parentRepaymentMode === "amortized"));
  document.getElementById("quick-pm-io").setAttribute("aria-pressed", String(state.parentRepaymentMode === "interest_only"));

  // Quick summary readout
  const quickStrip = document.getElementById("quick-summary-strip");
  quickStrip.innerHTML = `<strong>${esc(labels.parents)} Bridge Loan:</strong> <span class="num">${fmtUsd(
    sim.parentsBridgeSummary.principalDeployed
  )}</span> • <strong>${esc(labels.buyer)} Cash:</strong> <span class="num">${fmtUsd(
    state.buyerCashBudget
  )}</span> • <strong>Lien:</strong> ${state.recordFamilyLien ? "Recorded (Rate-and-Term)" : "Unrecorded (Cash-Out)"}`;

  // Stress test button label
  const stressBtn = document.getElementById("btn-stress-test");
  stressBtn.textContent = stressRestoreSnapshot
    ? "Restore Previous Settings"
    : "Test Downside: 7% Rate & 24 Mo Wait";

  // Horizon & Accounting Basis segmented controls
  document.querySelectorAll("[data-horizon]").forEach((btn) => {
    const val = btn.getAttribute("data-horizon");
    btn.setAttribute("aria-pressed", String(val === state.horizonMonths));
    if (val === "T") btn.textContent = `At Refi (Mo ${state.refiMonth})`;
  });
  document.querySelectorAll("[data-basis]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.getAttribute("data-basis") === state.accountingBasis));
  });

  // Horizon coupling reminder
  const hcNote = document.getElementById("horizon-coupling-note");
  hcNote.hidden = state.horizonMonths !== "T";
  document.getElementById("hc-month").textContent = String(state.refiMonth);

  // Schedule path selector
  document.querySelectorAll("[data-sched-path]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.getAttribute("data-sched-path") === state.selectedPath));
  });

  // Timing metric buttons
  document.getElementById("timing-metric-family").setAttribute("aria-pressed", String(timingMetricMode === "family"));
  document.getElementById("timing-metric-buyer").setAttribute("aria-pressed", String(timingMetricMode === "buyer"));

  // Optimizer controls
  document.getElementById("rng-optSlice").value = Math.min(15000, Math.max(2000, state.optSlice));
  document.getElementById("val-optSlice").textContent = fmtUsd(state.optSlice);
  document.getElementById("opt-src-extra").setAttribute("aria-pressed", String(state.optSource === "extra"));
  document.getElementById("opt-src-reallocate").setAttribute("aria-pressed", String(state.optSource === "reallocate"));

  // --- Drawer Fields ---
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el && document.activeElement !== el) el.value = v;
  };
  const setChk = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.checked = Boolean(v);
  };

  setVal("inp-purchasePrice", state.purchasePrice);
  setVal("inp-buyerCashBudget", state.buyerCashBudget);
  setVal("inp-bankRate", state.bankRate);
  setVal("inp-bankClosingCosts", state.bankClosingCosts);
  setVal("inp-bankPoints", state.bankPoints);
  setVal("inp-pointsRateDropPerPoint", state.pointsRateDropPerPoint);
  setVal("sel-refiTermMode", state.refiTermMode);
  setVal("inp-refiClosingCosts", state.refiClosingCosts);
  setChk("chk-rollRefiCosts", state.rollRefiCosts);
  setVal("inp-pmiAnnualRate", state.pmiAnnualRate);
  setChk("chk-fhaAutoPaydown80", state.fhaAutoPaydown80);
  setVal("sel-parentRepaymentMode", state.parentRepaymentMode);
  setVal("sel-parentAmortMonths", state.parentAmortMonths);
  setVal("inp-parentAltYield", state.parentAltYield);
  setVal("inp-cashClosingCosts", state.cashClosingCosts);
  setChk("chk-recordFamilyLien", state.recordFamilyLien);
  setVal("inp-lienFee", state.lienFee);
  setVal("inp-cashOutRefiSpread", state.cashOutRefiSpread);
  setVal("inp-buyerCashYield", state.buyerCashYield);
  setChk("chk-includeTaxes", state.includeTaxes);
  setVal("inp-parentMarginalTaxRate", state.parentMarginalTaxRate);
  setVal("inp-buyerMarginalTaxRate", state.buyerMarginalTaxRate);
  setChk("chk-buyerItemizes", state.buyerItemizes);

  // FHA locks
  document.getElementById("inp-purchasePrice").disabled = isFha;
  document.getElementById("inp-bankRate").disabled = isFha;
  document.getElementById("inp-bankClosingCosts").disabled = isFha;
  document.getElementById("row-bankPoints").hidden = isFha;
  document.getElementById("row-pointsDrop").hidden = isFha;
  document.getElementById("fha-drawer-controls").hidden = !isFha;

  document.getElementById("note-purchasePrice").textContent = isFha
    ? "Locked to uploaded $309,686 Loan Estimate — switch to Conventional to edit."
    : "";
  document.getElementById("note-buyerCashBudget").textContent = isFha
    ? `Minimum $29,072 required for FHA closing. Cash above $29,072 (${fmtUsd(
        Math.max(0, state.buyerCashBudget - FHA_QUOTE_CONSTANTS.cashToClose)
      )}) stays in reserve.`
    : "Normalized across all 3 paths (covers down payment, financing fees & points).";

  document.getElementById("readout-parentPrincipal").textContent = fmtUsd(
    sim.parentsBridgeSummary.principalDeployed
  );

  // Roll-in cash notice
  const reserveAvail = Math.max(0, sim.paths.C.day0Reserve);
  document.getElementById("note-rollRefiCosts").textContent = state.rollRefiCosts
    ? `Adds ${fmtUsd(state.refiClosingCosts)} to refinanced loan balance ($0 cash needed at Month ${state.refiMonth}).`
    : `Requires ${fmtUsd(state.refiClosingCosts)} cash on hand at Month ${state.refiMonth} (Day-0 reserve: ${fmtUsd(reserveAvail)}).`;

  // Conditional parents controls
  document.getElementById("row-parentAmortMonths").hidden = state.parentRepaymentMode !== "amortized";
  document.getElementById("row-lienFee").hidden = !state.recordFamilyLien;
  document.getElementById("row-cashOutSpread").hidden = state.recordFamilyLien;
  document.getElementById("tax-subfields").hidden = !state.includeTaxes;

  // Dim Parents group if 100% cash purchase
  document
    .getElementById("parents-drawer-group")
    .classList.toggle("is-dimmed", sim.parentsBridgeSummary.principalDeployed <= 0);
}

function renderBanners(sim) {
  const sharedBanner = document.getElementById("shared-banner");
  const revertBtn = document.getElementById("btn-revert-link");
  if (initialSharedQuery) {
    sharedBanner.hidden = false;
    revertBtn.hidden = !hasEditedSinceLoad;
  } else {
    sharedBanner.hidden = true;
  }

  const fhaBanner = document.getElementById("fha-banner");
  const isFha = state.bankLoanMode === "fha_quote";
  fhaBanner.hidden = !isFha;
  if (isFha) {
    const isStat = state.fhaMipMode === "statutory_hud";
    document.getElementById("fha-mip-alert-text").textContent = isStat
      ? " Modeling statutory HUD ML 2023-05 MIP (0.55% for life of loan — LE printed $126/mo for 11 yrs, likely a $16,720 lender software understatement)."
      : " Showing LE-printed MIP (0.50% for 11 yrs) — WARNING: 96.5% LTV legally requires 0.55% for all 30 years (+$16,720).";
    document.getElementById("btn-toggle-fha-mip").textContent = isStat
      ? "Compare vs. LE-Printed MIP ($126 / 11 yr)"
      : "Switch Back to Statutory HUD MIP (0.55% / 30 yr)";
  }
}

function renderVerdict(verdict) {
  const card = document.getElementById("verdict-section");
  card.classList.remove("is-caution", "is-blocked");
  if (verdict.status === "caution") card.classList.add("is-caution");
  if (verdict.status === "blocked") card.classList.add("is-blocked");

  document.getElementById("verdict-headline").textContent = verdict.headline
    .replaceAll("Parents", labels.parents)
    .replaceAll("Buyer", labels.buyer);
  document.getElementById("verdict-summary").textContent = verdict.summary
    .replaceAll("Parents", labels.parents)
    .replaceAll("Buyer", labels.buyer);
  document.getElementById("verdict-bullets").innerHTML = verdict.bullets
    .map((b) => `<li>${esc(b.replaceAll("Parents", labels.parents).replaceAll("Buyer", labels.buyer))}</li>`)
    .join("");
}

function renderSnapshot(sim) {
  const { paths, parentsBridgeSummary: p, state: st, horizonMonths: H } = sim;
  const hLabel = st.horizonMonths === "T" ? `Refi Date (Mo ${st.refiMonth})` : `${H / 12}-Year Horizon`;
  const basisLabel = st.accountingBasis === "tvm" ? "TVM-Adjusted" : "Nominal Cash";

  document.getElementById("snap-buyer-scope").textContent = `Path C Bridge → Refi at Month ${st.refiMonth} (${basisLabel}, ${hLabel})`;
  document.getElementById("snap-parents-scope").textContent = `Locked strictly to Bridge Period (Months 1–${p.bridgeMonths}) until full principal payback`;

  const buyerRows = [
    ["Day-0 Cash Contributed", fmtUsd(st.buyerCashBudget)],
    [`Bridge Monthly Payment (Mo 1–${st.refiMonth})`, `${fmtUsd(paths.C.preMonthlyTotal, 2)}/mo`],
    [`Post-Refi Payment (Mo ${st.refiMonth + 1}+)`, `${fmtUsd(paths.C.postMonthlyTotal, 2)}/mo`],
    ["Refinanced Bank Loan Starting Bal.", fmtUsd(paths.C.refiNewLoan)],
    [`Equity-Adjusted Net Cost (${hLabel})`, fmtUsd(paths.C.metrics.buyerNetCost)],
  ];

  document.getElementById("snap-buyer-kv").innerHTML = buyerRows
    .map(([k, v]) => `<div class="kv-row"><dt>${esc(k)}</dt><dd class="num">${esc(v)}</dd></div>`)
    .join("");

  const pRows = [
    ["Day-0 Check Written", fmtUsd(p.principalDeployed)],
    [
      `Monthly Check Received (Mo 1–${p.bridgeMonths})`,
      st.parentRepaymentMode === "amortized"
        ? `${fmtUsd(p.monthlyCheck, 2)}/mo (${fmtUsd(p.firstMonthInterest, 0)} int + ${fmtUsd(p.firstMonthPrincipal, 0)} prin)`
        : `${fmtUsd(p.monthlyCheck, 2)}/mo (100% interest)`,
    ],
    [`Lump-Sum Payoff Wire (End of Mo ${p.bridgeMonths})`, fmtUsd(p.payoffWireAtT, 2)],
    [
      "Total Interest Earned (APY / MIRR)",
      `${fmtUsd(p.totalInterestEarned)} (${fmtPct(p.contractApyPct)} / ${fmtPct(p.realizedMirrPct)})`,
    ],
    [
      `Gain vs. Current Acct (${fmtPct(st.parentAltYield, 1)}) / vs. 4% HYSA`,
      `${p.netGainVsCurrent >= 0 ? "+" : ""}${fmtUsd(p.netGainVsCurrent)} / ${p.netGainVsHysa4 >= 0 ? "+" : ""}${fmtUsd(p.netGainVsHysa4)}`,
    ],
  ];

  document.getElementById("snap-parents-kv").innerHTML = pRows
    .map(([k, v]) => `<div class="kv-row"><dt>${esc(k)}</dt><dd class="num">${esc(v)}</dd></div>`)
    .join("");

  const savedVsA = paths.A.metrics.familyNetCost - paths.C.metrics.familyNetCost;
  document.getElementById("snap-family-bar").innerHTML = `
    <div class="family-bar-stat">
      <span class="family-bar-label">Interest Kept Inside Family (Path C)</span>
      <span class="family-bar-val num">${fmtUsd(p.totalInterestEarned)}</span>
    </div>
    <div class="family-bar-stat">
      <span class="family-bar-label">Paid to External Lenders &amp; Fees (${hLabel})</span>
      <span class="family-bar-val num" style="color:var(--navy);">${fmtUsd(paths.C.metrics.externalPaidToBanksAndFees)}</span>
    </div>
    <div class="family-bar-stat">
      <span class="family-bar-label">Combined Family Advantage vs. Bank Hold</span>
      <span class="family-bar-val num" style="color:${savedVsA >= 0 ? "var(--emerald)" : "var(--terracotta)"};">
        ${savedVsA >= 0 ? `Saves ${fmtUsd(savedVsA)} ↓` : `Costs ${fmtUsd(Math.abs(savedVsA))} more ↑`}
      </span>
    </div>
  `;
}

function renderComparisonCards(sim) {
  const { paths, state: st, horizonMonths: H } = sim;
  const hLabel = st.horizonMonths === "T" ? `Month ${st.refiMonth}` : `${H / 12} Years`;
  const basisText =
    st.accountingBasis === "tvm"
      ? `TVM-adjusted wealth basis (symmetric ${fmtPct(st.buyerCashYield, 1)} opportunity yield on reserves & monthly payment savings)`
      : "Nominal cash-outlay basis (interest + MI + non-refundable financing fees; zero reinvestment compounding)";

  document.getElementById("compare-subtitle").textContent = `Evaluated at ${hLabel} • ${basisText}`;

  const order = [paths.A, paths.B, paths.C];
  const baseBuyerCost = paths.A.metrics.buyerNetCost;
  const baseFamilyCost = paths.A.metrics.familyNetCost;

  const eligibleFamilyBest = order
    .filter((p) => p.eligible)
    .sort((x, y) => x.metrics.familyNetCost - y.metrics.familyNetCost)[0]?.id;

  document.getElementById("paths-grid").innerHTML = order
    .map((p) => {
      const displayName = p.id === "C" ? `Path C: ${labels.parents} Bridge + Refi` : p.name;
      const isSelected = st.selectedPath === p.id;
      const isBest = p.eligible && p.id === eligibleFamilyBest;
      const bDelta = p.metrics.buyerNetCost - baseBuyerCost;
      const fDelta = p.metrics.familyNetCost - baseFamilyCost;

      let statusBadge = "";
      if (!p.eligible) {
        statusBadge = `<span class="badge badge-red">Ineligible</span>`;
      } else if (isBest) {
        statusBadge = `<span class="badge badge-emerald">Lowest Family Cost</span>`;
      } else if (p.warnings.length > 0) {
        statusBadge = `<span class="badge badge-amber">Note</span>`;
      } else {
        statusBadge = `<span class="badge badge-navy">Baseline</span>`;
      }

      const preStr = `${fmtUsd(p.preMonthlyTotal, 2)}/mo`;
      const payStr = p.hasRefi ? `${preStr} → ${fmtUsd(p.postMonthlyTotal, 2)}/mo` : preStr;
      const miBreakdownRow =
        p.preMonthlyMI > 0
          ? `<div class="kv-row"><dt>Initial Payment Breakdown</dt><dd class="num" style="font-size:0.82rem;color:var(--ink-secondary);">${fmtUsd(p.preMonthlyPI, 2)} P&amp;I + ${fmtUsd(p.preMonthlyMI, 2)} MI</dd></div>`
          : "";

      const deltaHtml =
        p.id === "A"
          ? `<div class="path-delta" style="color:var(--ink-secondary);">Reference baseline</div>`
          : `<div class="path-delta ${fDelta <= 0 ? "delta-good" : "delta-bad"}">
              Family: ${fDelta <= 0 ? `Saves ${fmtUsd(Math.abs(fDelta))} ↓` : `Costs ${fmtUsd(fDelta)} more ↑`}
             </div>`;

      const resetNote =
        p.metrics.remainingMonthsAfterH > 0 && H === 360
          ? `<div class="kv-row"><dt>Remaining After Yr 30</dt><dd class="num" style="color:var(--amber-text);">${fmtUsd(p.metrics.endBalance)} (${p.metrics.remainingMonthsAfterH} mo left)</dd></div>`
          : `<div class="kv-row"><dt>Remaining Bal. at ${hLabel}</dt><dd class="num">${fmtUsd(p.metrics.endBalance)}</dd></div>`;

      const alertsHtml = [
        ...p.blockers.map((b) => `<li class="path-alert-item path-alert-blocker">✕ ${esc(b)}</li>`),
        ...p.warnings.map((w) => `<li class="path-alert-item path-alert-warn">! ${esc(w)}</li>`),
      ].join("");

      return `
        <article class="path-card ${isSelected ? "is-selected" : ""} ${!p.eligible ? "is-ineligible" : ""}">
          <div class="path-head">
            <h3 class="path-name">${esc(displayName)}</h3>
            ${statusBadge}
          </div>
          <div class="path-hero-metric">
            <div class="path-hero-label">Combined Family Net Cost (${hLabel})</div>
            <div class="path-hero-val num">${fmtUsd(p.metrics.familyNetCost)}</div>
            ${deltaHtml}
          </div>
          <dl class="kv-list">
            <div class="kv-row"><dt>${esc(labels.buyer)} Net Cost</dt><dd class="num">${fmtUsd(p.metrics.buyerNetCost)}${p.id !== "A" ? ` (${bDelta <= 0 ? "-" : "+"}${fmtUsd(Math.abs(bDelta))})` : ""}</dd></div>
            <div class="kv-row"><dt>Monthly Pmt (P&amp;I + MI)</dt><dd class="num">${payStr}</dd></div>
            ${miBreakdownRow}
            <div class="kv-row"><dt>Initial Loan / LTV</dt><dd class="num">${fmtUsd(p.initialLoan)} (${p.initialLtvPct.toFixed(1)}%)</dd></div>
            <div class="kv-row"><dt>External Bank &amp; Fees</dt><dd class="num">${fmtUsd(p.metrics.externalPaidToBanksAndFees)}</dd></div>
            ${resetNote}
          </dl>
          ${alertsHtml ? `<ul class="path-alerts">${alertsHtml}</ul>` : ""}
          <div class="path-footer no-print">
            <button type="button" class="btn btn-sm ${isSelected ? "btn-primary" : ""}" data-select-card="${p.id}" style="width:100%;">
              ${isSelected ? "Viewing 36-Mo Schedule Below ↓" : "Inspect 36-Mo Schedule ↓"}
            </button>
          </div>
        </article>
      `;
    })
    .join("");

  document.querySelectorAll("[data-select-card]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-select-card");
      updateState({ selectedPath: id });
      document.getElementById("schedule-section").scrollIntoView({ behavior: "smooth" });
    });
  });
}

function renderTimingSection(sweep, beBuyer, beFamily) {
  const yrs = sweep.fixedHorizonMonths / 12;
  document.getElementById("timing-subtitle").textContent = sweep.pinnedFromRefiHorizon
    ? `Pinned to a fixed ${yrs}-year horizon so Months 6–36 stay apples-to-apples (lower is better).`
    : `Evaluated at fixed ${yrs}-year horizon across refinance months 6–36 (lower is better).`;

  renderRefiTimingChart(
    document.getElementById("chart-refi-timing"),
    sweep,
    state,
    labels,
    timingMetricMode
  );

  document.getElementById("breakeven-strip").innerHTML = `
    <div>
      <strong>Break-Even Refi Rate (Combined Family vs. Bank Hold):</strong><br />
      <span>${esc(beFamily.message.replaceAll("Parents", labels.parents))}</span>
    </div>
    <div>
      <strong>Break-Even Refi Rate (${esc(labels.buyer)} Only vs. Bank Hold):</strong><br />
      <span>${esc(beBuyer.message.replaceAll("Parents", labels.parents))}</span>
    </div>
  `;
}

function renderOptimizer(opt) {
  const alerts = [];
  if (opt.discountPoints.pointsWarnBeforeRefi) {
    alerts.push(
      `<div class="banner banner-amber" style="margin-bottom:10px;">
        <strong>Rate Buydown Alert:</strong> Buying discount points takes <strong>${
          opt.discountPoints.activeBreakEvenMo ? `${opt.discountPoints.activeBreakEvenMo} months` : ">360 months"
        }</strong> to break even against a bigger down payment. Because you plan to refinance at <strong>Month ${state.refiMonth}</strong>, spending ${fmtUsd(
        opt.effectivePtsSpend
      )} on points leaves you <strong>${fmtUsd(Math.abs(opt.discountPoints.netVsDpAtRefiMonth))} worse off</strong> at refinance.
      </div>`
    );
  }
  if (opt.qmExceeded) {
    alerts.push(
      `<div class="banner" style="margin-bottom:10px;">
        ${fmtUsd(opt.deltaC)} equals ${opt.rawPoints.toFixed(2)} points, exceeding the CFPB 3.0% Qualified Mortgage (QM) Points &amp; Fees cap. Capped at <strong>3.00 points (${fmtUsd(
        opt.effectivePtsSpend
      )})</strong> with excess applied to principal.
      </div>`
    );
  }
  if (opt.pmiCliffTriggered) {
    alerts.push(
      `<div class="banner" style="background:var(--bg-emerald-tint);border-color:#b8d8cb;color:var(--emerald);margin-bottom:10px;">
        <strong>80% LTV PMI Cliff Detected:</strong> Putting ${fmtUsd(opt.deltaC)} into a bigger down payment crosses 80% LTV and eliminates <strong>${fmtUsd(
        opt.discountPoints.initialMi,
        2
      )}/mo</strong> of private mortgage insurance immediately!
      </div>`
    );
  }
  document.getElementById("optimizer-alerts").innerHTML = alerts.join("");

  const ptsCardWarn = opt.discountPoints.pointsWarnBeforeRefi;
  const reserveCard = opt.fhaReserveAlreadySufficient
    ? `<div class="opt-card">
        <h4>3. Hold Refi Cash Reserve</h4>
        <div class="opt-stat num" style="color:var(--ink-secondary);">Already Covered</div>
        <p class="opt-note">Your FHA preset already leaves ${fmtUsd(
          Math.max(0, state.buyerCashBudget - FHA_QUOTE_CONSTANTS.cashToClose)
        )} in liquid cash—more than enough for ${fmtUsd(state.refiClosingCosts)} refi closing costs.</p>
      </div>`
    : `<div class="opt-card">
        <h4>3. Hold Refi Cash Reserve</h4>
        <div class="opt-stat num">${opt.cashReserve.coversRefiFees ? "Covers 100% Refi Fees" : `Covers ${Math.round((opt.deltaC / Math.max(1, opt.cashReserve.refiFeesTarget)) * 100)}%`}</div>
        <p class="opt-note">Earns <strong>${fmtUsd(opt.cashReserve.interestEarnedByT)}</strong> before Month ${state.refiMonth} and avoids rolling ${fmtUsd(
        Math.min(opt.deltaC, opt.cashReserve.refiFeesTarget)
      )} into a new mortgage (leftover: ${fmtUsd(opt.cashReserve.leftoverAfterRefi)}).</p>
      </div>`;

  document.getElementById("optimizer-grid").innerHTML = `
    <div class="opt-card">
      <h4>1. Bigger Down Payment</h4>
      <div class="opt-stat num" style="color:var(--emerald);">${fmtUsd(opt.downPayment.monthlyPayment, 2)}/mo</div>
      <p class="opt-note">Loan drops to <strong>${fmtUsd(opt.downPayment.loanAmount)}</strong>. 100% of your ${fmtUsd(
    opt.deltaC
  )} becomes instant equity—preserved in full if you refinance at Month ${state.refiMonth}.</p>
    </div>
    <div class="opt-card ${ptsCardWarn ? "is-warn" : ""}">
      <h4>2. Discount Points (${opt.cappedPoints.toFixed(2)} pts)</h4>
      <div class="opt-stat num">${fmtUsd(opt.discountPoints.monthlyPayment, 2)}/mo</div>
      <p class="opt-note">Drops bank rate to <strong>${fmtPct(opt.ptsRate, 3)}</strong>. Equity break-even: <strong>${
    opt.discountPoints.activeBreakEvenMo ? `Mo ${opt.discountPoints.activeBreakEvenMo}` : "Never"
  }</strong> (simple cash payback: ${
    opt.discountPoints.simpleCashFlowPaybackMo ? `Mo ${opt.discountPoints.simpleCashFlowPaybackMo}` : "—"
  }).</p>
      ${
        !opt.isFha
          ? `<button id="btn-apply-points" class="btn btn-sm no-print" type="button" style="margin-top:auto;">Apply ${opt.cappedPoints.toFixed(2)} pts to Bank Loan</button>`
          : ""
      }
    </div>
    ${reserveCard}
    <div class="opt-card" style="border-color:#b8d8cb;background:var(--bg-emerald-tint);">
      <h4>4. Shrink ${esc(labels.parents)}' Bridge</h4>
      <div class="opt-stat num" style="color:var(--emerald);">−${fmtUsd(opt.shrinkBridge.reductionAmount)} Loan</div>
      <p class="opt-note">Cuts ${esc(labels.parents)}' check from ${fmtUsd(
    opt.shrinkBridge.parentsPrincipalBefore
  )} to <strong>${fmtUsd(opt.shrinkBridge.parentsPrincipalAfter)}</strong>, lowering bridge payment by ${fmtUsd(
    opt.shrinkBridge.bridgeMonthlyDrop,
    2
  )}/mo and post-refi payment by ${fmtUsd(opt.shrinkBridge.postRefiMonthlyDrop, 2)}/mo.</p>
    </div>
  `;

  const applyPtsBtn = document.getElementById("btn-apply-points");
  if (applyPtsBtn) {
    applyPtsBtn.addEventListener("click", () => {
      updateState({ bankPoints: opt.cappedPoints }, { recordUndo: true });
      showToast(`Applied ${opt.cappedPoints.toFixed(2)} discount points to Bank Loan.`, "Undo", () => {
        if (undoSnapshot) updateState(undoSnapshot);
      });
    });
  }

  renderOptimizerCrossingChart(document.getElementById("chart-optimizer"), opt, state.refiMonth);
}

function renderPayoutTable(tbl) {
  const pathTitle = tbl.pathId === "C" ? `Path C: ${labels.parents} Bridge + Refi` : tbl.pathName;
  document.getElementById("schedule-subtitle").textContent = `${pathTitle} — Exact monthly payments and refinance payoff milestone so everyone is aligned from Day 1.`;

  document.getElementById("schedule-summary-strip").innerHTML = tbl.summaryStrip
    .map(
      (item) => `
      <div class="strip-box">
        <div class="strip-label">${esc(item.label.replaceAll("Parents", labels.parents))}</div>
        <div class="strip-val num">${fmtUsd(item.value, 2)}</div>
      </div>`
    )
    .join("");

  const keyMilestones = new Set([1, 6, tbl.refiMonth, tbl.refiMonth + 1, 24, 36]);
  const renderRow = (r) => {
    const collapseClass = !mobileTableExpanded && !keyMilestones.has(r.month) ? "mobile-collapsed-row" : "";
    const refiClass = r.isRefiMonth ? "is-refi-row" : "";
    return `
      <tr class="${collapseClass} ${refiClass}">
        <td class="num">Mo ${r.month}${r.isRefiMonth ? " ★" : ""}</td>
        <td class="num">${fmtUsd(r.totalPayment, 2)}</td>
        <td class="num">${fmtUsd(r.interest, 2)}</td>
        <td class="num">${fmtUsd(r.principal, 2)}</td>
        <td class="num">${r.mi > 0 ? fmtUsd(r.mi, 2) : "—"}</td>
        <td class="num">${fmtUsd(r.endBalance, 2)}</td>
        <td class="num">${fmtUsd(r.phaseCumInterest, 2)}</td>
      </tr>
    `;
  };

  let html = `<tr class="phase-band"><td colspan="7">${esc(tbl.phase1Label.replaceAll("Family", labels.parents))}</td></tr>`;
  html += tbl.phase1Rows.map(renderRow).join("");

  if (tbl.milestone) {
    const ms = tbl.milestone;
    const recip = ms.payoffRecipient === "Parents" ? labels.parents : ms.payoffRecipient;
    const feeDesc = ms.rolledIn
      ? `${fmtUsd(ms.refiClosingCosts)} rolled into new loan`
      : `${fmtUsd(ms.refiClosingCosts)} paid out-of-pocket`;
    const paydownDesc =
      ms.cashPaydownFromReserve > 0
        ? ` • Reserve paydown to 80% LTV: ${fmtUsd(ms.cashPaydownFromReserve)}`
        : "";
    html += `
      <tr class="milestone-row">
        <td colspan="7">
          ★ <strong>Refinance &amp; Payoff Milestone (End of Month ${ms.atMonth}):</strong>
          Wire <span class="num">${fmtUsd(ms.payoffWireAmount, 2)}</span> to ${esc(recip)}
          • Refi Fees: ${feeDesc}${paydownDesc}
          • New Bank Loan Starts at <span class="num">${fmtUsd(ms.newBankLoanAmount, 2)}</span> (${fmtPct(ms.newRatePct, 3)} → <span class="num">${fmtUsd(ms.newMonthlyPayment, 2)}/mo</span>)
        </td>
      </tr>
      <tr class="phase-band"><td colspan="7">${esc(tbl.phase2Label)}</td></tr>
    `;
    html += tbl.phase2Rows.map(renderRow).join("");
  }

  document.getElementById("payout-tbody").innerHTML = html;

  const expBtn = document.getElementById("btn-mobile-expand-table");
  expBtn.textContent = mobileTableExpanded ? "Show Key Milestones Only" : "Expand All 36 Months";
}

function renderChecklistAndPrintMeta(sim) {
  document.getElementById("checklist-afr-text").textContent = `${sim.afrInfo.tier}: ${sim.afrInfo.note} Interest received by ${labels.parents} is taxable ordinary income, and a 0% loan over $100,000 triggers IRC § 7872 imputed interest.`;

  const dateStr = new Date().toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  document.getElementById("print-date-stamp").textContent = `Prepared ${dateStr}`;

  const qs = serializeStateToQuery(state);
  const fullUrl = `${window.location.origin}${window.location.pathname}${qs}`;
  document.getElementById("print-share-url").textContent = fullUrl;

  const assumptions = [
    ["Preset", state.bankLoanMode === "fha_quote" ? "Actual FHA Quote ($309,686)" : "Normalized Conventional"],
    ["Purchase Price", fmtUsd(state.purchasePrice)],
    [`${labels.buyer} Cash Budget`, fmtUsd(state.buyerCashBudget)],
    [`${labels.parents} Bridge Loan`, fmtUsd(sim.parentsBridgeSummary.principalDeployed)],
    ["Starting Bank Rate", fmtPct(sim.paths.A.effectiveInitialRate, 2)],
    ["Planned Refi", `Month ${state.refiMonth} @ ${fmtPct(state.refiRate, 3)}`],
    ["Refi Term / Fees", `${sim.refiTermMonths / 12} yr / ${fmtUsd(state.refiClosingCosts)} (${state.rollRefiCosts ? "rolled" : "OOP"})`],
    [`${labels.parents} Rate / Mode`, `${fmtPct(state.parentRate, 2)} (${state.parentRepaymentMode === "amortized" ? "Amortized" : "Interest-Only"})`],
    [`${labels.parents} Alt Yield`, fmtPct(state.parentAltYield, 2)],
    ["Family Lien", state.recordFamilyLien ? `Recorded (+${fmtUsd(state.lienFee)})` : `Unrecorded (+${fmtPct(state.cashOutRefiSpread, 3)} spread)`],
    ["Accounting Basis", state.accountingBasis === "tvm" ? `TVM (${fmtPct(state.buyerCashYield, 1)} yield)` : "Nominal Cash"],
    ["Taxes Included", state.includeTaxes ? `Yes (${labels.parents} ${state.parentMarginalTaxRate}%)` : "Pre-Tax"],
  ];

  document.getElementById("print-assumptions-grid").innerHTML = assumptions
    .map(([k, v]) => `<div><span style="color:#4c5660;">${esc(k)}:</span> <strong class="num">${esc(v)}</strong></div>`)
    .join("");
}

// --- CSV Export ---
function exportCsv() {
  const sim = simulatePaths(state);
  const tbl = build36MonthPayoutTable(sim, state.selectedPath);
  const lines = [
    `# Home Financing & Family Bridge Simulator — 36-Month Payout Schedule`,
    `# Path: ${tbl.pathName} | Price: ${state.purchasePrice} | Buyer Cash: ${state.buyerCashBudget} | Refi Month: ${state.refiMonth} | Target Refi Rate: ${state.refiRate}%`,
    `# Parents Rate: ${state.parentRate}% (${state.parentRepaymentMode}) | Lien Recorded: ${state.recordFamilyLien} | Roll Refi Costs: ${state.rollRefiCosts}`,
    `Month,Phase,Lender,MonthlyPayment,Interest,Principal,MI_PMI,EndingBalance,PhaseCumInterest`,
  ];
  const allRows = [...tbl.phase1Rows, ...tbl.phase2Rows];
  for (const r of allRows) {
    lines.push(
      [
        r.month,
        r.phase,
        r.lender,
        r.totalPayment.toFixed(2),
        r.interest.toFixed(2),
        r.principal.toFixed(2),
        r.mi.toFixed(2),
        r.endBalance.toFixed(2),
        r.phaseCumInterest.toFixed(2),
      ].join(",")
    );
  }
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `payout-schedule-path-${tbl.pathId.toLowerCase()}-36mo.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast("Downloaded 36-month payout schedule CSV.");
}

// --- Clipboard Helper with Fallback Modal ---
async function copyTextWithFallback(text, successMsg) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      showToast(successMsg);
      return;
    }
  } catch {
    // Fall back to modal
  }
  const modal = document.getElementById("share-modal");
  const ta = document.getElementById("share-fallback-text");
  ta.value = text;
  modal.hidden = false;
  ta.focus();
  ta.select();
}

// --- Event Wiring ---
function wireEvents() {
  // Preset Switchers (preserve Refi & Parents user overrides, offer Undo)
  document.getElementById("preset-conventional").addEventListener("click", () => {
    if (state.bankLoanMode === "conventional") return;
    updateState({ ...PRESET_CONVENTIONAL }, { recordUndo: true });
    showToast("Loaded Normalized Conventional ($100k cash) — kept your Refi & Parents settings.", "Undo", () => {
      if (undoSnapshot) updateState(undoSnapshot);
    });
  });

  document.getElementById("preset-fha").addEventListener("click", () => {
    if (state.bankLoanMode === "fha_quote") return;
    updateState({ ...PRESET_FHA_QUOTE }, { recordUndo: true });
    showToast("Loaded Actual FHA Quote ($309,686) — kept your Refi & Parents settings.", "Undo", () => {
      if (undoSnapshot) updateState(undoSnapshot);
    });
  });

  document.getElementById("btn-toggle-fha-mip").addEventListener("click", () => {
    updateState({
      fhaMipMode: state.fhaMipMode === "statutory_hud" ? "le_printed" : "statutory_hud",
    });
  });

  // Simple Brief vs Full Analysis View Mode
  document.getElementById("view-brief")?.addEventListener("click", () => {
    viewMode = "brief";
    renderAll();
  });
  document.getElementById("view-full")?.addEventListener("click", () => {
    viewMode = "full";
    renderAll();
  });
  document.getElementById("btn-expand-full-view")?.addEventListener("click", () => {
    viewMode = "full";
    renderAll();
    document.getElementById("charts-section").scrollIntoView({ behavior: "smooth" });
  });

  // Quick Levers (Sliders + Numeric Inputs + Steppers)
  const bindNumericPair = (field, rngId, numId) => {
    const rng = document.getElementById(rngId);
    const num = document.getElementById(numId);
    rng.addEventListener("input", () => {
      stressRestoreSnapshot = null;
      updateState({ [field]: Number(rng.value) });
    });
    num.addEventListener("change", () => {
      stressRestoreSnapshot = null;
      updateState({ [field]: Number(num.value) });
    });
  };
  bindNumericPair("refiMonth", "rng-refiMonth", "num-refiMonth");
  bindNumericPair("refiRate", "rng-refiRate", "num-refiRate");
  bindNumericPair("parentRate", "rng-parentRate", "num-parentRate");

  document.querySelectorAll("[data-step-target]").forEach((btn) => {
    btn.addEventListener("click", () => {
      stressRestoreSnapshot = null;
      const field = btn.getAttribute("data-step-target");
      const delta = Number(btn.getAttribute("data-step-delta"));
      const next = Math.round((state[field] + delta) * 1000) / 1000;
      updateState({ [field]: next });
    });
  });

  // Quick Parents Repayment Toggle
  document.getElementById("quick-pm-amort").addEventListener("click", () =>
    updateState({ parentRepaymentMode: "amortized" })
  );
  document.getElementById("quick-pm-io").addEventListener("click", () =>
    updateState({ parentRepaymentMode: "interest_only" })
  );

  // 1-Click Downside Stress Test
  document.getElementById("btn-stress-test").addEventListener("click", () => {
    if (stressRestoreSnapshot) {
      const restore = stressRestoreSnapshot;
      stressRestoreSnapshot = null;
      updateState(restore);
      showToast("Restored previous assumptions.");
    } else {
      stressRestoreSnapshot = { refiMonth: state.refiMonth, refiRate: state.refiRate };
      updateState({ refiMonth: 24, refiRate: 7.0 });
      showToast("Downside stress test active: 7.00% refi rate after a 24-month wait.");
    }
  });

  // Horizon & Accounting Basis
  document.querySelectorAll("[data-horizon]").forEach((btn) => {
    btn.addEventListener("click", () => updateState({ horizonMonths: btn.getAttribute("data-horizon") }));
  });
  document.querySelectorAll("[data-basis]").forEach((btn) => {
    btn.addEventListener("click", () => updateState({ accountingBasis: btn.getAttribute("data-basis") }));
  });

  // Timing Chart Metric Toggle
  document.getElementById("timing-metric-family").addEventListener("click", () => {
    timingMetricMode = "family";
    renderAll();
  });
  document.getElementById("timing-metric-buyer").addEventListener("click", () => {
    timingMetricMode = "buyer";
    renderAll();
  });

  // Optimizer Controls
  document.getElementById("rng-optSlice").addEventListener("input", (e) => {
    updateState({ optSlice: Number(e.target.value) });
  });
  document.getElementById("opt-src-extra").addEventListener("click", () => updateState({ optSource: "extra" }));
  document.getElementById("opt-src-reallocate").addEventListener("click", () => updateState({ optSource: "reallocate" }));

  // Schedule Path Selector & Mobile Expand & CSV
  document.querySelectorAll("[data-sched-path]").forEach((btn) => {
    btn.addEventListener("click", () => updateState({ selectedPath: btn.getAttribute("data-sched-path") }));
  });
  document.getElementById("btn-mobile-expand-table").addEventListener("click", () => {
    mobileTableExpanded = !mobileTableExpanded;
    renderAll();
  });
  document.getElementById("btn-download-csv").addEventListener("click", exportCsv);

  // Drawer Open / Close
  const drawer = document.getElementById("assumptions-drawer");
  const backdrop = document.getElementById("drawer-backdrop");
  const openDrawer = () => {
    drawer.hidden = false;
    backdrop.hidden = false;
    document.getElementById("btn-close-drawer").focus();
  };
  const closeDrawer = () => {
    drawer.hidden = true;
    backdrop.hidden = true;
  };
  document.getElementById("btn-open-drawer").addEventListener("click", openDrawer);
  document.getElementById("btn-close-drawer").addEventListener("click", closeDrawer);
  backdrop.addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!drawer.hidden) closeDrawer();
      document.getElementById("labels-modal").hidden = true;
      document.getElementById("share-modal").hidden = true;
    }
  });

  // Drawer Input Bindings
  const numFields = [
    ["inp-purchasePrice", "purchasePrice"],
    ["inp-buyerCashBudget", "buyerCashBudget"],
    ["inp-bankRate", "bankRate"],
    ["inp-bankClosingCosts", "bankClosingCosts"],
    ["inp-bankPoints", "bankPoints"],
    ["inp-pointsRateDropPerPoint", "pointsRateDropPerPoint"],
    ["inp-refiClosingCosts", "refiClosingCosts"],
    ["inp-pmiAnnualRate", "pmiAnnualRate"],
    ["inp-parentAltYield", "parentAltYield"],
    ["inp-cashClosingCosts", "cashClosingCosts"],
    ["inp-lienFee", "lienFee"],
    ["inp-cashOutRefiSpread", "cashOutRefiSpread"],
    ["inp-buyerCashYield", "buyerCashYield"],
    ["inp-parentMarginalTaxRate", "parentMarginalTaxRate"],
    ["inp-buyerMarginalTaxRate", "buyerMarginalTaxRate"],
  ];
  for (const [id, field] of numFields) {
    document.getElementById(id).addEventListener("change", (e) => {
      updateState({ [field]: Number(e.target.value) });
    });
  }

  const selFields = [
    ["sel-refiTermMode", "refiTermMode", false],
    ["sel-parentRepaymentMode", "parentRepaymentMode", false],
    ["sel-parentAmortMonths", "parentAmortMonths", true],
  ];
  for (const [id, field, isNum] of selFields) {
    document.getElementById(id).addEventListener("change", (e) => {
      updateState({ [field]: isNum ? Number(e.target.value) : e.target.value });
    });
  }

  const chkFields = [
    ["chk-rollRefiCosts", "rollRefiCosts"],
    ["chk-fhaAutoPaydown80", "fhaAutoPaydown80"],
    ["chk-recordFamilyLien", "recordFamilyLien"],
    ["chk-includeTaxes", "includeTaxes"],
    ["chk-buyerItemizes", "buyerItemizes"],
  ];
  for (const [id, field] of chkFields) {
    document.getElementById(id).addEventListener("change", (e) => {
      updateState({ [field]: e.target.checked });
    });
  }

  document.querySelectorAll("[data-parent-alt]").forEach((btn) => {
    btn.addEventListener("click", () =>
      updateState({ parentAltYield: Number(btn.getAttribute("data-parent-alt")) })
    );
  });

  // Shareable Link & Plain-Text Summary
  document.getElementById("btn-copy-link").addEventListener("click", () => {
    const qs = serializeStateToQuery(state);
    const url = `${window.location.origin}${window.location.pathname}${qs}`;
    copyTextWithFallback(url, "Shareable link copied (all settings preserved).");
  });

  document.getElementById("btn-copy-summary").addEventListener("click", () => {
    const sim = simulatePaths(state);
    const p = sim.parentsBridgeSummary;
    const qs = serializeStateToQuery(state);
    const url = `${window.location.origin}${window.location.pathname}${qs}`;
    const text = [
      `Home Financing Bridge Scenario (${fmtUsd(state.purchasePrice)} purchase, ${fmtUsd(state.buyerCashBudget)} ${labels.buyer} cash):`,
      `- ${labels.parents} Bridge: ${fmtUsd(p.principalDeployed)} @ ${fmtPct(state.parentRate)} (${state.parentRepaymentMode === "amortized" ? "Amortized" : "Interest-Only"}) for ${state.refiMonth} mo`,
      `- Monthly bridge payment: ${fmtUsd(p.monthlyCheck, 2)}/mo | Payoff wire at Mo ${state.refiMonth}: ${fmtUsd(p.payoffWireAtT, 2)}`,
      `- ${labels.parents} interest earned: ${fmtUsd(p.totalInterestEarned)} (vs. ${fmtUsd(p.benchmarkEarnedCurrent)} at ${fmtPct(state.parentAltYield, 1)} / ${fmtUsd(p.benchmarkEarnedHysa4)} at 4.0% HYSA)`,
      `- Post-refi payment @ ${fmtPct(sim.paths.C.refiEffectiveRate, 2)}: ${fmtUsd(sim.paths.C.postMonthlyTotal, 2)}/mo`,
      `Interactive simulator: ${url}`,
    ].join("\n");
    copyTextWithFallback(text, "Plain-text summary & link copied—ready to text or email.");
  });

  document.getElementById("btn-share-close").addEventListener("click", () => {
    document.getElementById("share-modal").hidden = true;
  });

  // Shared Scenario Banner Actions
  document.getElementById("btn-revert-link").addEventListener("click", () => {
    if (!initialSharedQuery) return;
    const parsed = parseStateFromQuery(initialSharedQuery);
    stressRestoreSnapshot = null;
    hasEditedSinceLoad = false;
    state = parsed.state;
    syncUrl(state);
    renderAll();
    showToast("Reverted to original shared link.");
  });

  document.getElementById("btn-reset-defaults").addEventListener("click", () => {
    stressRestoreSnapshot = null;
    updateState({ ...DEFAULT_STATE }, { fromReset: true });
    showToast("Reset to default Normalized Conventional scenario.");
  });

  // Print / Export PDF
  document.getElementById("btn-print").addEventListener("click", () => {
    // Re-render charts cleanly for print widths right before print dialog
    renderAll();
    window.print();
  });
  window.addEventListener("beforeprint", () => {
    renderAll();
  });

  // Device-Only Labels Modal
  const labelsModal = document.getElementById("labels-modal");
  document.getElementById("btn-personalize").addEventListener("click", () => {
    document.getElementById("inp-label-buyer").value = labels.buyer;
    document.getElementById("inp-label-parents").value = labels.parents;
    labelsModal.hidden = false;
  });
  document.getElementById("btn-labels-close").addEventListener("click", () => {
    labelsModal.hidden = true;
  });
  document.getElementById("btn-labels-reset").addEventListener("click", () => {
    labels = { buyer: "Buyer", parents: "Parents" };
    saveLabels(labels);
    labelsModal.hidden = true;
    renderAll();
    showToast("Reset labels to Buyer / Parents.");
  });
  document.getElementById("btn-labels-save").addEventListener("click", () => {
    labels = {
      buyer: document.getElementById("inp-label-buyer").value.trim().slice(0, 24) || "Buyer",
      parents: document.getElementById("inp-label-parents").value.trim().slice(0, 24) || "Parents",
    };
    saveLabels(labels);
    labelsModal.hidden = true;
    renderAll();
    showToast("Saved custom labels on this device only.");
  });

  // Responsive SVG Redraw on Resize
  let resizeTimer = null;
  const ro = new ResizeObserver(() => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => renderAll(), 120);
  });
  ro.observe(document.querySelector(".app-shell"));
}

wireEvents();
renderAll();
