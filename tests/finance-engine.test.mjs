import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_STATE,
  FHA_QUOTE_CONSTANTS,
  PRESET_FHA_QUOTE,
  buildAmortSchedule,
  build36MonthPayoutTable,
  buildTradeOffSummary,
  calcMonthlyPaymentCents,
  computeBreakEvenRefiRate,
  computeCashAllocationOptimizer,
  computeRefiTimingSweep,
  fromCents,
  simulatePaths,
  toCents,
} from "../src/finance-engine.js";
import { parseStateFromQuery, serializeStateToQuery } from "../src/url-state.js";

test("1. Exact Loan Estimate reproduction ($309,686 @ 6.99% / 30yr === $2,058.27 & 5-yr principal === $18,205)", () => {
  const pmtCents = calcMonthlyPaymentCents(toCents(309686), 6.99, 360);
  assert.equal(fromCents(pmtCents), 2058.27);

  const simStat = simulatePaths({ ...DEFAULT_STATE, ...PRESET_FHA_QUOTE, horizonMonths: "60", fhaMipMode: "statutory_hud" });
  const simLe = simulatePaths({ ...DEFAULT_STATE, ...PRESET_FHA_QUOTE, horizonMonths: "60", fhaMipMode: "le_printed" });

  assert.equal(simStat.paths.A.preMonthlyPI, 2058.27);
  // 5-year principal paid off matches LE's $18,205 within $1
  assert.ok(Math.abs(simStat.paths.A.metrics.cumPrincipal - 18205) < 1.0, `got ${simStat.paths.A.metrics.cumPrincipal}`);

  // Statutory HUD ML 2023-05 (0.55% / 30yr) vs LE-printed (0.50% / 11yr) 30-year MIP delta
  const sim30Stat = simulatePaths({ ...DEFAULT_STATE, ...PRESET_FHA_QUOTE, horizonMonths: "360", fhaMipMode: "statutory_hud" });
  const sim30Le = simulatePaths({ ...DEFAULT_STATE, ...PRESET_FHA_QUOTE, horizonMonths: "360", fhaMipMode: "le_printed" });
  const mipDelta = sim30Stat.paths.A.metrics.cumMi - sim30Le.paths.A.metrics.cumMi;
  assert.ok(mipDelta > 16000 && mipDelta < 18500, `Expected ~$16.7k-$17.8k 30-yr MIP discrepancy, got $${mipDelta.toFixed(2)}`);

  // Verify LE Year-1 monthly MIP is ~$126/mo while statutory is ~$139/mo
  assert.ok(Math.abs(simLe.paths.A.preMonthlyMI - 126) <= 1.5, `LE Yr1 MIP: ${simLe.paths.A.preMonthlyMI}`);
  assert.ok(Math.abs(simStat.paths.A.preMonthlyMI - 139) <= 1.5, `Statutory Yr1 MIP: ${simStat.paths.A.preMonthlyMI}`);
});

test("2. Day-0 cash conservation identity across Conventional, Points, and FHA modes", () => {
  for (const pts of [0, 0.5, 1.0, 2.0, 3.0]) {
    const sim = simulatePaths({ ...DEFAULT_STATE, bankPoints: pts, buyerCashBudget: 100000 });
    const a = sim.paths.A;
    const totalUsed = a.downPayment + sim.state.bankClosingCosts + a.pointsCost + a.day0Reserve;
    assert.ok(Math.abs(totalUsed - 100000) <= 0.02, `pts=${pts}: totalUsed=${totalUsed}`);
  }

  // FHA Day-0 nominal net cost at H=0 must equal EXACTLY $18,028 ($16,723 Loan Costs + $1,305 Gov Fees) with zero UFMIP double count
  const fhaH0 = simulatePaths({ ...DEFAULT_STATE, ...PRESET_FHA_QUOTE, accountingBasis: "nominal" }, 0);
  assert.equal(fhaH0.paths.A.metrics.buyerNetCostNominal, 18028);

  // FHA cash shortfall below $29,072 must NOT invent phantom cash and must mark ineligible
  const fhaShort = simulatePaths({ ...DEFAULT_STATE, ...PRESET_FHA_QUOTE, buyerCashBudget: 20000 });
  assert.equal(fhaShort.paths.A.eligible, false);
  assert.ok(fhaShort.paths.A.day0Reserve < 0);
});

test("3. Nominal zero-sum family invariance: r_p cancels to exact $0.00 across 0%..7% at H=T", () => {
  const results = [];
  for (const r_p of [0, 2.5, 4.5, 7.0]) {
    for (const mode of ["amortized", "interest_only"]) {
      const sim = simulatePaths(
        {
          ...DEFAULT_STATE,
          accountingBasis: "nominal",
          parentRate: r_p,
          parentRepaymentMode: mode,
          parentAltYield: 4.0,
          horizonMonths: "T",
          refiMonth: 12,
        },
        12
      );
      results.push({ r_p, mode, famCost: sim.paths.C.metrics.familyNetCostNominal });
    }
  }
  const base = results[0].famCost;
  for (const r of results) {
    assert.ok(
      Math.abs(r.famCost - base) <= 0.05,
      `Nominal FamilyNetCost drifted for r_p=${r.r_p}, mode=${r.mode}: got ${r.famCost} vs ${base}`
    );
  }
});

