# Home Financing & Family Bridge Loan Simulator

An interactive, zero-dependency financial planning simulator comparing three home-financing strategies side by side:

1. **Path A — Bank Hold:** Standard bank mortgage held to term.
2. **Path B — Bank + Refi:** Bank mortgage today, refinanced at Month `T`.
3. **Path C — Family Bridge + Refi:** Cash purchase funded by Buyer + Parents' temporary bridge loan (toggle between Fixed Monthly Amortized and Interest-Only), refinanced into a bank mortgage at Month `T`.

## Key Features
- **Kitchen-Table Default View:** Persistent two-sided Buyer & Parents alignment snapshot, neutral trade-off summary, 3 primary levers, 1-click downside stress test, and an expandable full assumptions workbench.
- **Two 1-Click Baselines:** Normalized Conventional (`$100k` cash budget) and FHA Loan Estimate preset (including statutory HUD ML 2023-05 `0.55%` life-of-loan MIP vs. LE-printed comparison).
- **Mathematically Verified Engine (`src/finance-engine.js`):** Integer-cent scheduled amortization, symmetric TVM-adjusted wealth & nominal cash-outlay modes, Fannie/Freddie cash-out seasoning guardrails (Months 7–11 dead zone), post-refi PMI parity, and a Cash Allocation Optimizer (Down Payment vs. Discount Points vs. Refi Reserve vs. Shrinking Bridge).
- **36-Month Payout Deliverable:** Phase-grouped schedule with an explicit Refinance & Payoff Milestone row, CSV export, lossless shareable URL state (`?v=1&...`), and Portrait US Letter Print/PDF formatting.

## Local Development & Tests
```bash
npm test
python3 -m http.server 8000
```

*Disclaimer: Educational modeling tool only — not financial, mortgage underwriting, tax, or legal advice.*
