/**
 * Pure, deterministic home financing & family bridge simulation engine.
 * - Zero DOM dependencies (runs identically in browser and Node.js test suite).
 * - Integer-cent scheduled amortization for zero penny drift across all 360 months.
 * - Symmetric TVM-adjusted wealth accounting AND nominal cash-outlay accounting.
 * - Enforces Fannie/Freddie cash-out seasoning (Months 7-11 dead zone), 80% LTV caps,
 *   statutory HUD ML 2023-05 FHA MIP vs. LE-printed comparison, and post-refi PMI parity.
 */

export const SCHEMA_VERSION = 1;

// Exact figures derived from the anonymized Loan Estimate preset
export const FHA_QUOTE_CONSTANTS = Object.freeze({
  purchasePrice: 315399,
  baseLoan: 304360,
  ufmipAmount: 5326,
  totalLoanAmount: 309686, // 304,360 + 5,326 (1.75% UFMIP)
  bankRate: 6.99,
  termMonths: 360,
  loanCostsTotal: 16723, // Sections A+B+C (includes $5,326 financed UFMIP)
  govFeesSectionE: 1305, // Section E recording/transfer
  sunkCashFees: 12702, // 16,723 - 5,326 + 1,305
  otherCostsTotal: 6986, // Sections E+F+G+H
  prepaidsAndEscrowGross: 5681, // 6,986 - 1,305 (Sections F+G+H)
  unverifiedPage2Adj: 350, // Gap between (DP + CC - UFMIP) = 29,422 and CashToClose = 29,072
  escrowAndPrepaidAssetNet: 5331, // 5,681 - 350 (reconciles Day-0 balance sheet to exact $18,028 sunk fees)
  cashToClose: 29072,
  statutoryMipRatePct: 0.55, // HUD ML 2023-05 for 30-yr LTV > 95% (life of loan)
  statutoryMipMonths: 360,
  lePrintedMipRatePct: 0.50, // Matches LE $126/mo Yr 1 & $149,105 5-yr total (LOS error)
  lePrintedMipMonths: 132, // Years 1-11 as printed on LE
});

export const PRESET_CONVENTIONAL = Object.freeze({
  bankLoanMode: "conventional",
  purchasePrice: 315399,
  bankRate: 6.99,
  bankClosingCosts: 6500,
  bankPoints: 0,
  pointsRateDropPerPoint: 0.25,
  pmiAnnualRate: 0.55,
  fhaMipMode: "statutory_hud",
  fhaAutoPaydown80: true,
});

export const PRESET_FHA_QUOTE = Object.freeze({
  bankLoanMode: "fha_quote",
  purchasePrice: FHA_QUOTE_CONSTANTS.purchasePrice,
  bankRate: FHA_QUOTE_CONSTANTS.bankRate,
  bankClosingCosts: FHA_QUOTE_CONSTANTS.sunkCashFees,
  bankPoints: 0,
  pointsRateDropPerPoint: 0.25,
  pmiAnnualRate: 0.55,
  fhaMipMode: "statutory_hud",
  fhaAutoPaydown80: true,
});

export const DEFAULT_STATE = Object.freeze({
  ...PRESET_CONVENTIONAL,
  buyerCashBudget: 100000,
  bankTermMonths: 360,
  refiMonth: 12,
  refiRate: 5.75,
  refiTermMode: "360", // "360" | "240" | "180" | "match_remaining"
  refiClosingCosts: 4500,
  rollRefiCosts: true,
  parentRepaymentMode: "amortized", // "amortized" | "interest_only"
  parentAmortMonths: 360, // 180 | 240 | 360
  parentRate: 4.5,
  parentAltYield: 0.5,
  cashClosingCosts: 2500,
  recordFamilyLien: true,
  lienFee: 1500,
  cashOutRefiSpread: 0.375,
  accountingBasis: "tvm", // "tvm" | "nominal"
  buyerCashYield: 4.0,
  includeTaxes: false,
  parentMarginalTaxRate: 24,
  buyerMarginalTaxRate: 22,
  buyerItemizes: false,
  horizonMonths: "60", // "T" | "60" | "120" | "360"
  selectedPath: "C", // "C" | "B" | "A"
  optSlice: 5000,
  optSource: "extra", // "extra" | "reallocate"
});

export const FIELD_SPECS = Object.freeze({
  bankLoanMode: { key: "m", type: "enum", values: ["conventional", "fha_quote"] },
  purchasePrice: { key: "p", type: "number", min: 50000, max: 2000000, step: 1 },
  buyerCashBudget: { key: "c", type: "number", min: 0, max: 2000000, step: 1 },
  bankRate: { key: "br", type: "number", min: 1.0, max: 12.0, step: 0.001 },
  bankTermMonths: { key: "bt", type: "enum", values: [180, 240, 360] },
  bankClosingCosts: { key: "bc", type: "number", min: 0, max: 50000, step: 1 },
  bankPoints: { key: "bp", type: "number", min: 0, max: 4.0, step: 0.01 },
  pointsRateDropPerPoint: { key: "pd", type: "number", min: 0.05, max: 0.75, step: 0.01 },
  pmiAnnualRate: { key: "pmi", type: "number", min: 0, max: 2.5, step: 0.01 },
  fhaMipMode: { key: "fm", type: "enum", values: ["statutory_hud", "le_printed"] },
  fhaAutoPaydown80: { key: "fa", type: "boolean" },
  refiMonth: { key: "t", type: "int", min: 6, max: 36 },
  refiRate: { key: "rr", type: "number", min: 2.0, max: 10.0, step: 0.001 },
  refiTermMode: { key: "rt", type: "enum", values: ["360", "240", "180", "match_remaining"] },
  refiClosingCosts: { key: "rc", type: "number", min: 0, max: 25000, step: 1 },
  rollRefiCosts: { key: "rlc", type: "boolean" },
  parentRepaymentMode: { key: "pm", type: "enum", values: ["amortized", "interest_only"] },
  parentAmortMonths: { key: "pam", type: "enum", values: [180, 240, 360] },
  parentRate: { key: "pr", type: "number", min: 0, max: 10.0, step: 0.001 },
  parentAltYield: { key: "pa", type: "number", min: 0, max: 10.0, step: 0.01 },
  cashClosingCosts: { key: "cc", type: "number", min: 0, max: 25000, step: 1 },
  recordFamilyLien: { key: "rl", type: "boolean" },
  lienFee: { key: "lf", type: "number", min: 0, max: 10000, step: 1 },
  cashOutRefiSpread: { key: "cs", type: "number", min: 0, max: 2.0, step: 0.001 },
  accountingBasis: { key: "ab", type: "enum", values: ["tvm", "nominal"] },
  buyerCashYield: { key: "by", type: "number", min: 0, max: 10.0, step: 0.01 },
  includeTaxes: { key: "tx", type: "boolean" },
  parentMarginalTaxRate: { key: "ptx", type: "number", min: 0, max: 50, step: 1 },
  buyerMarginalTaxRate: { key: "btx", type: "number", min: 0, max: 50, step: 1 },
  buyerItemizes: { key: "bi", type: "boolean" },
  horizonMonths: { key: "h", type: "enum", values: ["T", "60", "120", "360"] },
  selectedPath: { key: "sel", type: "enum", values: ["C", "B", "A"] },
  optSlice: { key: "os", type: "number", min: 1000, max: 30000, step: 100 },
  optSource: { key: "oso", type: "enum", values: ["extra", "reallocate"] },
});