test("4. Symmetric TVM family invariance: when i_b === i_p, r_p & amort/IO cancel to exact $0.00 at H=T", () => {
  const results = [];
  for (const r_p of [0, 3.0, 4.5, 6.5]) {
    for (const mode of ["amortized", "interest_only"]) {
      const sim = simulatePaths(
        {
          ...DEFAULT_STATE,
          accountingBasis: "tvm",
          buyerCashYield: 4.0,
          parentAltYield: 4.0,
          parentRate: r_p,
          parentRepaymentMode: mode,
          horizonMonths: "T",
          refiMonth: 12,
        },
        12
      );
      results.push({ r_p, mode, famCost: sim.paths.C.metrics.familyNetCostTvm });
    }
  }
  const base = results[0].famCost;
  for (const r of results) {
    assert.ok(
      Math.abs(r.famCost - base) <= 0.5,
      `TVM FamilyNetCost drifted when i_b===i_p for r_p=${r.r_p}, mode=${r.mode}: got ${r.famCost} vs ${base}`
    );
  }
});

test("5. Fannie/Freddie Months 7-11 seasoning dead zone & 80% cash-out LTV cap", () => {
  for (let t = 7; t <= 11; t++) {
    const sim = simulatePaths({ ...DEFAULT_STATE, recordFamilyLien: false, refiMonth: t });
    assert.equal(sim.paths.C.eligible, false, `Month ${t} unrecorded MUST be ineligible`);
    const summary = buildTradeOffSummary(sim, null, null);
    assert.notEqual(summary.bestFamilyId, "C", `Ineligible Path C must never win Trade-Off Summary`);
  }

  // Month 6 unrecorded = DFE allowed with warning
  const sim6 = simulatePaths({ ...DEFAULT_STATE, recordFamilyLien: false, refiMonth: 6 });
  assert.equal(sim6.paths.C.eligible, true);
  assert.ok(sim6.paths.C.warnings.some((w) => w.includes("Delayed Financing")));

  // Month 12 unrecorded = eligible if LTV <= 80%, ineligible if LTV > 80%
  const sim12Ok = simulatePaths({ ...DEFAULT_STATE, recordFamilyLien: false, refiMonth: 12, buyerCashBudget: 100000 });
  assert.equal(sim12Ok.paths.C.eligible, true);
  const sim12Over80 = simulatePaths({ ...DEFAULT_STATE, recordFamilyLien: false, refiMonth: 12, buyerCashBudget: 40000 });
  assert.equal(sim12Over80.paths.C.eligible, false);
});

test("6. Path B roll-in paydown eliminates phantom PMI ($0 post-refi PMI) & Path C has PMI parity >80% LTV", () => {
  // FHA default preset at T=12 with rollRefiCosts=true and fhaAutoPaydown80=true
  const simFha = simulatePaths({
    ...DEFAULT_STATE,
    ...PRESET_FHA_QUOTE,
    refiMonth: 12,
    rollRefiCosts: true,
    fhaAutoPaydown80: true,
    buyerCashBudget: 100000,
  });
  assert.ok(simFha.paths.B.refiLtvPct <= 80.001, `Path B refi LTV should be <=80%, got ${simFha.paths.B.refiLtvPct}`);
  assert.equal(simFha.paths.B.postMonthlyMI, 0, "Path B must have ZERO phantom PMI after auto-paydown");

  // Path C Rate-and-Term refi with low buyer cash -> LTV > 80% MUST trigger PMI parity
  const simCWithPmi = simulatePaths({
    ...DEFAULT_STATE,
    recordFamilyLien: true,
    buyerCashBudget: 45000,
    refiMonth: 12,
    pmiAnnualRate: 0.55,
  });
  assert.equal(simCWithPmi.paths.C.eligible, true);
  assert.ok(simCWithPmi.paths.C.refiLtvPct > 80.0);
  assert.ok(simCWithPmi.paths.C.postMonthlyMI > 0, "Path C >80% LTV must charge PMI parity");
});

test("7. Integer-cent amortization exactness (endingBalance === 0, zero -0.00, 0% rate, full-cash buyer)", () => {
  for (const rate of [0, 4.5, 6.99]) {
    const sched = buildAmortSchedule(toCents(218899), rate, 360, { monthsToSimulate: 360 });
    assert.equal(sched.length, 360);
    for (const row of sched) {
      assert.equal(row.interestCents + row.principalCents, row.paymentCents);
      assert.equal(row.beginBalanceCents - row.principalCents, row.endBalanceCents);
    }
    assert.equal(sched[359].endBalanceCents, 0);
  }

  // Full-cash buyer (L_{p,0} === 0)
  const fullCash = simulatePaths({ ...DEFAULT_STATE, buyerCashBudget: 350000 });
  assert.equal(fullCash.paths.C.initialLoan, 0);
  assert.equal(fullCash.paths.C.hasRefi, false);
});

