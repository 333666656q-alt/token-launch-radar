# Launch Radar

![make.fun bounty: Build the best token launch radar](https://make.fun/badge/token-radar-01.svg)
![rank](https://make.fun/badge/token-radar-01/333666656q-alt/token-launch-radar/rank.svg)
![reward](https://make.fun/badge/token-radar-01/333666656q-alt/token-launch-radar/reward.svg)

An entry for make.fun's [Build the best token launch radar](https://make.fun/bounty/token-radar-01) bounty ($1,325 in USDC, paid from escrow on Solana).

Launch Radar reads the competition's sealed snapshot of every protocol DefiLlama tracks (758 protocols, fetched 2026-11-14), accounts for every one of them — 198 ranked, 416 already trading, 144 wrapped, staked or bridged products set aside — and ranks the pre-token protocols by expected value: what a token launch would be worth, times the odds a protocol like it issues one. The dashboard is one a reader can farm from, with each plan priced.

## The model: fitted, then tested held-out

Rows rank by **expected value = value if launched x token odds**. Neither half is asserted; both are fitted on the snapshot itself and scored in five held-out folds (fold by slug hash) inside `lib/model.ts`, and the dashboard prints the scores.

- **Value** is a size curve: `log10(mcap) = a + b x log10(TVL) + offset(category)`, least squares on the snapshot's 128 live-token comps. The slope comes out near 0.52 — the market pays less per TVL dollar as a protocol grows, which a flat category multiple cannot say. Category offsets are median residuals shrunk toward zero by comp count; growth, maturity and chain-reach adjustments sit on top at half weight (full weight tested worse); and the intercept is median-recentered — shifted by the median log residual on the fitted comps, adjustments included, so the typical comp prices at par (in each held-out fold the shift comes from the training folds only). Held-out, pricing comps the fold never fitted: median predicted/actual 0.98x, median log error 0.55, 45% within 3x — against 1.20x, 0.71 and 34% for the flat multiple this replaced.
- **Odds** are a logistic model of "records a token" over the 442 non-product peers (the ranked 198 plus the live peers beside them), on size, age, chain reach, growth and the category's own token rate, the rate shrunk toward the peer base rate by 20 peers so a small category cannot claim a near-certain rate. Held-out AUC 0.799, Brier 0.182 against a base-rate 0.247. It measures resemblance to protocols that already issued, never a promise that one will. The dashboard's Method view prints every fold's scores on their own and the odds' calibration by predicted decile (mean predicted against observed), not just the pooled numbers.
- **Rank ranges**: every rank is recomputed under the five fold odds models, two shrink strengths and a slope nudge; the board shows the span.
- **Farm verdicts are priced**: 10% of expected value to users, half pro-rata by capital and half a flat per-wallet tier, minus fees and a 4% T-bill hurdle on the locked capital, per hour of effort — farm, watch or skip, with the arithmetic in each detail view.
- No protocol name is special-cased: two functions score all **198 rows** — the whole 40-protocol watchlist plus 158 early finds below the watchlist's $50M floor. Protocols whose token already trades are never ranked; they are the calibration set, shown in the dashboard's Live comps view with the market's own values.
- The dashboard recomputes every row from the fitted parameters it ships and says whether the result matches `board.json`, so the page and the board cannot silently disagree.

## The dashboard

A static page (no framework, no network) in `dashboard/`: a sortable, filterable board (search, category, chain, radar segment, farm verdict, minimum TVL) with token-odds bars, value-if-launched and expected-value columns, rank ranges and verdict chips; a detail drawer for every protocol with the value waterfall, the odds terms, and a seven-step farm plan — each step with what it costs and how long it takes, plus the plan's priced verdict; a Live comps view; and a Method view that publishes both formulas, the held-out scores pooled and fold by fold, the odds calibration by decile, the category calibration table and the 758-protocol accounting. Farm plans are generated per protocol from its category playbook, main chain (gas budget), TVL (position size) and age (qualifying hold).

## Run it

Node.js 22.18 or later, standard library only:

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

`main.ts` reads `/input/snapshot.json` by default (or `--input <file|dir>`), and writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` (built with `vendor/makefun-board.ts`) to the output directory. Two runs write identical bytes.

## Layout

- `main.ts` — the entry point: snapshot in, board + dashboard data + dossier out.
- `lib/model.ts` — the calibration, the valuation, the farm-plan generator and the board's self-check.
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored unmodified as the bounty requires.
- `dashboard/` — `index.html`, `app.css`, `app.js`: the page the judge reads.
- `screenshots/` — the board, a detail view and a filtered view, rendered from this dashboard.

## License

MIT — see `LICENSE`.