export function clamp(val, min, max) {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

export function normalizeZero(num) {
  return Object.is(num, -0) || Math.abs(num) < 1e-10 ? 0 : num;
}

export function toCents(dollars) {
  return Math.round(dollars * 100);
}

export function fromCents(cents) {
  return normalizeZero(cents / 100);
}

export function sanitizeState(raw = {}) {
  const out = { ...DEFAULT_STATE };
  for (const [field, spec] of Object.entries(FIELD_SPECS)) {
    if (raw[field] === undefined || raw[field] === null) continue;
    const v = raw[field];
    if (spec.type === "boolean") {
      out[field] = v === true || v === "1" || v === "true";
    } else if (spec.type === "enum") {
      const coerced = typeof spec.values[0] === "number" ? Number(v) : String(v);
      if (spec.values.includes(coerced)) out[field] = coerced;
    } else if (spec.type === "int") {
      const n = Math.round(Number(v));
      if (Number.isFinite(n)) out[field] = clamp(n, spec.min, spec.max);
    } else if (spec.type === "number") {
      const n = Number(v);
      if (Number.isFinite(n)) out[field] = clamp(n, spec.min, spec.max);
    }
  }
  // In FHA Quote mode, enforce locked Loan Estimate fields so preset stays faithful to disclosures
  if (out.bankLoanMode === "fha_quote") {
    out.purchasePrice = FHA_QUOTE_CONSTANTS.purchasePrice;
    out.bankRate = FHA_QUOTE_CONSTANTS.bankRate;
    out.bankTermMonths = FHA_QUOTE_CONSTANTS.termMonths;
    out.bankClosingCosts = FHA_QUOTE_CONSTANTS.sunkCashFees;
    out.bankPoints = 0;
  }
  return out;
}

/**
 * Standard level monthly P&I payment in integer cents.
 */
export function calcMonthlyPaymentCents(principalCents, annualRatePct, termMonths) {
  if (principalCents <= 0 || termMonths <= 0) return 0;
  const i = annualRatePct / 1200;
  if (i <= 0) return Math.round(principalCents / termMonths);
  const factor = Math.pow(1 + i, termMonths);
  return Math.round((principalCents * i * factor) / (factor - 1));
}

/**
 * Compute HUD annual declining FHA monthly MIP schedule on the BASE loan (excluding UFMIP).
 * Per HUD Handbook 4000.1, annual MIP = annualRate * average scheduled unpaid principal
 * balance of the base loan during each 12-month loan year, divided by 12.
 */
export function buildFhaMipMonthlyScheduleCents(baseLoanCents, annualRatePct, termMonths, mipRatePct, mipMonths) {
  const schedule = new Array(termMonths).fill(0);
  if (baseLoanCents <= 0 || mipRatePct <= 0 || mipMonths <= 0) return schedule;

  const pmt = calcMonthlyPaymentCents(baseLoanCents, annualRatePct, termMonths);
  const i = annualRatePct / 1200;
  let bal = baseLoanCents;
  const endBalances = new Array(termMonths);
  for (let m = 0; m < termMonths; m++) {
    const interest = Math.round(bal * i);
    const principal = m === termMonths - 1 || bal + interest <= pmt ? bal : pmt - interest;
    bal = Math.max(0, bal - principal);
    endBalances[m] = bal;
  }

  const totalYears = Math.ceil(Math.min(termMonths, mipMonths) / 12);
  for (let y = 0; y < totalYears; y++) {
    const startIdx = y * 12;
    const endIdx = Math.min(startIdx + 12, termMonths);
    let sumBal = 0;
    let prev = startIdx === 0 ? baseLoanCents : endBalances[startIdx - 1];
    for (let m = startIdx; m < endIdx; m++) {
      // HUD average unpaid balance for the 12-month period uses beginning/monthly scheduled balances
      sumBal += prev;
      prev = endBalances[m];
    }
    const avgBal = sumBal / (endIdx - startIdx);
    const monthlyMip = Math.round((avgBal * (mipRatePct / 100)) / 12);
    for (let m = startIdx; m < endIdx && m < mipMonths; m++) {
      schedule[m] = monthlyMip;
    }
  }
  return schedule;
}

/**
 * Integer-cent loan amortization engine (amortizing or interest-only).
 * Returns array of length `monthsToSimulate`, 1-indexed via `row.month`.
 */
export function buildAmortSchedule(principalCents, annualRatePct, termMonths, options = {}) {
  const {
    monthsToSimulate = termMonths,
    interestOnly = false,
    purchasePriceCents = 0,
    pmiAnnualRatePct = 0,
    fhaMipScheduleCents = null,
    lender = "bank",
  } = options;

  const rows = [];
  if (monthsToSimulate <= 0) return rows;

  const i = annualRatePct / 1200;
  const pmtCents = interestOnly
    ? Math.round(principalCents * i)
    : calcMonthlyPaymentCents(principalCents, annualRatePct, termMonths);

  const ltv0 = purchasePriceCents > 0 ? principalCents / purchasePriceCents : 0;
  const hasConvPmi = !fhaMipScheduleCents && pmiAnnualRatePct > 0 && ltv0 > 0.8000001;
  const pmiDropThreshold = Math.round(purchasePriceCents * 0.78);
  const monthlyConvPmiCents = hasConvPmi
    ? Math.round((principalCents * (pmiAnnualRatePct / 100)) / 12)
    : 0;

  let balance = Math.max(0, Math.round(principalCents));
  let pmiActive = hasConvPmi;

  for (let m = 1; m <= monthsToSimulate; m++) {
    if (balance <= 0) {
      rows.push({
        month: m,
        lender,
        beginBalanceCents: 0,
        paymentCents: 0,
        interestCents: 0,
        principalCents: 0,
        miCents: 0,
        totalPaymentCents: 0,
        endBalanceCents: 0,
      });
      continue;
    }

    const beginBalance = balance;
    const interestCents = Math.round(beginBalance * i);
    let principalPay = 0;
    let piPayment = 0;

    if (interestOnly) {
      principalPay = 0;
      piPayment = interestCents;
    } else if (m === termMonths || beginBalance + interestCents <= pmtCents) {
      principalPay = beginBalance;
      piPayment = principalPay + interestCents;
    } else {
      principalPay = Math.max(0, pmtCents - interestCents);
      piPayment = pmtCents;
    }

    const endBalance = Math.max(0, beginBalance - principalPay);

    let miCents = 0;
    if (fhaMipScheduleCents) {
      miCents = m - 1 < fhaMipScheduleCents.length ? fhaMipScheduleCents[m - 1] : 0;
    } else if (pmiActive) {
      miCents = monthlyConvPmiCents;
      if (endBalance <= pmiDropThreshold) {
        pmiActive = false;
      }
    }

    rows.push({
      month: m,
      lender,
      beginBalanceCents: beginBalance,
      paymentCents: piPayment,
      interestCents,
      principalCents: principalPay,
      miCents,
      totalPaymentCents: piPayment + miCents,
      endBalanceCents: endBalance,
    });

    balance = endBalance;
  }

  return rows;
}

/**
 * Determine effective IRS AFR maturity tier description based on bridge note structure.
 */
export function getAfrTierInfo(state) {
  const balloonTerm = state.refiMonth <= 36;
  if (balloonTerm) {
    return {
      tier: "Short-Term Monthly AFR (≤ 3 yrs)",
      note: "Applies when the promissory note includes a stated maturity or balloon call of 3 years or less. Verify the current month's Monthly Compounding AFR at irs.gov/applicable-federal-rates before signing.",
      sampleBand: "Verify current month's Short-Term Monthly AFR",
    };
  }
  return {
    tier: "Long-Term Monthly AFR (> 9 yrs)",
    note: "Applies to a 30-year stated note without a ≤ 3-year balloon clause. Verify the current month's Monthly Compounding AFR at irs.gov/applicable-federal-rates.",
    sampleBand: "Verify current month's Long-Term Monthly AFR",
  };
}

/**
 * Resolve horizonMonths ("T" | "60" | "120" | "360") into an integer month count.
 */
export function resolveHorizonMonths(state) {
  if (state.horizonMonths === "T") return state.refiMonth;
  return Number(state.horizonMonths) || 60;
}

/**
 * Resolve refi term in months from refiTermMode.
 */
export function resolveRefiTermMonths(state) {
  if (state.refiTermMode === "match_remaining") {
    return Math.max(12, state.bankTermMonths - state.refiMonth);
  }
  return Number(state.refiTermMode) || 360;
}

/**
 * Evaluate a single simulated path at a given horizon H (in both TVM and Nominal bases).
 */
function evaluatePathAtHorizon(pathData, state, H) {
  const P = toCents(state.purchasePrice);
  const C_buyer = toCents(state.buyerCashBudget);
  const T = state.refiMonth;

  const buyerTaxFactor = state.includeTaxes ? 1 - state.buyerMarginalTaxRate / 100 : 1;
  const i_b = (state.buyerCashYield / 1200) * buyerTaxFactor;

  const parentTaxFactor = state.includeTaxes ? 1 - state.parentMarginalTaxRate / 100 : 1;
  const i_p = (state.parentAltYield / 1200) * parentTaxFactor;

  // Buyer MID rate applies only if includeTaxes && buyerItemizes; NEVER on unrecorded family loan!
  const midRateBank = state.includeTaxes && state.buyerItemizes ? state.buyerMarginalTaxRate / 100 : 0;
  const midRateParent =
    state.includeTaxes && state.buyerItemizes && state.recordFamilyLien
      ? state.buyerMarginalTaxRate / 100
      : 0;

  let cumInterestCents = 0;
  let cumBankInterestCents = 0;
  let cumParentInterestCents = 0;
  let cumMiCents = 0;
  let cumPrincipalCents = 0;
  let cumBuyerTaxSavingsCents = 0;
  let cumPaymentsOutCents = 0;
  let fvOutflowsTvm = 0;

  for (let m = 1; m <= H; m++) {
    const row = pathData.rows[m - 1];
    if (!row) continue;

    cumInterestCents += row.interestCents;
    if (row.lender === "parents") {
      cumParentInterestCents += row.interestCents;
    } else {
      cumBankInterestCents += row.interestCents;
    }
    cumMiCents += row.miCents;
    cumPrincipalCents += row.principalCents;

    const midRate = row.lender === "parents" ? midRateParent : midRateBank;
    const taxSavingsCents = row.interestCents * midRate;
    cumBuyerTaxSavingsCents += taxSavingsCents;

    // Regular monthly outflow net of MID tax savings
    let cfCents = row.totalPaymentCents - taxSavingsCents;

    // Include one-time Month-T refi cash flows (out-of-pocket refi costs + FHA reserve paydown)
    if (m === T && pathData.hasRefi) {
      cfCents += pathData.refiCashFromReserveCents + pathData.refiExtraOopCents;
    }

    cumPaymentsOutCents += cfCents;
    fvOutflowsTvm += cfCents * Math.pow(1 + i_b, H - m);
  }

  // Remaining loan balance at end of Month H
  let endBalanceCents = 0;
  if (H === 0) {
    endBalanceCents = pathData.initialLoanCents;
  } else if (H <= pathData.rows.length) {
    endBalanceCents = pathData.rows[H - 1].endBalanceCents;
    // If H === T and path refinanced, post-refi starting balance includes rolled refi costs & minus paydown!
    if (H === T && pathData.hasRefi) {
      endBalanceCents = pathData.refiNewLoanCents;
    }
  }

  const homeEquityCents = P - endBalanceCents;
  const escrowAssetCents = pathData.escrowAssetCents || 0;

  // Nominal Buyer Net Cost (i_b = 0):
  // = (C_buyer - S_0) + sum(cf_m) - homeEquity - escrowAsset
  const day0CashSpentCents = C_buyer - pathData.day0ReserveCents;
  const buyerNetCostNominalCents =
    day0CashSpentCents + cumPaymentsOutCents - homeEquityCents - escrowAssetCents;

  // TVM-Adjusted Buyer Net Cost (exact symmetric opportunity cost at i_b):
  // = (C_buyer - S_0)*(1+i_b)^H + sum(cf_m*(1+i_b)^(H-m)) - homeEquity - escrowAsset
  const buyerNetCostTvmCents =
    day0CashSpentCents * Math.pow(1 + i_b, H) + fvOutflowsTvm - homeEquityCents - escrowAssetCents;

  // Refi closing cost incurred by Horizon H (for transparent fee breakdown)
  const refiFeesIncurredCents = pathData.hasRefi && H >= T ? pathData.refiClosingCostsCents : 0;
  const totalExternalFeesCents = pathData.day0SunkFeesCents + refiFeesIncurredCents;

  // Parents' Accounting (Only Path C deploys L_{p,0}; Paths A & B keep L_{p,0} in benchmark -> Δ = 0)
  const Lp0 = pathData.parentPrincipalDeployedCents || 0;
  let parentsInterestEarnedCents = 0;
  let parentsInterestAfterTaxCents = 0;
  let parentsBenchmarkAtTCents = 0;
  let parentsNetGainNominalCents = 0;
  let parentsNetGainAtTTvmCents = 0;
  let parentsNetGainAtHTvmCents = 0;
  let parentsContractApyPct = 0;
  let parentsRealizedMirrPct = 0;
  let parentsPayoffAtTCents = 0;

  if (pathData.id === "C" && Lp0 > 0) {
    const activeBridgeMonths = Math.min(H, T);
    let fvReceiptsAtT = 0;
    let rawIntAtT = 0;

    for (let m = 1; m <= T; m++) {
      const row = pathData.rows[m - 1];
      if (!row || row.lender !== "parents") continue;
      rawIntAtT += row.interestCents;
      const netReceipt = row.paymentCents - row.interestCents * (1 - parentTaxFactor);
      fvReceiptsAtT += netReceipt * Math.pow(1 + i_p, T - m);
    }
    parentsPayoffAtTCents = pathData.refiPayoffBeforeRefiCents;

    // Interest earned up to Horizon H (caps at Month T since Parents are paid off at T)
    let rawIntUpToH = 0;
    for (let m = 1; m <= activeBridgeMonths; m++) {
      const row = pathData.rows[m - 1];
      if (row && row.lender === "parents") rawIntUpToH += row.interestCents;
    }

    parentsInterestEarnedCents = rawIntUpToH;
    parentsInterestAfterTaxCents = rawIntUpToH * parentTaxFactor;

    const benchMonths = activeBridgeMonths;
    parentsBenchmarkAtTCents = Lp0 * (Math.pow(1 + i_p, benchMonths) - 1);

    // Nominal net gain for Parents = after-tax interest received - benchmark alternative yield over bridge
    parentsNetGainNominalCents = parentsInterestAfterTaxCents - parentsBenchmarkAtTCents;

    // TVM-adjusted Parents ending wealth at Month T vs benchmark
    const fvParentsCAtT = parentsPayoffAtTCents + fvReceiptsAtT;
    const fvParentsAltAtT = Lp0 * Math.pow(1 + i_p, T);
    parentsNetGainAtTTvmCents = fvParentsCAtT - fvParentsAltAtT;

    // Compound Parents' Month-T advantage to Horizon H (when H >= T)
    if (H >= T) {
      parentsNetGainAtHTvmCents = parentsNetGainAtTTvmCents * Math.pow(1 + i_p, H - T);
    } else {
      // Partial horizon H < T
      let fvReceiptsAtH = 0;
      for (let m = 1; m <= H; m++) {
        const row = pathData.rows[m - 1];
        const netReceipt = row.paymentCents - row.interestCents * (1 - parentTaxFactor);
        fvReceiptsAtH += netReceipt * Math.pow(1 + i_p, H - m);
      }
      const balAtH = H === 0 ? Lp0 : pathData.rows[H - 1].endBalanceCents;
      parentsNetGainAtHTvmCents = balAtH + fvReceiptsAtH - Lp0 * Math.pow(1 + i_p, H);
    }

    parentsContractApyPct = (Math.pow(1 + state.parentRate / 1200, 12) - 1) * 100;
    parentsRealizedMirrPct =
      T > 0 && fvParentsCAtT > 0 ? (Math.pow(fvParentsCAtT / Lp0, 12 / T) - 1) * 100 : 0;
  }

  // Combined Family Net Cost
  const familyNetCostNominalCents = buyerNetCostNominalCents - parentsNetGainNominalCents;
  const familyNetCostTvmCents = buyerNetCostTvmCents - parentsNetGainAtHTvmCents;

  // Pure external cash paid to banks & third parties (strictly excludes intra-family interest)
  const externalPaidToBanksAndFeesCents = cumBankInterestCents + cumMiCents + totalExternalFeesCents;

  // Remaining months after Horizon H (exposes 30-yr refi term reset at H = 360)
  const totalMaturityMonth = pathData.hasRefi ? T + pathData.refiTermMonths : state.bankTermMonths;
  const remainingMonthsAfterH = Math.max(0, totalMaturityMonth - H);

  return {
    horizonMonths: H,
    buyerNetCostNominal: fromCents(Math.round(buyerNetCostNominalCents)),
    buyerNetCostTvm: fromCents(Math.round(buyerNetCostTvmCents)),
    buyerNetCost: fromCents(
      Math.round(state.accountingBasis === "tvm" ? buyerNetCostTvmCents : buyerNetCostNominalCents)
    ),
    familyNetCostNominal: fromCents(Math.round(familyNetCostNominalCents)),
    familyNetCostTvm: fromCents(Math.round(familyNetCostTvmCents)),
    familyNetCost: fromCents(
      Math.round(state.accountingBasis === "tvm" ? familyNetCostTvmCents : familyNetCostNominalCents)
    ),
    cumInterest: fromCents(Math.round(cumInterestCents)),
    cumBankInterest: fromCents(Math.round(cumBankInterestCents)),
    cumParentInterest: fromCents(Math.round(cumParentInterestCents)),
    cumMi: fromCents(Math.round(cumMiCents)),
    cumPrincipal: fromCents(Math.round(cumPrincipalCents)),
    totalExternalFees: fromCents(Math.round(totalExternalFeesCents)),
    externalPaidToBanksAndFees: fromCents(Math.round(externalPaidToBanksAndFeesCents)),
    cumBuyerTaxSavings: fromCents(Math.round(cumBuyerTaxSavingsCents)),
    endBalance: fromCents(Math.round(endBalanceCents)),
    homeEquity: fromCents(Math.round(homeEquityCents)),
    remainingMonthsAfterH,
    totalMaturityMonth,
    parents: {
      principalDeployed: fromCents(Lp0),
      interestEarned: fromCents(Math.round(parentsInterestEarnedCents)),
      interestAfterTax: fromCents(Math.round(parentsInterestAfterTaxCents)),
      benchmarkEarned: fromCents(Math.round(parentsBenchmarkAtTCents)),
      netGainNominal: fromCents(Math.round(parentsNetGainNominalCents)),
      netGainAtTTvm: fromCents(Math.round(parentsNetGainAtTTvmCents)),
      netGainAtHTvm: fromCents(Math.round(parentsNetGainAtHTvmCents)),
      netGain: fromCents(
        Math.round(state.accountingBasis === "tvm" ? parentsNetGainAtHTvmCents : parentsNetGainNominalCents)
      ),
      contractApyPct: normalizeZero(parentsContractApyPct),
      realizedMirrPct: normalizeZero(parentsRealizedMirrPct),
      payoffAtT: fromCents(Math.round(parentsPayoffAtTCents)),
    },
  };
}

/**
 * Simulate Paths A, B, and C from Month 0 through Month 360.
 */
export function simulatePaths(rawState, overrideHorizon = null) {
  const state = sanitizeState(rawState);
  const P = toCents(state.purchasePrice);
  const C_buyer = toCents(state.buyerCashBudget);
  const T = state.refiMonth;
  const H = overrideHorizon !== null ? overrideHorizon : resolveHorizonMonths(state);
  const refiTermMonths = resolveRefiTermMonths(state);
  const refiClosingCostsCents = toCents(state.refiClosingCosts);
  const buyerTaxFactor = state.includeTaxes ? 1 - state.buyerMarginalTaxRate / 100 : 1;
  const i_b = (state.buyerCashYield / 1200) * buyerTaxFactor;

  // --- DAY 0: BANK LOAN BASELINE (PATHS A & B) ---
  let bankInitialLoanCents = 0;
  let bankDownPaymentCents = 0;
  let bankPointsCostCents = 0;
  let bankDay0SunkFeesCents = 0;
  let bankDay0ReserveCents = 0;
  let bankEscrowAssetCents = 0;
  let bankEffectiveRate = state.bankRate;
  let bankEligible = true;
  const bankWarnings = [];
  const bankBlockers = [];
  let fhaMipSchedule = null;

  if (state.bankLoanMode === "fha_quote") {
    bankInitialLoanCents = toCents(FHA_QUOTE_CONSTANTS.totalLoanAmount);
    bankDownPaymentCents = toCents(FHA_QUOTE_CONSTANTS.purchasePrice - FHA_QUOTE_CONSTANTS.baseLoan);
    bankDay0SunkFeesCents = toCents(
      FHA_QUOTE_CONSTANTS.sunkCashFees + FHA_QUOTE_CONSTANTS.ufmipAmount
    );
    bankEscrowAssetCents = toCents(FHA_QUOTE_CONSTANTS.escrowAndPrepaidAssetNet);
    const minCash = toCents(FHA_QUOTE_CONSTANTS.cashToClose);
    if (C_buyer < minCash) {
      bankEligible = false;
      bankBlockers.push(
        `FHA Quote requires at least $${FHA_QUOTE_CONSTANTS.cashToClose.toLocaleString()} cash to close (short by $${fromCents(
          minCash - C_buyer
        ).toLocaleString()}).`
      );
      bankDay0ReserveCents = C_buyer - minCash; // negative tracks shortfall honestly; no phantom cash!
    } else {
      bankDay0ReserveCents = C_buyer - minCash;
    }

    const useStatutory = state.fhaMipMode === "statutory_hud";
    fhaMipSchedule = buildFhaMipMonthlyScheduleCents(
      toCents(FHA_QUOTE_CONSTANTS.baseLoan),
      FHA_QUOTE_CONSTANTS.bankRate,
      FHA_QUOTE_CONSTANTS.termMonths,
      useStatutory ? FHA_QUOTE_CONSTANTS.statutoryMipRatePct : FHA_QUOTE_CONSTANTS.lePrintedMipRatePct,
      useStatutory ? FHA_QUOTE_CONSTANTS.statutoryMipMonths : FHA_QUOTE_CONSTANTS.lePrintedMipMonths
    );

    if (!useStatutory) {
      bankWarnings.push(
        "Showing LE-printed MIP (0.50% for 11 yrs). At 96.5% LTV, statutory HUD ML 2023-05 requires 0.55% for all 30 years (+$16,720)."
      );
    }
  } else {
    // Conventional Normalized Day-0 Cash Conservation
    const p = clamp(state.bankPoints, 0, 4) / 100;
    const ccBankCents = toCents(state.bankClosingCosts);
    bankEffectiveRate = Math.max(0, state.bankRate - state.bankPoints * state.pointsRateDropPerPoint);

    if (state.bankPoints > 3.0) {
      bankWarnings.push(
        `${state.bankPoints.toFixed(2)} points exceeds the CFPB Qualified Mortgage (QM) 3% Points & Fees threshold.`
      );
    }

    const maxLoanCents = Math.round(P * 0.97);
    const minCashCents = P - maxLoanCents + ccBankCents + Math.round(p * maxLoanCents);

    if (C_buyer < minCashCents) {
      bankEligible = false;
      bankBlockers.push(
        `Conventional financing (max 97% LTV) requires at least $${fromCents(
          minCashCents
        ).toLocaleString()} cash to close (short by $${fromCents(minCashCents - C_buyer).toLocaleString()}).`
      );
      bankInitialLoanCents = maxLoanCents;
      bankPointsCostCents = Math.round(p * bankInitialLoanCents);
      bankDownPaymentCents = P - bankInitialLoanCents;
      bankDay0SunkFeesCents = ccBankCents + bankPointsCostCents;
      bankDay0ReserveCents = C_buyer - minCashCents;
    } else if (C_buyer >= P + ccBankCents) {
      bankInitialLoanCents = 0;
      bankPointsCostCents = 0;
      bankDownPaymentCents = P;
      bankDay0SunkFeesCents = ccBankCents;
      bankDay0ReserveCents = C_buyer - (P + ccBankCents);
    } else {
      bankInitialLoanCents = Math.round((P + ccBankCents - C_buyer) / (1 - p));
      bankPointsCostCents = Math.round(p * bankInitialLoanCents);
      bankDownPaymentCents = P - bankInitialLoanCents;
      bankDay0SunkFeesCents = ccBankCents + bankPointsCostCents;
      bankDay0ReserveCents = C_buyer - (bankDownPaymentCents + ccBankCents + bankPointsCostCents);
    }
  }

  // --- PATH A: BANK LOAN HELD TO TERM ---
  const rowsA = buildAmortSchedule(bankInitialLoanCents, bankEffectiveRate, state.bankTermMonths, {
    monthsToSimulate: 360,
    purchasePriceCents: P,
    pmiAnnualRatePct: state.bankLoanMode === "conventional" ? state.pmiAnnualRate : 0,
    fhaMipScheduleCents: fhaMipSchedule,
    lender: "bank_orig",
  });

  const pathAData = {
    id: "A",
    name: "Path A: Bank Hold",
    shortName: "Bank Hold",
    hasRefi: false,
    eligible: bankEligible,
    blockers: [...bankBlockers],
    warnings: [...bankWarnings],
    initialLoanCents: bankInitialLoanCents,
    initialLtvPct: P > 0 ? (bankInitialLoanCents / P) * 100 : 0,
    downPaymentCents: bankDownPaymentCents,
    pointsCostCents: bankPointsCostCents,
    effectiveInitialRate: bankEffectiveRate,
    day0SunkFeesCents: bankDay0SunkFeesCents,
    day0ReserveCents: bankDay0ReserveCents,
    escrowAssetCents: bankEscrowAssetCents,
    refiClosingCostsCents: 0,
    refiCashFromReserveCents: 0,
    refiExtraOopCents: 0,
    refiPayoffBeforeRefiCents: 0,
    refiNewLoanCents: 0,
    refiEffectiveRate: bankEffectiveRate,
    refiTermMonths: state.bankTermMonths,
    refiLtvPct: 0,
    parentPrincipalDeployedCents: 0,
    rows: rowsA,
  };

  // --- PATH B: BANK LOAN + REFI AT MONTH T ---
  const pathBBlockers = [...bankBlockers];
  const pathBWarnings = [...bankWarnings];
  let pathBEligible = bankEligible;

  if (state.refiRate >= bankEffectiveRate) {
    pathBWarnings.push(
      `Target refi rate (${state.refiRate.toFixed(3)}%) is not lower than your starting bank rate (${bankEffectiveRate.toFixed(3)}%).`
    );
  }

  const preRefiRowsB = rowsA.slice(0, T);
  const balanceAtT_B = preRefiRowsB.length > 0 ? preRefiRowsB[T - 1].endBalanceCents : 0;

  // Reserve available at end of Month T (compounds Day-0 reserve S_0 only for liquidity check)
  const reserveAvailableAtT_B =
    bankDay0ReserveCents > 0 ? Math.round(bankDay0ReserveCents * Math.pow(1 + i_b, T)) : 0;

  const useReservePaydownB = state.bankLoanMode === "fha_quote" && state.fhaAutoPaydown80;
  const max80Cents = Math.round(P * 0.8);

  let refiNewLoanB = 0;
  let refiCashFromReserveB = 0;
  let refiExtraOopB = 0;
  let refiPaydownB = 0;

  if (balanceAtT_B > 0) {
    if (state.rollRefiCosts) {
      const target = balanceAtT_B + refiClosingCostsCents;
      refiPaydownB = useReservePaydownB
        ? Math.min(reserveAvailableAtT_B, Math.max(0, target - max80Cents))
        : 0;
      refiNewLoanB = Math.max(0, target - refiPaydownB);
      refiCashFromReserveB = refiPaydownB;
      refiExtraOopB = 0;
    } else {
      const oopFromS = Math.min(reserveAvailableAtT_B, refiClosingCostsCents);
      refiExtraOopB = refiClosingCostsCents - oopFromS;
      const remS = reserveAvailableAtT_B - oopFromS;
      refiPaydownB = useReservePaydownB ? Math.min(remS, Math.max(0, balanceAtT_B - max80Cents)) : 0;
      refiNewLoanB = Math.max(0, balanceAtT_B - refiPaydownB);
      refiCashFromReserveB = oopFromS + refiPaydownB;
    }
  }

  const refiLtvB = P > 0 ? (refiNewLoanB / P) * 100 : 0;
  if (refiLtvB > 97.001) {
    pathBEligible = false;
    pathBBlockers.push(
      `Refinance loan LTV (${refiLtvB.toFixed(1)}%) exceeds the 97% conventional refinance limit.`
    );
  } else if (refiLtvB > 80.001) {
    pathBWarnings.push(
      `Refinanced LTV is ${refiLtvB.toFixed(1)}% (>80%), so conventional PMI applies until balance reaches 78% LTV.`
    );
  }

  const postRefiRowsB = buildAmortSchedule(refiNewLoanB, state.refiRate, refiTermMonths, {
    monthsToSimulate: Math.max(0, 360 - T),
    purchasePriceCents: P,
    pmiAnnualRatePct: state.pmiAnnualRate,
    lender: "bank_refi",
  }).map((r, idx) => ({ ...r, month: T + idx + 1 }));

  const pathBData = {
    id: "B",
    name: "Path B: Bank + Refi",
    shortName: "Bank + Refi",
    hasRefi: balanceAtT_B > 0,
    eligible: pathBEligible,
    blockers: pathBBlockers,
    warnings: pathBWarnings,
    initialLoanCents: bankInitialLoanCents,
    initialLtvPct: P > 0 ? (bankInitialLoanCents / P) * 100 : 0,
    downPaymentCents: bankDownPaymentCents,
    pointsCostCents: bankPointsCostCents,
    effectiveInitialRate: bankEffectiveRate,
    day0SunkFeesCents: bankDay0SunkFeesCents,
    day0ReserveCents: bankDay0ReserveCents,
    escrowAssetCents: bankEscrowAssetCents,
    refiClosingCostsCents: balanceAtT_B > 0 ? refiClosingCostsCents : 0,
    refiCashFromReserveCents: refiCashFromReserveB,
    refiExtraOopCents: refiExtraOopB,
    refiPaydownCents: refiPaydownB,
    refiPayoffBeforeRefiCents: balanceAtT_B,
    refiNewLoanCents: refiNewLoanB,
    refiEffectiveRate: state.refiRate,
    refiTermMonths,
    refiLtvPct: refiLtvB,
    parentPrincipalDeployedCents: 0,
    rows: [...preRefiRowsB, ...postRefiRowsB],
  };

  // --- PATH C: PARENTS BRIDGE + REFI AT MONTH T ---
  const pathCBlockers = [];
  const pathCWarnings = [];
  let pathCEligible = true;

  const cashFeesCents = toCents(state.cashClosingCosts) + (state.recordFamilyLien ? toCents(state.lienFee) : 0);
  const parentLoanCents = Math.max(0, P + cashFeesCents - C_buyer);
  const reserveDay0_C = Math.max(0, C_buyer - (P + cashFeesCents));
  const needsBridge = parentLoanCents > 0;

  let preRefiRowsC = [];
  let postRefiRowsC = [];
  let balanceAtT_C = 0;
  let refiNewLoanC = 0;
  let refiCashFromReserveC = 0;
  let refiExtraOopC = 0;
  let refiRateC = state.refiRate + (state.recordFamilyLien ? 0 : state.cashOutRefiSpread);
  let refiLtvC = 0;

  if (needsBridge) {
    preRefiRowsC = buildAmortSchedule(
      parentLoanCents,
      state.parentRate,
      state.parentAmortMonths,
      {
        monthsToSimulate: T,
        interestOnly: state.parentRepaymentMode === "interest_only",
        purchasePriceCents: P,
        pmiAnnualRatePct: 0,
        lender: "parents",
      }
    );
    balanceAtT_C = preRefiRowsC[T - 1].endBalanceCents;

    const reserveAvailableAtT_C =
      reserveDay0_C > 0 ? Math.round(reserveDay0_C * Math.pow(1 + i_b, T)) : 0;

    if (state.rollRefiCosts) {
      refiNewLoanC = balanceAtT_C + refiClosingCostsCents;
      refiCashFromReserveC = 0;
      refiExtraOopC = 0;
    } else {
      const oopFromS = Math.min(reserveAvailableAtT_C, refiClosingCostsCents);
      refiCashFromReserveC = oopFromS;
      refiExtraOopC = refiClosingCostsCents - oopFromS;
      refiNewLoanC = balanceAtT_C;
    }

    refiLtvC = P > 0 ? (refiNewLoanC / P) * 100 : 0;

    // Fannie Mae SEL-2023-01 / Freddie Mac Bulletin 2023-4 underwriting rules
    if (!state.recordFamilyLien) {
      if (T >= 7 && T <= 11) {
        pathCEligible = false;
        pathCBlockers.push(
          `Ineligible (Months 7–11 Seasoning Dead Zone): Unrecorded cash-out refinancing requires 12 months ownership seasoning, while Delayed Financing only applies within ≤ 6 months. Record a formal family lien to qualify for Rate-and-Term refinancing at Month ${T}.`
        );
      } else if (T === 6) {
        pathCWarnings.push(
          "Delayed Financing Exception (≤ 6 mo): Strict source-of-funds documentation and an 80% LTV cap apply without a recorded lien."
        );
      }
      if (refiLtvC > 80.001) {
        pathCEligible = false;
        pathCBlockers.push(
          `Ineligible (Cash-Out LTV Cap): Unrecorded cash-out refinance LTV is ${refiLtvC.toFixed(1)}%, exceeding the 80% agency cap.`
        );
      }
    } else {
      if (refiLtvC > 97.001) {
        pathCEligible = false;
        pathCBlockers.push(
          `Ineligible (LTV Cap): Rate-and-Term refinance LTV (${refiLtvC.toFixed(1)}%) exceeds the 97% conventional limit.`
        );
      } else if (refiLtvC > 80.001) {
        pathCWarnings.push(
          `Refinanced LTV is ${refiLtvC.toFixed(1)}% (>80%): Conventional PMI will apply until balance reaches 78% LTV.`
        );
      }
    }

    if (state.parentRate === 0 && parentLoanCents > 10000000) {
      pathCWarnings.push(
        "IRC § 7872 Notice: A 0% family loan over $100,000 triggers IRS imputed interest at the Applicable Federal Rate (AFR)."
      );
    }

    postRefiRowsC = buildAmortSchedule(refiNewLoanC, refiRateC, refiTermMonths, {
      monthsToSimulate: Math.max(0, 360 - T),
      purchasePriceCents: P,
      pmiAnnualRatePct: state.pmiAnnualRate, // PMI parity with Path B!
      lender: "bank_refi",
    }).map((r, idx) => ({ ...r, month: T + idx + 1 }));
  } else {
    // 100% cash purchase by Buyer
    preRefiRowsC = buildAmortSchedule(0, 0, 360, { monthsToSimulate: 360, lender: "cash" });
    pathCWarnings.push("Buyer's cash covers the full purchase and closing costs—no Parents' bridge loan is needed.");
  }

  const pathCData = {
    id: "C",
    name: "Path C: Parents Bridge + Refi",
    shortName: "Parents Bridge",
    hasRefi: needsBridge,
    eligible: pathCEligible,
    blockers: pathCBlockers,
    warnings: pathCWarnings,
    initialLoanCents: parentLoanCents,
    initialLtvPct: P > 0 ? (parentLoanCents / P) * 100 : 0,
    downPaymentCents: Math.min(P, C_buyer),
    pointsCostCents: 0,
    effectiveInitialRate: state.parentRate,
    day0SunkFeesCents: cashFeesCents,
    day0ReserveCents: reserveDay0_C,
    escrowAssetCents: 0,
    refiClosingCostsCents: needsBridge ? refiClosingCostsCents : 0,
    refiCashFromReserveCents: refiCashFromReserveC,
    refiExtraOopCents: refiExtraOopC,
    refiPayoffBeforeRefiCents: balanceAtT_C,
    refiNewLoanCents: refiNewLoanC,
    refiEffectiveRate: refiRateC,
    refiTermMonths,
    refiLtvPct: refiLtvC,
    parentPrincipalDeployedCents: parentLoanCents,
    rows: needsBridge ? [...preRefiRowsC, ...postRefiRowsC] : preRefiRowsC,
  };

  // Evaluate all 3 paths at selected Horizon H
  const evalA = evaluatePathAtHorizon(pathAData, state, H);
  const evalB = evaluatePathAtHorizon(pathBData, state, H);
  const evalC = evaluatePathAtHorizon(pathCData, state, H);

  // Also evaluate Parents specifically at Bridge Payoff Date (Month T) so Snapshot is always locked to Months 1..T!
  const evalCAtT = evaluatePathAtHorizon(pathCData, state, T);
  // Compare Parents' Bridge against a 4.0% HYSA benchmark specifically for instant visual context
  const hysa4State = { ...state, parentAltYield: 4.0 };
  const evalCAtTHysa4 = evaluatePathAtHorizon(pathCData, hysa4State, T);

  const decorate = (data, metrics) => {
    const preMonthlyPI = data.rows[0] ? fromCents(data.rows[0].paymentCents) : 0;
    const preMonthlyMI = data.rows[0] ? fromCents(data.rows[0].miCents) : 0;
    const preMonthlyTotal = data.rows[0] ? fromCents(data.rows[0].totalPaymentCents) : 0;
    const postRow = data.hasRefi && data.rows[T] ? data.rows[T] : data.rows[0];
    const postMonthlyPI = postRow ? fromCents(postRow.paymentCents) : 0;
    const postMonthlyMI = postRow ? fromCents(postRow.miCents) : 0;
    const postMonthlyTotal = postRow ? fromCents(postRow.totalPaymentCents) : 0;

    return {
      ...data,
      initialLoan: fromCents(data.initialLoanCents),
      downPayment: fromCents(data.downPaymentCents),
      pointsCost: fromCents(data.pointsCostCents),
      day0SunkFees: fromCents(data.day0SunkFeesCents),
      day0Reserve: fromCents(data.day0ReserveCents),
      refiClosingCosts: fromCents(data.refiClosingCostsCents),
      refiPayoffBeforeRefi: fromCents(data.refiPayoffBeforeRefiCents),
      refiNewLoan: fromCents(data.refiNewLoanCents),
      refiExtraOop: fromCents(data.refiExtraOopCents),
      preMonthlyPI,
      preMonthlyMI,
      preMonthlyTotal,
      postMonthlyPI,
      postMonthlyMI,
      postMonthlyTotal,
      metrics,
    };
  };

  const paths = {
    A: decorate(pathAData, evalA),
    B: decorate(pathBData, evalB),
    C: decorate(pathCData, evalC),
  };

  return {
    state,
    horizonMonths: H,
    refiTermMonths,
    afrInfo: getAfrTierInfo(state),
    paths,
    parentsBridgeSummary: {
      bridgeMonths: T,
      principalDeployed: fromCents(parentLoanCents),
      monthlyCheck: paths.C.preMonthlyTotal,
      firstMonthInterest: pathCData.rows[0] ? fromCents(pathCData.rows[0].interestCents) : 0,
      firstMonthPrincipal: pathCData.rows[0] ? fromCents(pathCData.rows[0].principalCents) : 0,
      payoffWireAtT: fromCents(balanceAtT_C),
      totalInterestEarned: evalCAtT.parents.interestEarned,
      interestAfterTax: evalCAtT.parents.interestAfterTax,
      benchmarkEarnedCurrent: evalCAtT.parents.benchmarkEarned,
      netGainVsCurrent: evalCAtT.parents.netGainNominal,
      netGainVsCurrentTvm: evalCAtT.parents.netGainAtTTvm,
      benchmarkEarnedHysa4: evalCAtTHysa4.parents.benchmarkEarned,
      netGainVsHysa4: evalCAtTHysa4.parents.netGainNominal,
      contractApyPct: evalCAtT.parents.contractApyPct,
      realizedMirrPct: evalCAtT.parents.realizedMirrPct,
    },
  };
}

/**
 * Binary search for Break-Even Refi Rate r* where Path C equals Path A (or Path B)
 * on Buyer Net Cost and Combined Family Net Cost.
 * Strictly guarded against H === T (zero slope) and out-of-bracket solutions.
 */
export function computeBreakEvenRefiRate(rawState, target = "buyer", compareTo = "A") {
  const state = sanitizeState(rawState);
  const H = resolveHorizonMonths(state);
  const T = state.refiMonth;

  if (H <= T) {
    return {
      status: "disabled_at_refi",
      ratePct: null,
      message: "Select a 5-, 10-, or 30-year horizon to calculate the break-even refinance rate.",
    };
  }

  const baseCheck = simulatePaths(state, H);
  if (!baseCheck.paths.C.eligible) {
    return {
      status: "ineligible",
      ratePct: null,
      message: "Path C is currently ineligible under these refi/lien settings.",
    };
  }

  const metricKey = target === "family" ? "familyNetCost" : "buyerNetCost";
  const evalDiff = (rate) => {
    const sim = simulatePaths({ ...state, refiRate: rate }, H);
    return sim.paths.C.metrics[metricKey] - sim.paths[compareTo].metrics[metricKey];
  };

  const lo = 0.0;
  const hi = 12.0;
  const fLo = evalDiff(lo);
  const fHi = evalDiff(hi);

  // Path C cost increases monotonically with refiRate (for compareTo === "A").
  // For compareTo === "B", both change with refiRate; check bracket signs safely.
  if (fLo <= 0 && fHi <= 0) {
    return {
      status: "always_better",
      ratePct: null,
      message: `Parents Bridge stays ahead even if refi rates reach ${hi.toFixed(1)}%.`,
    };
  }
  if (fLo >= 0 && fHi >= 0) {
    return {
      status: "never_better",
      ratePct: null,
      message: `Bank ${compareTo === "A" ? "Hold" : "+ Refi"} stays ahead even at 0% refi rate.`,
    };
  }

  let a = lo;
  let b = hi;
  let fa = fLo;
  for (let iter = 0; iter < 40; iter++) {
    const mid = (a + b) / 2;
    const fMid = evalDiff(mid);
    if (Math.abs(fMid) < 1 || b - a < 0.001) {
      return {
        status: "found",
        ratePct: Math.round(mid * 1000) / 1000,
        message: `Parents Bridge beats ${compareTo === "A" ? "Bank Hold" : "Bank + Refi"} whenever refi rates are below ${mid.toFixed(2)}%.`,
      };
    }
    if ((fa < 0 && fMid < 0) || (fa > 0 && fMid > 0)) {
      a = mid;
      fa = fMid;
    } else {
      b = mid;
    }
  }
  const mid = (a + b) / 2;
  return {
    status: "found",
    ratePct: Math.round(mid * 1000) / 1000,
    message: `Parents Bridge beats ${compareTo === "A" ? "Bank Hold" : "Bank + Refi"} below ${mid.toFixed(2)}%.`,
  };
}

/**
 * Sweep Refinance Month T = 6..36 at a FIXED horizon (H_sweep = max(H, 60))
 * so the timing curve is strictly apples-to-apples even when user selects H = "T".
 */
export function computeRefiTimingSweep(rawState) {
  const state = sanitizeState(rawState);
  const userH = resolveHorizonMonths(state);
  const fixedH = state.horizonMonths === "T" ? 60 : Math.max(userH, 60);
  const points = [];

  for (let t = 6; t <= 36; t++) {
    const sim = simulatePaths({ ...state, refiMonth: t }, fixedH);
    points.push({
      month: t,
      pathA_buyer: sim.paths.A.metrics.buyerNetCost,
      pathB_buyer: sim.paths.B.metrics.buyerNetCost,
      pathC_buyer: sim.paths.C.metrics.buyerNetCost,
      pathA_family: sim.paths.A.metrics.familyNetCost,
      pathB_family: sim.paths.B.metrics.familyNetCost,
      pathC_family: sim.paths.C.metrics.familyNetCost,
      pathC_eligible: sim.paths.C.eligible,
      pathB_eligible: sim.paths.B.eligible,
    });
  }

  return {
    fixedHorizonMonths: fixedH,
    pinnedFromRefiHorizon: state.horizonMonths === "T",
    points,
  };
}

/**
 * Cash Allocation Optimizer:
 * Compares deploying a marginal cash slice ΔC across:
 *   1. Bigger Down Payment (with full PMI cliff check)
 *   2. Discount Points (permanent rate buydown, capped/flagged at QM 3%)
 *   3. Hold Cash Reserve for Refi Closing Costs
 *   4. Shrink Parents' Bridge Loan (Path C)
 */
export function computeCashAllocationOptimizer(rawState) {
  const state = sanitizeState(rawState);
  const deltaC = state.optSlice;
  const H = resolveHorizonMonths(state);
  const T = state.refiMonth;
  const P = toCents(state.purchasePrice);
  const isFha = state.bankLoanMode === "fha_quote";
  const buyerTaxFactor = state.includeTaxes ? 1 - state.buyerMarginalTaxRate / 100 : 1;
  const i_b = state.accountingBasis === "tvm" ? (state.buyerCashYield / 1200) * buyerTaxFactor : 0;

  // Baseline conventional comparison loan
  const baseSim = simulatePaths(state, H);
  const baseLoan = baseSim.paths.A.initialLoan;
  const baseLoanCents = toCents(baseLoan);
  const isReallocate = state.optSource === "reallocate";

  // In Conventional mode, if "extra", Buyer has C_buyer + deltaC; if "reallocate", compare (C_buyer - deltaC) base vs deploying deltaC
  const effectiveBaseCash = isReallocate ? Math.max(0, state.buyerCashBudget - deltaC) : state.buyerCashBudget;
  const totalCashWithSlice = effectiveBaseCash + deltaC;

  // 1. Bigger Down Payment (Bank Hold & Bank+Refi evaluated at H)
  const dpState = { ...state, bankLoanMode: "conventional", buyerCashBudget: totalCashWithSlice, bankPoints: 0 };
  const dpSim = simulatePaths(dpState, H);

  // 2. Discount Points (Buyer uses effectiveBaseCash for DP+CC, spends deltaC on points -> exact points = deltaC / L_base)
  const noSliceSim = simulatePaths(
    { ...state, bankLoanMode: "conventional", buyerCashBudget: effectiveBaseCash, bankPoints: 0 },
    H
  );
  const ptsBaseLoan = Math.max(1, noSliceSim.paths.A.initialLoan);
  const rawPoints = (deltaC / ptsBaseLoan) * 100;
  const qmExceeded = rawPoints > 3.0;
  const cappedPoints = Math.min(rawPoints, 3.0);
  const effectivePtsSpend = (cappedPoints / 100) * ptsBaseLoan;
  const leftoverFromCap = Math.max(0, deltaC - effectivePtsSpend);
  const ptsRate = Math.max(1.0, state.bankRate - cappedPoints * state.pointsRateDropPerPoint);

  // Build exact 360-month schedules for DP vs Points on identical total Day-0 outlay to compute exact break-even month!
  const dpLoanCents = toCents(dpSim.paths.A.initialLoan);
  const ptsLoanCents = toCents(ptsBaseLoan) - toCents(leftoverFromCap); // any excess above 3% cap reduces principal
  const schedDp = buildAmortSchedule(dpLoanCents, state.bankRate, state.bankTermMonths, {
    monthsToSimulate: 360,
    purchasePriceCents: P,
    pmiAnnualRatePct: state.pmiAnnualRate,
  });
  const schedPts = buildAmortSchedule(ptsLoanCents, ptsRate, state.bankTermMonths, {
    monthsToSimulate: 360,
    purchasePriceCents: P,
    pmiAnnualRatePct: state.pmiAnnualRate,
  });

  // Exact Break-Even Month: where equity-adjusted wealth of Points overtakes Bigger Down Payment
  // Identity (nominal): (CumInt_dp + CumPMI_dp) - (CumInt_pts + CumPMI_pts) >= effectivePtsSpend
  // Identity (TVM): FV of monthly payment savings + ending equity difference >= 0
  let breakEvenNominalMo = null;
  let breakEvenTvmMo = null;
  let cumIntPmiDp = 0;
  let cumIntPmiPts = 0;
  let fvSavingsTvm = 0;
  const ptsSpendCents = toCents(effectivePtsSpend);
  const breakEvenCurve = [];

  for (let m = 1; m <= 360; m++) {
    const rDp = schedDp[m - 1];
    const rPts = schedPts[m - 1];
    cumIntPmiDp += rDp.interestCents + rDp.miCents;
    cumIntPmiPts += rPts.interestCents + rPts.miCents;
    const netAdvNominal = cumIntPmiDp - cumIntPmiPts - ptsSpendCents;

    const monthlyDiff = rDp.totalPaymentCents - rPts.totalPaymentCents;
    fvSavingsTvm = fvSavingsTvm * (1 + i_b) + monthlyDiff;
    const equityDiff = rDp.endBalanceCents - rPts.endBalanceCents; // negative since ptsLoan started larger
    const netAdvTvm = fvSavingsTvm + equityDiff;

    if (breakEvenNominalMo === null && netAdvNominal >= 0) breakEvenNominalMo = m;
    if (breakEvenTvmMo === null && netAdvTvm >= 0) breakEvenTvmMo = m;

    if (m <= 120 && (m % 6 === 0 || m === T || m === 1)) {
      breakEvenCurve.push({
        month: m,
        ptsAdvantageVsDp: fromCents(Math.round(state.accountingBasis === "tvm" ? netAdvTvm : netAdvNominal)),
      });
    }
  }

  const dpMonthly = schedDp[0] ? fromCents(schedDp[0].totalPaymentCents) : 0;
  const ptsMonthly = schedPts[0] ? fromCents(schedPts[0].totalPaymentCents) : 0;
  const monthlyCashFlowDelta = dpMonthly - ptsMonthly;
  const simpleCashFlowPaybackMo =
    monthlyCashFlowDelta > 0 ? Math.ceil(effectivePtsSpend / monthlyCashFlowDelta) : null;

  // Evaluate loss if refinancing at planned Month T!
  let ptsVsDpAtT = 0;
  {
    let cDp = 0;
    let cPts = 0;
    let fv = 0;
    for (let m = 1; m <= T; m++) {
      cDp += schedDp[m - 1].interestCents + schedDp[m - 1].miCents;
      cPts += schedPts[m - 1].interestCents + schedPts[m - 1].miCents;
      fv = fv * (1 + i_b) + (schedDp[m - 1].totalPaymentCents - schedPts[m - 1].totalPaymentCents);
    }
    const eqDiff = schedDp[T - 1].endBalanceCents - schedPts[T - 1].endBalanceCents;
    ptsVsDpAtT = fromCents(
      Math.round(state.accountingBasis === "tvm" ? fv + eqDiff : cDp - cPts - ptsSpendCents)
    );
  }

  // Evaluate Horizon-H advantage of each option vs no-slice baseline (Path B if refi planned, else Path A)
  const dpBenefitAtH = noSliceSim.paths.B.metrics.buyerNetCost - dpSim.paths.B.metrics.buyerNetCost;

  // 3. Hold Cash Reserve for Refi Closing Costs
  const reserveNeeded = state.refiClosingCosts;
  const reserveCoversRefi = deltaC >= reserveNeeded;
  const reserveLeftover = Math.max(0, deltaC - reserveNeeded);
  const reserveSim = simulatePaths(
    {
      ...state,
      bankLoanMode: "conventional",
      buyerCashBudget: effectiveBaseCash,
      rollRefiCosts: false,
    },
    H
  );
  // Compare paying refi OOP from reserve vs rolling into new loan
  const rolledSim = simulatePaths(
    {
      ...state,
      bankLoanMode: "conventional",
      buyerCashBudget: effectiveBaseCash,
      rollRefiCosts: true,
    },
    H
  );
  const reserveInterestEarnedBeforeT = fromCents(
    Math.round(toCents(deltaC) * (Math.pow(1 + i_b, T) - 1))
  );

  // 4. Shrink Parents' Bridge Loan (Path C)
  const parentBridgeBefore = simulatePaths(
    { ...state, buyerCashBudget: effectiveBaseCash },
    H
  ).paths.C;
  const parentBridgeAfter = simulatePaths(
    { ...state, buyerCashBudget: totalCashWithSlice },
    H
  ).paths.C;
  const shrinkBridgeMonthlyDrop = parentBridgeBefore.preMonthlyTotal - parentBridgeAfter.preMonthlyTotal;
  const shrinkBridgePostRefiDrop = parentBridgeBefore.postMonthlyTotal - parentBridgeAfter.postMonthlyTotal;
  const shrinkBridgeSavingsAtH =
    parentBridgeBefore.metrics.buyerNetCost - parentBridgeAfter.metrics.buyerNetCost;

  const pmiCliffTriggered =
    schedDp[0] && schedPts[0] && schedDp[0].miCents === 0 && schedPts[0].miCents > 0;

  const activeBreakEven = state.accountingBasis === "tvm" ? breakEvenTvmMo : breakEvenNominalMo;
  const pointsWarnBeforeRefi = activeBreakEven === null || T < activeBreakEven;

  return {
    deltaC,
    isFha,
    fhaReserveAlreadySufficient: isFha && baseSim.paths.A.day0Reserve >= state.refiClosingCosts,
    optSource: state.optSource,
    qmExceeded,
    rawPoints: Math.round(rawPoints * 100) / 100,
    cappedPoints: Math.round(cappedPoints * 100) / 100,
    effectivePtsSpend: Math.round(effectivePtsSpend),
    ptsRate: Math.round(ptsRate * 1000) / 1000,
    pmiCliffTriggered,
    downPayment: {
      loanAmount: fromCents(dpLoanCents),
      monthlyPayment: dpMonthly,
      initialMi: schedDp[0] ? fromCents(schedDp[0].miCents) : 0,
      netSavingsAtH: Math.round(dpBenefitAtH),
    },
    discountPoints: {
      loanAmount: fromCents(ptsLoanCents),
      monthlyPayment: ptsMonthly,
      monthlySavingsVsDp: Math.round(monthlyCashFlowDelta * 100) / 100,
      initialMi: schedPts[0] ? fromCents(schedPts[0].miCents) : 0,
      breakEvenNominalMo,
      breakEvenTvmMo,
      activeBreakEvenMo: activeBreakEven,
      simpleCashFlowPaybackMo,
      netVsDpAtRefiMonth: Math.round(ptsVsDpAtT),
      pointsWarnBeforeRefi,
    },
    cashReserve: {
      coversRefiFees: reserveCoversRefi,
      refiFeesTarget: reserveNeeded,
      leftoverAfterRefi: reserveLeftover,
      interestEarnedByT: reserveInterestEarnedBeforeT,
      oopVsRolledSavingsAtH: Math.round(
        rolledSim.paths.B.metrics.buyerNetCost - reserveSim.paths.B.metrics.buyerNetCost
      ),
    },
    shrinkBridge: {
      parentsPrincipalBefore: parentBridgeBefore.initialLoan,
      parentsPrincipalAfter: parentBridgeAfter.initialLoan,
      reductionAmount: Math.round(parentBridgeBefore.initialLoan - parentBridgeAfter.initialLoan),
      bridgeMonthlyDrop: Math.round(shrinkBridgeMonthlyDrop * 100) / 100,
      postRefiMonthlyDrop: Math.round(shrinkBridgePostRefiDrop * 100) / 100,
      netSavingsAtH: Math.round(shrinkBridgeSavingsAtH),
    },
    breakEvenCurve,
  };
}

/**
 * Build the 36-Month Payout Deliverable Table for the selected path (A, B, or C).
 * Groups clearly into Phase 1, an explicit Refinance & Payoff Milestone between Month T and T+1,
 * and Phase 2—with zero post-refi ambiguity and exact cent totals.
 */
export function build36MonthPayoutTable(simResult, pathId = null) {
  const id = pathId || simResult.state.selectedPath;
  const path = simResult.paths[id] || simResult.paths.C;
  const T = simResult.state.refiMonth;
  const hasRefi = path.hasRefi && T <= 36;

  const phase1Rows = [];
  const phase2Rows = [];
  let cumIntPhase1 = 0;
  let cumIntPhase2 = 0;
  let cumPrincipalTotal = 0;
  let cumMiTotal = 0;

  for (let m = 1; m <= 36; m++) {
    const r = path.rows[m - 1];
    if (!r) continue;
    const isPhase1 = !hasRefi || m <= T;
    if (isPhase1) {
      cumIntPhase1 += r.interestCents;
    } else {
      cumIntPhase2 += r.interestCents;
    }
    cumPrincipalTotal += r.principalCents;
    cumMiTotal += r.miCents;

    const formatted = {
      month: m,
      phase: isPhase1 ? 1 : 2,
      lender: r.lender,
      payment: fromCents(r.paymentCents),
      mi: fromCents(r.miCents),
      totalPayment: fromCents(r.totalPaymentCents),
      interest: fromCents(r.interestCents),
      principal: fromCents(r.principalCents),
      endBalance: fromCents(r.endBalanceCents),
      phaseCumInterest: fromCents(isPhase1 ? cumIntPhase1 : cumIntPhase2),
      totalCumInterest: fromCents(cumIntPhase1 + cumIntPhase2),
      // Only defined before refi: end-of-month principal balance if refinanced at end of Month m
      earlyPayoffQuote: isPhase1 && hasRefi ? fromCents(r.endBalanceCents) : null,
      isRefiMonth: hasRefi && m === T,
    };

    if (isPhase1) {
      phase1Rows.push(formatted);
    } else {
      phase2Rows.push(formatted);
    }
  }

  const milestone = hasRefi
    ? {
        atMonth: T,
        payoffRecipient: id === "C" ? "Parents" : "Original Bank",
        payoffWireAmount: path.refiPayoffBeforeRefi,
        refiClosingCosts: path.refiClosingCosts,
        rolledIn: simResult.state.rollRefiCosts,
        cashPaydownFromReserve: fromCents(path.refiPaydownCents || 0),
        extraOutOfPocket: path.refiExtraOop,
        newBankLoanAmount: path.refiNewLoan,
        newRatePct: path.refiEffectiveRate,
        newMonthlyPayment: path.postMonthlyTotal,
        phase1InterestTotal: fromCents(cumIntPhase1),
      }
    : null;

  return {
    pathId: id,
    pathName: path.name,
    hasRefi,
    refiMonth: T,
    eligible: path.eligible,
    blockers: path.blockers,
    phase1Label:
      id === "C"
        ? `Phase 1 — Temporary Family Bridge Loan (Months 1–${Math.min(T, 36)})`
        : id === "B"
        ? `Phase 1 — Initial Bank Mortgage (Months 1–${Math.min(T, 36)})`
        : "Months 1–36 — Original Bank Mortgage (Held to Term)",
    phase2Label: hasRefi
      ? `Phase 2 — Refinanced Bank Mortgage at ${path.refiEffectiveRate.toFixed(3)}% (Months ${T + 1}–36)`
      : null,
    summaryStrip:
      id === "C"
        ? [
            { label: "Bridge Monthly Payment", value: path.preMonthlyTotal, format: "currency" },
            { label: `Payoff Wire to Parents (Mo ${T})`, value: path.refiPayoffBeforeRefi, format: "currency" },
            { label: `New Bank Payment (Mo ${T + 1}+)`, value: path.postMonthlyTotal, format: "currency" },
            { label: "Total Interest Paid to Parents", value: fromCents(cumIntPhase1), format: "currency" },
          ]
        : id === "B"
        ? [
            { label: "Initial Monthly Payment", value: path.preMonthlyTotal, format: "currency" },
            { label: `Old Bank Payoff (Mo ${T})`, value: path.refiPayoffBeforeRefi, format: "currency" },
            { label: `Refinanced Payment (Mo ${T + 1}+)`, value: path.postMonthlyTotal, format: "currency" },
            { label: `New Refi Loan Balance`, value: path.refiNewLoan, format: "currency" },
          ]
        : [
            { label: "Monthly Payment (P&I + MI)", value: path.preMonthlyTotal, format: "currency" },
            { label: "36-Mo Cumulative Interest", value: fromCents(cumIntPhase1), format: "currency" },
            { label: "36-Mo Principal Paid Down", value: fromCents(cumPrincipalTotal), format: "currency" },
            { label: "Balance After Month 36", value: phase1Rows[phase1Rows.length - 1]?.endBalance ?? 0, format: "currency" },
          ],
    phase1Rows,
    milestone,
    phase2Rows,
    totals36: {
      interestPhase1: fromCents(cumIntPhase1),
      interestPhase2: fromCents(cumIntPhase2),
      totalInterest: fromCents(cumIntPhase1 + cumIntPhase2),
      totalPrincipal: fromCents(cumPrincipalTotal),
      totalMi: fromCents(cumMiTotal),
    },
  };
}

/**
 * Generate consultative, neutral Trade-Off Summary (disqualifies ineligible paths).
 */
export function buildTradeOffSummary(simResult, breakEvenBuyer, breakEvenFamily) {
  const { state, paths, parentsBridgeSummary, horizonMonths } = simResult;
  const eligiblePaths = [paths.A, paths.B, paths.C].filter((p) => p.eligible);
  const horizonLabel =
    state.horizonMonths === "T" ? `Refi Date (Month ${state.refiMonth})` : `${horizonMonths / 12}-Year Horizon`;

  if (eligiblePaths.length === 0) {
    return {
      status: "blocked",
      headline: "Adjust Inputs — No Financing Path Meets Underwriting Requirements",
      summary:
        "All three paths currently have an eligibility blocker (such as cash-to-close shortfall or cash-out seasoning rules). Review the alerts on each path card below.",
      bestBuyerId: null,
      bestFamilyId: null,
      flipCondition: null,
      bullets: [],
    };
  }

  const bestBuyer = [...eligiblePaths].sort(
    (x, y) => x.metrics.buyerNetCost - y.metrics.buyerNetCost
  )[0];
  const bestFamily = [...eligiblePaths].sort(
    (x, y) => x.metrics.familyNetCost - y.metrics.familyNetCost
  )[0];

  const buyerSavingsCvsA = paths.A.metrics.buyerNetCost - paths.C.metrics.buyerNetCost;
  const familySavingsCvsA = paths.A.metrics.familyNetCost - paths.C.metrics.familyNetCost;
  const familySavingsCvsB = paths.B.metrics.familyNetCost - paths.C.metrics.familyNetCost;

  let headline = "";
  let summary = "";

  if (!paths.C.eligible) {
    headline = `Parents Bridge Currently Ineligible — ${bestBuyer.shortName} Is Best Available Fit`;
    summary = `Under current settings, Path C is blocked (${paths.C.blockers[0]}). Among eligible options over the ${horizonLabel}, ${bestBuyer.shortName} delivers the lowest net financing cost.`;
  } else if (bestFamily.id === "C" && familySavingsCvsA > 0) {
    headline = `Parents Bridge Keeps the Most Wealth Inside the Family (${horizonLabel})`;
    summary = `Over the ${horizonLabel}, Path C saves the combined family $${Math.round(
      familySavingsCvsA
    ).toLocaleString()} vs. Bank Hold (and $${Math.round(
      Math.max(0, familySavingsCvsB)
    ).toLocaleString()} vs. Bank + Refi), provided Parents are comfortable tying up $${Math.round(
      parentsBridgeSummary.principalDeployed
    ).toLocaleString()} for ${state.refiMonth}+ months under a recorded lien. Paths A/B preserve 100% liquidity for Parents with zero family overlap.`;
  } else {
    headline = `${bestFamily.shortName} Offers the Lowest Combined Family Cost (${horizonLabel})`;
    summary = `At a ${state.refiRate.toFixed(2)}% target refi rate and ${state.parentAltYield.toFixed(
      2
    )}% Parents' alternative yield, ${bestFamily.shortName} edges ahead over the ${horizonLabel} while keeping Parents' capital completely liquid.`;
  }

  const bullets = [];
  if (paths.C.eligible && parentsBridgeSummary.principalDeployed > 0) {
    const pGain = parentsBridgeSummary.netGainVsCurrent;
    const hysaDelta = parentsBridgeSummary.netGainVsHysa4;
    bullets.push(
      `For Parents (${state.refiMonth}-mo bridge): Earns $${Math.round(
        parentsBridgeSummary.totalInterestEarned
      ).toLocaleString()} in interest (${parentsBridgeSummary.contractApyPct.toFixed(
        2
      )}% APY / ${parentsBridgeSummary.realizedMirrPct.toFixed(2)}% realized MIRR) — ${
        pGain >= 0
          ? `$${Math.round(pGain).toLocaleString()} more`
          : `$${Math.round(Math.abs(pGain)).toLocaleString()} less`
      } than their ${state.parentAltYield.toFixed(2)}% account, and ${
        hysaDelta >= 0
          ? `$${Math.round(hysaDelta).toLocaleString()} ahead of`
          : `$${Math.round(Math.abs(hysaDelta)).toLocaleString()} behind`
      } a 4.0% HYSA/Treasury.`
    );
  }
  bullets.push(
    `For Buyer (${horizonLabel}): ${bestBuyer.shortName} has the lowest individual net cost${
      paths.C.eligible && buyerSavingsCvsA > 0
        ? ` (Path C saves $${Math.round(buyerSavingsCvsA).toLocaleString()} vs. Bank Hold)`
        : ""
    }.`
  );
  if (breakEvenFamily && breakEvenFamily.message) {
    bullets.push(`Decision Threshold (Combined Family): ${breakEvenFamily.message}`);
  }
  if (breakEvenBuyer && breakEvenBuyer.status === "found") {
    bullets.push(`Decision Threshold (Buyer Only): ${breakEvenBuyer.message}`);
  }

  return {
    status: paths.C.eligible ? "ready" : "caution",
    headline,
    summary,
    bestBuyerId: bestBuyer.id,
    bestFamilyId: bestFamily.id,
    flipCondition: breakEvenFamily?.message || null,
    bullets,
  };
}
