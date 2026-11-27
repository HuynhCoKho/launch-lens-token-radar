# Launch Lens

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Live rank](https://make.fun/badge/token-radar-01/HuynhCoKho/launch-lens-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard)
[![Reward](https://make.fun/badge/token-radar-01/HuynhCoKho/launch-lens-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

An offline research radar for protocols that **record no token in a sealed snapshot**. It turns the competition's 758 DefiLlama records into 194 ranked research candidates, including all 40 official watchlist protocols and 154 outside that list. Another 416 protocols with a recorded token are shown separately; 148 products are screened out. These counts refer to the official kit's snapshot dated **November 14, 2026**, not the current market.

Built for [Build the best token launch radar](https://make.fun/bounty/token-radar-01) on make.fun. The dashboard connects to no wallet, places no trade, calls no API and requires no API key.

![Launch Lens board](screenshots/1-board.png)

## Run it

Requires **Node.js 22.18 or newer** and a browser. No packages to install.

```sh
curl -L -o token-radar-01-kit.tar.gz https://make.fun/c/token-radar-01/kit
tar -xzf token-radar-01-kit.tar.gz
node main.ts --input token-radar-01-kit/input/snapshot.json --output out
```

Open `out/dashboard/index.html` directly in your browser. The generated page reads the sibling `out/data.js`, so keep the output directory together. It works from `file://` without a server or internet connection.

The grader runs `node main.ts` with `/input/snapshot.json` and `/output`. You can also set `MAKEFUN_OUTPUT_DIR` instead of `--output`.

```sh
node --test tests/*.test.ts tests/*.test.mjs
node scripts/verify.mjs out token-radar-01-kit/input/snapshot.json
```

The kit's input is deliberately separate from this entry's source; the downloaded kit and archives are ignored by Git. With the kit unpacked as above, all integration tests run. If the input is elsewhere, set `LAUNCH_LENS_SNAPSHOT` to its absolute path before testing (PowerShell: `$env:LAUNCH_LENS_SNAPSHOT = 'C:\\path\\to\\snapshot.json'`). Without an input, two sealed-data integration tests are explicitly skipped while the synthetic unit tests still run.

During development, `node main.ts --input token-radar-01-kit/input/snapshot.json --output out --preview` writes the board and page before screenshots exist. A preview is **not** a submission artifact: the strict build requires 3–4 real screenshots and writes the canonical dossier.

## Use the radar

- Search protocol names, filter category and chain, switch between the full radar, official watchlist, extended research set and recorded-token comparables.
- Sort the table and open any protocol's inspector to see the source facts, peer multiple, bounded growth and tracking-age adjustments, low/base/high scenarios, data gaps and plan.
- Read the methodology before interpreting a model value. Export the visible rows as CSV for a research journal.
- Farm plans distinguish illustrative risk capital from transaction fees, state time budgets and give explicit stop conditions. They do not assert that a product, asset, incentive campaign or airdrop is available now.

## What a value means

**Facts:** the snapshot's TVL, seven-day TVL change, recorded token indicators, tracking-start date, category and chains. Use the unchanged `input/snapshot.json` from the official kit. Its SHA-256 is `42a71213519479f3a180cc5010cbbf6bd18a2447fa0ad29e4c5122b6c9184393`.

**Analysis:** eligible protocols with a positive recorded market cap supply market-cap/TVL ratios, clipped to 0.02–5.00×. Their global median is about **0.2343×** in this snapshot. Each category median is blended with the global median using weight `n / (n + 5)` to reduce small-sample influence. Categories without peers use the global median.

**Scenarios:** the base hypothetical market-cap proxy is:

```text
TVL × blended peer MCap/TVL
    × (1 + 0.35 × clamp(seven-day change %, -60, 120) / 100)
    × (0.65 + 0.35 × min(tracking age in days, 730) / 730)
```

Missing growth uses 0%; missing age uses 365 days, both explicitly flagged. Low and high cases are fixed **0.55×** and **1.65×** the base, rounded to whole USD. They are sensitivity cases, not statistical confidence intervals. The method uses no protocol-specific price targets, issuance dates, allocation assumptions or token supply.

**Research plan:** inspect verified official documentation and current token status first. Then select a route only if access, asset, costs and exit conditions are verified. Any funded action is optional and conditional; no action is performed by this application.

## Limitations

- A missing token record does not prove that a token does not exist. The source is frozen and may be incomplete.
- A market-cap proxy is not token price, FDV, equity value, expected return or probability of launch. TVL is not revenue, and curator/allocator TVL may overlap underlying protocols.
- `listed_at` measures how long DefiLlama tracked a protocol, not when it launched or how long it operated without a token.
- The official watchlist embeds a parent-protocol screen. Outside it, `parentProtocol` is unavailable, so the extra category/name screen is approximate and may miss related products.
- A negative market-cap sentinel in the original input is preserved as recorded but excluded from calibration and displayed as unavailable.
- Plan budgets are examples, not current fee quotes. There is no guarantee of an airdrop, reward, eligibility, safe withdrawal or return of principal.

## Outputs and reproducibility

The root `main.ts` uses only Node's standard library and writes:

| Path | Purpose |
|---|---|
| `board.json` | Ranked rows and conditional farm steps, with source facts and model components |
| `data.js` | The same dataset for the offline page, safely serialized |
| `dashboard/` | Static HTML, CSS and JavaScript |
| `screenshots/` | Actual board, detail and filtered browser captures |
| `dossier.json` | Canonical judge artifact from the unchanged official library |

All valuation dates come from `as_of`, not the wall clock. Stable slug tie-breaks make output deterministic. The tests cover input anomalies, missing data, product classification, peer calibration, ranks, escaping, watchlist coverage, CLI errors and byte-for-byte repeated previews. The artifact verifier independently checks the public board contract and dossier bytes; browser checks are also needed because file validation alone does not prove the page works.

`vendor/makefun-board.ts` is copied unchanged from the official kit. The entry uses MIT licensing; see [LICENSE](LICENSE). Competition details and the source kit are at [make.fun](https://make.fun/bounty/token-radar-01).
