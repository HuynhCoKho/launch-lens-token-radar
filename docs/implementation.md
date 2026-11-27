# Launch Lens implementation

Goal: turn the competition's sealed DefiLlama snapshot into an auditable offline research board, then submit the verified public commit with its real build transcripts.

The dataset is dated 2026-11-14 and must never be presented as current market data. No transaction, wallet connection or external API is part of the dashboard.

## Architecture and decisions

- `lib/model.ts` validates input, separates recorded-token protocols and excluded products, calibrates category peers and builds deterministic ranked research rows.
- `main.ts` is the Node 22 entry point. It writes `board.json` and `data.js`, copies the static dashboard and actual screenshots, and builds the canonical dossier with the unchanged official library.
- `dashboard/` presents the board, filters, detail inspector, scenario range, category plans and methodology without a framework or network.
- `tests/` covers model boundaries, full watchlist coverage, deterministic CLI output and error handling. `scripts/verify.mjs` independently verifies output contract and image/dossier limits.
- The official kit's `input/snapshot.json` stays separate from the entry source. Local integration tests accept its path via `LAUNCH_LENS_SNAPSHOT`; the grader's mounted input is authoritative.

Use observed token market-cap/TVL ratios as imperfect comparables, never as FDV. Shrink category medians toward the global median, damp extreme seven-day changes and use tracking age as a bounded maturity factor. Label low/base/high values as scenarios. No protocol names influence this formula. Farm plans are conditional research checklists with illustrative capital, fee and time budgets; the snapshot does not prove assets, products, rewards or airdrop eligibility.

## Verification sequence

1. Test the model on synthetic edge cases and the real snapshot; verify ranks and complete watchlist coverage.
2. Run CLI preview twice into separate directories and compare file hashes.
3. Open the generated dashboard in a browser with networking blocked; exercise filtering, sorting, details, CSV export, keyboard and mobile layout.
4. Capture the board, detail and filtered state at 1440 by 900 pixels. Build strict output and independently check all seven artifact gates.
5. Scan the exact source tree/history for secrets, commit and publish a new public GitHub repository with MIT license and the required branding.
6. Use the official kit CLI to bundle this main session and every subagent. Verify archive hashes, provenance, redactions and the official local check at the submitted commit.
7. Submit once the mandatory checks pass; retain and inspect the official receipt and entry status.

Recovery: the kit and evidence stay outside the public repository. No existing product or Git history is overwritten.