test("8. Break-even refi rate & timing sweep guards when Horizon === Refi Date (H === T)", () => {
  const beAtT = computeBreakEvenRefiRate({ ...DEFAULT_STATE, horizonMonths: "T", refiMonth: 12 });
  assert.equal(beAtT.status, "disabled_at_refi");

  const beAt60 = computeBreakEvenRefiRate({ ...DEFAULT_STATE, horizonMonths: "60", refiMonth: 12 }, "buyer", "A");
  assert.equal(beAt60.status, "found");
  assert.ok(beAt60.ratePct > 6.5 && beAt60.ratePct < 9.5, `Expected realistic break-even rate, got ${beAt60.ratePct}`);

  const sweep = computeRefiTimingSweep({ ...DEFAULT_STATE, horizonMonths: "T" });
  assert.equal(sweep.fixedHorizonMonths, 60);
  assert.equal(sweep.pinnedFromRefiHorizon, true);
  assert.equal(sweep.points.length, 31); // Months 6..36
});

test("9. Cash Allocation Optimizer detects points-before-refi warning, QM 3% cap, and PMI cliff", () => {
  const opt = computeCashAllocationOptimizer({ ...DEFAULT_STATE, optSlice: 10000, refiMonth: 12 });
  assert.equal(opt.qmExceeded, true);
  assert.equal(opt.cappedPoints, 3.0);
  assert.equal(opt.discountPoints.pointsWarnBeforeRefi, true);
  assert.ok(opt.discountPoints.netVsDpAtRefiMonth < 0, "Buying points before 12-mo refi must lose vs down payment");
  assert.ok(opt.shrinkBridge.reductionAmount === 10000);

  // PMI cliff check: base loan = $256,899 (81.45% LTV, PMI ON); +$10k DP = $246,899 (78.28% LTV, PMI OFF)
  const optPmi = computeCashAllocationOptimizer({
    ...DEFAULT_STATE,
    buyerCashBudget: 65000,
    bankClosingCosts: 6500,
    optSlice: 10000,
    optSource: "extra",
  });
  assert.equal(optPmi.pmiCliffTriggered, true);
});

test("10. 36-Month Payout Table splits phases cleanly with exact milestone row & zero post-refi payoff clutter", () => {
  const sim = simulatePaths({ ...DEFAULT_STATE, refiMonth: 12, selectedPath: "C" });
  const tbl = build36MonthPayoutTable(sim, "C");
  assert.equal(tbl.phase1Rows.length, 12);
  assert.equal(tbl.phase2Rows.length, 24);
  assert.equal(tbl.milestone.atMonth, 12);
  assert.equal(tbl.milestone.payoffWireAmount, sim.paths.C.refiPayoffBeforeRefi);
  assert.equal(tbl.phase2Rows[0].earlyPayoffQuote, null);
  assert.equal(tbl.phase1Rows[11].isRefiMonth, true);
});

test("11. Lossless URL state serialization & tampering clamping across ALL 34 mutable fields", () => {
  const custom = {
    ...DEFAULT_STATE,
    bankLoanMode: "conventional",
    purchasePrice: 345000,
    buyerCashBudget: 115000,
    bankRate: 6.75,
    bankTermMonths: 240,
    bankClosingCosts: 7200,
    bankPoints: 1.25,
    pointsRateDropPerPoint: 0.2,
    pmiAnnualRate: 0.65,
    refiMonth: 18,
    refiRate: 5.25,
    refiTermMode: "match_remaining",
    refiClosingCosts: 5200,
    rollRefiCosts: false,
    parentRepaymentMode: "interest_only",
    parentAmortMonths: 240,
    parentRate: 4.25,
    parentAltYield: 4.0,
    cashClosingCosts: 3100,
    recordFamilyLien: false,
    lienFee: 2000,
    cashOutRefiSpread: 0.5,
    accountingBasis: "nominal",
    buyerCashYield: 3.5,
    includeTaxes: true,
    parentMarginalTaxRate: 28,
    buyerMarginalTaxRate: 24,
    buyerItemizes: true,
    horizonMonths: "120",
    selectedPath: "B",
    optSlice: 8000,
    optSource: "reallocate",
  };

  const qs = serializeStateToQuery(custom);
  assert.ok(qs.startsWith("?v=1&"));
  const { state: parsed, isShared } = parseStateFromQuery(qs);
  assert.equal(isShared, true);
  assert.deepEqual(parsed, custom);

  // Tampered URL bounds clamping
  const tampered = parseStateFromQuery("?v=1&t=999&bp=99&rr=-5&m=evil&p=NaN");
  assert.equal(tampered.state.refiMonth, 36);
  assert.equal(tampered.state.bankPoints, 4.0);
  assert.equal(tampered.state.refiRate, 2.0);
  assert.equal(tampered.state.bankLoanMode, "conventional");
});
