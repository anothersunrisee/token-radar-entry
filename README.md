# Token Launch Radar

[![make.fun competition](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/anothersunrisee/token-radar-entry/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/anothersunrisee/token-radar-entry/reward.svg)](https://make.fun/bounty/token-radar-01)

An entry for the [make.fun](https://make.fun/bounty/token-radar-01?ref=c24scye7) bounty **"Build the best token launch radar"** ($1,325 pot, closes 2026-12-14).

## What it does

Token Launch Radar ranks 240 protocols that record no token yet — the full 40-protocol watchlist plus the 200 highest-TVL pre-token protocols below the $50M floor — by what a token would be worth if the protocol issued one tomorrow and its record stayed as it is. Every row carries a concrete 6-step farm plan with costs and durations, so a reader knows exactly what to do about each protocol before or after it launches a token. Protocols whose token already trades are excluded from the board entirely: the radar exists to find the ones still to come.

The dashboard page (`dashboard/`, rendered in a later step with fresh screenshots) reads `data.js` and shows the board sortable and filterable, with a detail view per protocol carrying its farm steps.

## The value model

The implied value is derived only from the snapshot's own figures, never from a hardcoded list of names: `implied_value_usd = round(tvl_usd × category base × growth factor × age factor)`. The category base (0.7–1.2) values fee-earning, capital-heavy businesses above thin-margin pass-through ones; the growth factor adds up to +50% for fast 7-day TVL growth and down to −30% for decline (unreported growth scores 1.0); the age factor adds up to +40%, log-scaled, for protocols tracked 3+ years with no token. Values are capped at $100 trillion and forced strictly decreasing with rank. Protocols whose token already trades are excluded from the board entirely.

## Run

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Node 22+ stdlib only. The program writes `out/board.json` (the ranked board), `out/data.js` (`window.BOARD_DATA` for the dashboard page), copies `dashboard/` and `screenshots/` when present, and writes `out/dossier.json` once screenshots exist. Two runs write byte-identical `board.json` and `data.js`.
