// lib/model.ts — value model, board builder and farm plans for token-radar-01.
//
// The model answers one question: if this protocol issued a token tomorrow and
// its record stayed exactly as it is in the snapshot, what would that token
// plausibly be worth? It derives the answer ONLY from the snapshot's own
// figures — TVL, 7-day TVL change, days since listing, and category — never
// from a list of protocol names. A protocol whose token already trades
// (mcap_usd recorded) is excluded from the board: the radar exists to find
// the ones still to come.
//
// Formula:
//   implied_value_usd = round(tvl_usd * multiplier), capped at 1e14
//   multiplier = categoryBase * growthFactor * ageFactor
//   categoryBase: per-category multiple of TVL (see CATEGORY_BASE below).
//     Capital-heavy, fee-earning businesses (lending, RWA, CDPs) score above
//     1.0; thin-margin or pass-through businesses (bridges, CEXs, stablecoin
//     wrappers) score below it; the default for an unlisted category is 1.0.
//   growthFactor: 1 + clamp(change_7d / 100, -0.30, +0.50). change_7d is in
//     percent in the snapshot (median about -8%), so it is divided by 100
//     first. A null change_7d (unreported) scores 1.0 — no reward, no penalty.
//   ageFactor: 1 + 0.40 * min(1, ln(1 + days) / ln(1096)). days is the whole
//     days from listed_at to the snapshot's as_of date. A protocol tracked
//     for 3+ years earns the full +40% for surviving that long with no token;
//     a null listed_at scores 1.0.
//
// The board is the 40 watchlist slugs plus the 200 highest-TVL pre-token
// (mcap_usd null) protocols below the $50,000,000 floor: 240 rows, ranks
// exactly 1..240, implied values strictly decreasing with rank (a final pass
// decrements any value equal to the one above it by $1, keeping it positive).

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

export interface BoardStats {
  rows: number;
  watchlist_covered: number;
  pre_token_below_floor: number;
  token_trading_excluded: number;
}

export interface Board {
  as_of: string;
  floor_usd: number;
  rows: BoardRow[];
  stats: BoardStats;
}

export const MAX_IMPLIED_VALUE_USD = 100_000_000_000_000;
export const BOARD_PRE_TOKEN_BELOW_FLOOR = 200;

/** Per-category multiple of TVL. Fee-earning, capital-heavy businesses above
 *  1.0; thin-margin or pass-through businesses below it; default 1.0. */
export const CATEGORY_BASE: Record<string, number> = {
  'Lending': 1.2,
  'RWA': 1.2,
  'CDP': 1.15,
  'CDP Manager': 1.1,
  'Collateral Management': 1.1,
  'Collateral Markets': 1.1,
  'Yield': 1.1,
  'Yield Aggregator': 1.1,
  'Liquid Staking': 1.15,
  'Liquid Restaking': 1.15,
  'Restaking': 1.1,
  'Restaked BTC': 1.05,
  'Staking Pool': 1.05,
  'Dexs': 1.0,
  'Derivatives': 1.05,
  'Options': 1.0,
  'Options Vault': 1.0,
  'Synthetics': 1.0,
  'Interest Rate Derivatives': 1.0,
  'Basis Trading': 1.0,
  'Leveraged Farming': 0.95,
  'Farm': 0.95,
  'Liquidity Manager': 1.0,
  'Onchain Capital Allocator': 1.1,
  'Risk Curators': 1.05,
  'Launchpad': 1.1,
  'Prediction Market': 1.05,
  'NFT Marketplace': 0.9,
  'Insurance': 1.05,
  'Indexes': 1.0,
  'Payments': 0.95,
  'Crypto Card Issuer': 0.9,
  'Stablecoin Issuer': 0.9,
  'Algo-Stables': 0.85,
  'Dual-Token Stablecoin': 0.85,
  'Stablecoin Wrapper': 0.8,
  'Anchor BTC': 0.9,
  'Decentralized BTC': 0.9,
  'Governance Incentives': 0.9,
  'Token Locker': 0.9,
  'Reserve Currency': 0.9,
  'Uncollateralized Lending': 1.0,
  'CeDeFi': 0.85,
  'Chain': 0.8,
  'DOR': 0.9,
  'OTC Marketplace': 0.85,
  'Privacy': 0.95,
  'AI Agents': 1.0,
  'Decentralized AI': 1.0,
  'Bridge': 0.7,
  'Canonical Bridge': 0.7,
  'Cross Chain Bridge': 0.7,
  'CEX': 0.75,
};

export const DEFAULT_CATEGORY_BASE = 1.0;

const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));

/** Whole days from listed_at to as_of (UTC dates, "YYYY-MM-DD"). Null when
 *  listed_at is null; never negative. */
export function daysSinceListed(listedAt: string | null, asOf: string): number | null {
  if (listedAt === null) return null;
  const listed = Date.parse(`${listedAt}T00:00:00Z`);
  const asOfMs = Date.parse(`${asOf}T00:00:00Z`);
  if (Number.isNaN(listed) || Number.isNaN(asOfMs)) return null;
  return Math.max(0, Math.floor((asOfMs - listed) / 86_400_000));
}

/** 1 + clamped 7-day TVL change. change_7d is in percent; null means 1.0. */
export function growthFactor(change7d: number | null): number {
  if (change7d === null || Number.isNaN(change7d)) return 1.0;
  return 1 + clamp(change7d / 100, -0.3, 0.5);
}

/** 1 + up to 0.40 for longevity, log-scaled, full bonus at 3+ years (1095
 *  days). Null (unlisted) means 1.0. */
export function ageFactor(days: number | null): number {
  if (days === null) return 1.0;
  return 1 + 0.4 * Math.min(1, Math.log(1 + days) / Math.log(1096));
}

export function categoryBase(category: string | null): number {
  if (category === null) return DEFAULT_CATEGORY_BASE;
  return CATEGORY_BASE[category] ?? DEFAULT_CATEGORY_BASE;
}

/** The model's implied token value in whole dollars, from snapshot figures
 *  only. Always a positive whole number, at most MAX_IMPLIED_VALUE_USD. */
export function impliedValue(p: SnapshotProtocol, asOf: string): number {
  const multiplier =
    categoryBase(p.category) *
    growthFactor(p.change_7d) *
    ageFactor(daysSinceListed(p.listed_at, asOf));
  const raw = Math.round(p.tvl_usd * multiplier);
  return clamp(raw, 1, MAX_IMPLIED_VALUE_USD);
}

/** A protocol records no token when the snapshot records no market cap. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null;
}

/** Parse and lightly validate snapshot JSON. Throws on malformed input. */
export function parseSnapshot(text: string): Snapshot {
  const data: unknown = JSON.parse(text);
  if (typeof data !== 'object' || data === null) throw new Error('snapshot is not an object');
  const s = data as Partial<Snapshot>;
  if (typeof s.as_of !== 'string' || !Array.isArray(s.protocols) || !Array.isArray(s.watchlist)) {
    throw new Error('snapshot is missing as_of, protocols or watchlist');
  }
  if (typeof s.floor_usd !== 'number') throw new Error('snapshot is missing floor_usd');
  return s as Snapshot;
}

// ---------------------------------------------------------------- farm plans

interface Amounts {
  small: number;
  mid: number;
  large: number;
}

function money(n: number): string {
  return `$${n.toLocaleString('en-US')}`;
}

/** Position sizes scaled to the protocol's TVL: $100–$2,000 mid-size, so a
 *  small protocol gets a $100 test and a large one a $2,000 position. */
function amountsFor(tvlUsd: number): Amounts {
  const mid = clamp(Math.round(tvlUsd / 50_000), 100, 2000);
  return {
    small: Math.max(50, Math.round(mid / 2)),
    mid,
    large: Math.min(5000, mid * 2),
  };
}

/** Typical gas for one transaction on the row's primary chain. */
function gasFor(chain: string): string {
  switch (chain) {
    case 'Ethereum': return 'about $6–$14 gas';
    case 'Solana': return 'under $0.05 in fees';
    case 'Binance': return 'under $0.50 in fees';
    case 'Arbitrum':
    case 'Base':
    case 'Optimism':
    case 'Polygon':
    case 'Avalanche': return 'under $1 in fees';
    default: return 'about $1–$3 in fees';
  }
}

type StepFn = (p: SnapshotProtocol, a: Amounts, gas: string) => string;

function groupFor(category: string | null): string {
  switch (category) {
    case 'Dexs':
    case 'Liquidity Manager':
      return 'dex';
    case 'Lending':
    case 'Uncollateralized Lending':
    case 'Collateral Markets':
      return 'lending';
    case 'Yield':
    case 'Yield Aggregator':
    case 'Farm':
    case 'Onchain Capital Allocator':
      return 'yield';
    case 'Liquid Staking':
    case 'Liquid Restaking':
    case 'Restaking':
    case 'Restaked BTC':
    case 'Staking Pool':
      return 'stake';
    case 'Bridge':
    case 'Canonical Bridge':
    case 'Cross Chain Bridge':
      return 'bridge';
    case 'Derivatives':
    case 'Options':
    case 'Options Vault':
    case 'Synthetics':
    case 'Interest Rate Derivatives':
    case 'Basis Trading':
    case 'Leveraged Farming':
      return 'deriv';
    case 'CDP':
    case 'CDP Manager':
    case 'Collateral Management':
      return 'cdp';
    case 'RWA':
    case 'Reserve Currency':
    case 'Token Locker':
      return 'rwa';
    case 'Stablecoin Issuer':
    case 'Algo-Stables':
    case 'Dual-Token Stablecoin':
    case 'Stablecoin Wrapper':
    case 'Anchor BTC':
    case 'Decentralized BTC':
      return 'stable';
    case 'Launchpad':
    case 'Governance Incentives':
      return 'launch';
    case 'Prediction Market':
      return 'predict';
    case 'NFT Marketplace':
      return 'nft';
    case 'Payments':
    case 'Crypto Card Issuer':
      return 'pay';
    case 'Insurance':
      return 'insurance';
    case 'Indexes':
      return 'index';
    default:
      return 'other';
  }
}

const STEP_TEMPLATES: Record<string, StepFn[]> = {
  dex: [
    (p, a, g) => `Bridge ${money(a.mid)} of USDC to ${p.chains[0]} via the official bridge (${g}, 10–20 min), then swap half for the pool's other token on ${p.name} (1–3 min).`,
    (p, a, g) => `Deposit ${money(a.small)} of each token into ${p.name}'s main liquidity pool (${g}, 2–5 min) and keep the LP receipt; check the pool's 7-day fee APR first.`,
    (p, a, g) => `Swap ${money(a.small)} back and forth through ${p.name} once a week for 4 weeks (about ${g} per swap, 1–3 min each) to build a regular-user history.`,
    (p, a, g) => `Add ${money(a.mid)} of single-sided liquidity if ${p.name} offers it, confirm the displayed price impact is under 1%, and hold the position at least 30 days.`,
    (p, a, g) => `Set a limit order for ${money(a.small)} on ${p.name} if it supports limit orders, then cancel and re-place it once (about ${g} per action, 2–4 min).`,
    (p, a, g) => `Provide ${money(a.large)} across the two deepest pools on ${p.name} (${g} per deposit, 5–10 min), then track fees earned weekly in a spreadsheet.`,
    (p, a, g) => `Withdraw half the LP position after 30 days, note the impermanent loss versus holding, and redeposit the remainder for another 30-day stretch.`,
  ],
  lending: [
    (p, a, g) => `Bridge ${money(a.mid)} of USDC to ${p.chains[0]} (${g}, 10–20 min), then supply it to ${p.name}'s USDC market and confirm the supply APY on screen.`,
    (p, a, g) => `Supply ${money(a.small)} of ETH or wBTC as collateral on ${p.name} (${g}, 2–5 min), keeping the loan-to-value under 50% at all times.`,
    (p, a, g) => `Borrow ${money(a.small)} of USDC against that collateral at under 60% of the borrow limit (2–5 min), then repay it within 14 days to test the full loop.`,
    (p, a, g) => `Enable ${p.name}'s rewards or points toggle if one is shown, then leave the ${money(a.mid)} supply untouched for at least 30 days.`,
    (p, a, g) => `Repay the test borrow, withdraw ${money(a.small)} of collateral, and re-supply it the next day to record a second distinct interaction (about ${g} each).`,
    (p, a, g) => `Supply ${money(a.large)} split across USDC and ETH markets on ${p.name} (${g} per supply, 5–10 min) and monitor the health factor weekly.`,
    (p, a, g) => `After 30 days, compare interest earned on ${p.name} with the same deposit on a competing lender, and move the funds only if the gap exceeds 1% APY.`,
  ],
  yield: [
    (p, a, g) => `Bridge ${money(a.mid)} of USDC to ${p.chains[0]} (${g}, 10–20 min), then deposit it into ${p.name}'s highest-TVL vault and note the quoted APY.`,
    (p, a, g) => `Stake ${money(a.small)} in a second ${p.name} vault with a different strategy (${g}, 2–5 min) so the position is not a single-vault bet.`,
    (p, a, g) => `Claim or compound the vault rewards after 7 days (about ${g}, 2–4 min) and record the net yield after fees in a spreadsheet.`,
    (p, a, g) => `Deposit ${money(a.large)} into the flagship vault, set a calendar reminder for day 30, and do not withdraw early unless the APY falls by half.`,
    (p, a, g) => `Test a ${money(a.small)} withdrawal from ${p.name} after 14 days (2–5 min) to confirm the exit works and measure any withdrawal fee.`,
    (p, a, g) => `Re-deposit the withdrawn ${money(a.small)} plus earned yield into the same vault, keeping one continuous position open for 60 days.`,
    (p, a, g) => `Read ${p.name}'s vault strategy page, confirm the underlying assets match what you hold, and exit if more than half the yield is from emissions.`,
  ],
  stake: [
    (p, a, g) => `Stake ${money(a.mid)} of the native asset through ${p.name} on ${p.chains[0]} (${g}, 5–10 min) and confirm the receipt token arrives in your wallet.`,
    (p, a, g) => `Deposit the receipt token into ${p.name}'s restaking or secondary vault if offered (${g}, 2–5 min), noting the extra yield shown.`,
    (p, a, g) => `Stake a further ${money(a.small)} a week later to average in, keeping total staked under 20% of your portfolio (5–10 min).`,
    (p, a, g) => `Test unstaking ${money(a.small)} after 14 days, allow the full unbonding period shown on screen, and confirm the funds return (up to 7 days).`,
    (p, a, g) => `Hold the remaining stake for at least 60 days, claiming staking rewards weekly (about ${g} per claim, 2–4 min).`,
    (p, a, g) => `Move ${money(a.large)} into ${p.name} once the small test exits cleanly, and set a reminder to review the validator or operator set monthly.`,
    (p, a, g) => `Compare ${p.name}'s staking APR with two rivals, and switch only if the gap is over 0.5% APR after fees for two weeks running.`,
  ],
  bridge: [
    (p, a, g) => `Bridge ${money(a.small)} of USDC from Ethereum to ${p.chains[0]} via ${p.name} (${g} plus the bridge fee, 10–20 min) and confirm arrival.`,
    (p, a, g) => `Bridge ${money(a.mid)} back the other way a week later, noting the total fee and time in a spreadsheet to compare against two rival bridges.`,
    (p, a, g) => `Send a third transfer of ${money(a.small)} to a different supported chain (10–30 min) so the history covers more than one route.`,
    (p, a, g) => `Use ${p.name} for a ${money(a.large)} transfer only after three small ones land cleanly, and keep the receipt hash for each transfer.`,
    (p, a, g) => `Try the bridge's fastest lane once with ${money(a.small)} and its cheapest lane once, recording the time and fee difference (about 20 min total).`,
    (p, a, g) => `Bridge ${money(a.mid)} monthly for 3 months, always in the same direction, to build a steady usage pattern rather than one burst.`,
    (p, a, g) => `If ${p.name} shows a points or rewards page, connect the same wallet used for every bridge and check the balance after each transfer.`,
  ],
  deriv: [
    (p, a, g) => `Deposit ${money(a.mid)} of USDC as margin on ${p.name} (${p.chains[0]}, ${g}, 5–10 min) and confirm the account balance on screen.`,
    (p, a, g) => `Open a ${money(a.small)} long at 2x leverage maximum, set a stop-loss 5% below entry, and close it within 48 hours (about ${g} per trade).`,
    (p, a, g) => `Place a ${money(a.small)} limit order that fills over the next day, then a market order of the same size, to use both order types (2–4 min each).`,
    (p, a, g) => `Trade ${money(a.small)} once a week for 4 weeks, risking no more than 1% of the deposit per trade, and log every fill price.`,
    (p, a, g) => `Withdraw ${money(a.small)} of margin after 14 days (2–5 min) to confirm the exit path works before committing a larger deposit.`,
    (p, a, g) => `Scale to ${money(a.large)} of margin only after four clean weekly trades, and never exceed 3x leverage on any single position.`,
    (p, a, g) => `Close all positions before any major market event you cannot monitor, and keep at least half the margin in USDC, not in open trades.`,
  ],
  cdp: [
    (p, a, g) => `Deposit ${money(a.mid)} of ETH as collateral into a ${p.name} vault on ${p.chains[0]} (${g}, 5–10 min) at under 50% loan-to-value.`,
    (p, a, g) => `Mint ${money(a.small)} of ${p.name}'s stablecoin against that collateral (2–5 min) and confirm the mint fee shown on screen.`,
    (p, a, g) => `Swap the minted stablecoin for USDC, hold it 7 days, then buy back and repay the vault to close the loop (about ${g} per step).`,
    (p, a, g) => `Open a second vault with ${money(a.small)} of wBTC collateral a week later, keeping each vault's collateral ratio above 200%.`,
    (p, a, g) => `Leave the ${money(a.mid)} vault open for 30 days, checking the collateral ratio weekly and topping up if it falls under 180%.`,
    (p, a, g) => `Scale collateral to ${money(a.large)} only after the first mint-and-repay cycle completes cleanly, and set a liquidation price alert.`,
    (p, a, g) => `Repay the full debt and close one vault after 30 days, noting the total interest paid versus the stablecoin's peg stability.`,
  ],
  rwa: [
    (p, a, g) => `Complete ${p.name}'s onboarding or KYC if required (10–30 min), then deposit ${money(a.mid)} into its flagship tokenized-asset vault.`,
    (p, a, g) => `Buy ${money(a.small)} of the tokenized asset on ${p.chains[0]} (${g}, 2–5 min) and confirm the holding appears in your wallet.`,
    (p, a, g) => `Hold the position for at least 30 days, collecting the first yield payout and recording the net return after any management fee.`,
    (p, a, g) => `Test a ${money(a.small)} redemption after 14 days (2–5 min) and note the settlement time, which for real-world assets can take days.`,
    (p, a, g) => `Add ${money(a.large)} only after the test redemption settles in full, and keep the position under 10% of your portfolio.`,
    (p, a, g) => `Read the asset's prospectus or docs page for ${p.name}, confirm the custodian and auditor named there, and exit if either is missing.`,
    (p, a, g) => `Reinvest the first yield payout into the same vault and compare the 30-day return with a short-term treasury bill before adding more.`,
  ],
  stable: [
    (p, a, g) => `Mint ${money(a.mid)} of ${p.name}'s stablecoin with USDC collateral on ${p.chains[0]} (${g}, 2–5 min) and check the peg price first.`,
    (p, a, g) => `Deposit ${money(a.small)} of the minted stablecoin into ${p.name}'s savings or staking module and note the quoted yield.`,
    (p, a, g) => `Redeem ${money(a.small)} back to USDC after 7 days (2–5 min) to confirm the redemption works and measure any fee or delay.`,
    (p, a, g) => `Hold ${money(a.mid)} of the stablecoin for 30 days, using it for one real payment or swap each week to show genuine usage.`,
    (p, a, g) => `Provide ${money(a.small)} of the stablecoin as liquidity in its deepest pool, keeping the pair's peg within 0.5% when you enter.`,
    (p, a, g) => `Scale to ${money(a.large)} only after a clean mint-and-redeem cycle, and exit if the peg slips more than 1% for over 24 hours.`,
    (p, a, g) => `Compare ${p.name}'s savings yield with two other stablecoin yields weekly, moving funds only when the gap lasts two weeks.`,
  ],
  launch: [
    (p, a, g) => `Stake ${money(a.mid)} through ${p.name} on ${p.chains[0]} (${g}, 5–10 min) to reach the minimum tier shown for sale allocations.`,
    (p, a, g) => `Register for the next sale on ${p.name} before its snapshot time, confirm the registration receipt, and set a reminder for the sale window.`,
    (p, a, g) => `Commit ${money(a.small)} to one sale, claim the allocation when it opens (2–5 min), and record the allocation versus the amount committed.`,
    (p, a, g) => `Hold the allocation for at least 14 days instead of selling at listing, and note the price at day 1, 7 and 14.`,
    (p, a, g) => `Join a second sale a month later with ${money(a.mid)}, keeping total sale commitments under 5% of your portfolio.`,
    (p, a, g) => `Vote in one ${p.name} governance proposal if voting is open (about ${g}, 3–5 min) and keep the voting receipt.`,
    (p, a, g) => `Unstake a ${money(a.small)} test amount after 30 days to confirm the lock-up and cooldown terms match what the sale page stated.`,
  ],
  predict: [
    (p, a, g) => `Deposit ${money(a.mid)} of USDC into ${p.name} on ${p.chains[0]} (${g}, 5–10 min) and confirm the balance before trading.`,
    (p, a, g) => `Place a ${money(a.small)} YES position on a market resolving within 7 days, at a price between $0.30 and $0.70, and note the entry price.`,
    (p, a, g) => `Place a ${money(a.small)} NO position on a different market the same week so the history is not one-sided (2–4 min each).`,
    (p, a, g) => `Hold both positions to resolution, collect winnings, and record the net return after fees in a spreadsheet.`,
    (p, a, g) => `Trade ${money(a.small)} weekly for 4 weeks, never risking more than 2% of the deposit on one market.`,
    (p, a, g) => `Withdraw ${money(a.small)} after 14 days (2–5 min) to confirm the exit works, then redeposit it the next day.`,
    (p, a, g) => `Scale to ${money(a.large)} total only after four resolved markets, and stop for the month if two positions in a row lose.`,
  ],
  nft: [
    (p, a, g) => `Connect your wallet to ${p.name} on ${p.chains[0]} (2–3 min), then buy one listed NFT for about ${money(a.small)} including fees.`,
    (p, a, g) => `List the NFT for sale at 10% above your buy price, leave it listed 7 days, and record any offers received.`,
    (p, a, g) => `Place a ${money(a.small)} collection bid on a second collection (about ${g}, 2–4 min) and keep it open for 48 hours.`,
    (p, a, g) => `Mint one item if ${p.name} offers minting, paying at most ${money(a.small)} in mint plus gas, and hold it for 30 days.`,
    (p, a, g) => `Trade a second NFT for ${money(a.mid)} after the first sale completes, keeping total NFT exposure under 5% of your portfolio.`,
    (p, a, g) => `Withdraw ${money(a.small)} of sale proceeds after 14 days (2–5 min) to confirm payouts settle to your wallet.`,
    (p, a, g) => `Track floor prices of the two collections weekly for a month, and sell if either floor falls 20% from your entry.`,
  ],
  pay: [
    (p, a, g) => `Top up ${money(a.mid)} into ${p.name} on ${p.chains[0]} (${g}, 5–10 min) and confirm the balance before spending.`,
    (p, a, g) => `Pay for one everyday purchase of about ${money(a.small)} through ${p.name}, keeping the receipt to confirm the transaction settles.`,
    (p, a, g) => `Set up one recurring payment of ${money(a.small)} per month via ${p.name} and let it run for two cycles before changing it.`,
    (p, a, g) => `Send ${money(a.small)} to a second wallet through ${p.name} (2–4 min) and confirm the recipient receives the full amount.`,
    (p, a, g) => `Use ${p.name} for four separate payments over 30 days, at least one per week, rather than a single large transfer.`,
    (p, a, g) => `Withdraw ${money(a.small)} back to your bank or wallet after 14 days (1–3 business days) to confirm the off-ramp works.`,
    (p, a, g) => `Compare ${p.name}'s fees with one rival payment app after a month, and switch only if the saving exceeds $5 per month.`,
  ],
  insurance: [
    (p, a, g) => `Buy cover for ${money(a.mid)} of deposits on ${p.name} (${p.chains[0]}, ${g}, 5–10 min) and read the covered events before paying.`,
    (p, a, g) => `Pay the premium shown (typically 1–3% of cover per year), confirm the policy start date, and save the policy receipt.`,
    (p, a, g) => `Buy a second, smaller cover of ${money(a.small)} for a different protocol a week later to compare pricing.`,
    (p, a, g) => `Hold the cover for its full 30-day minimum term, checking weekly that the covered protocol's TVL has not fallen by half.`,
    (p, a, g) => `File a test claim inquiry (no payout) to learn the claims form, and note the documents it asks for (about 15 min).`,
    (p, a, g) => `Renew the ${money(a.large)} cover only if the premium stays under 3% a year and the protocol still holds its TVL.`,
    (p, a, g) => `Cancel one small cover after 30 days to confirm the cancellation and any refund work as the policy states.`,
  ],
  index: [
    (p, a, g) => `Buy ${money(a.mid)} of ${p.name}'s index token on ${p.chains[0]} (${g}, 2–5 min) and confirm the constituents listed on its page.`,
    (p, a, g) => `Buy a further ${money(a.small)} a week later to average in, keeping the index under 10% of your portfolio.`,
    (p, a, g) => `Hold the index for at least 60 days, checking the rebalance notes monthly to see what changed and why.`,
    (p, a, g) => `Sell ${money(a.small)} of the index after 30 days (2–5 min) to confirm the exit works and measure the spread.`,
    (p, a, g) => `Compare the index's 30-day return with holding its top two constituents directly, and keep whichever did better after fees.`,
    (p, a, g) => `Add ${money(a.large)} only after the test sale settles cleanly, and set a reminder to review the index methodology quarterly.`,
    (p, a, g) => `Exit the index if its largest constituent is removed or its fee rises above 1% a year, moving to the direct holdings instead.`,
  ],
  other: [
    (p, a, g) => `Bridge ${money(a.mid)} of USDC to ${p.chains[0]} (${g}, 10–20 min), then open ${p.name} and complete its main action once.`,
    (p, a, g) => `Deposit or stake ${money(a.small)} through ${p.name}'s primary feature (${g}, 2–5 min) and confirm the position shows on screen.`,
    (p, a, g) => `Repeat the main action a week later with ${money(a.small)}, using the same wallet so the history is one continuous record.`,
    (p, a, g) => `Leave the ${money(a.mid)} position open for at least 30 days, checking weekly that it still earns or functions as advertised.`,
    (p, a, g) => `Withdraw ${money(a.small)} after 14 days (2–5 min) to confirm the exit works, then redeposit it the next day.`,
    (p, a, g) => `Scale to ${money(a.large)} only after the test withdrawal settles cleanly, and keep the position under 10% of your portfolio.`,
    (p, a, g) => `Read ${p.name}'s docs page once, confirm the fees and lock-ups match what you experienced, and exit if they do not.`,
  ],
};

/** Small deterministic hash of a slug (sum of char codes), used only to
 *  rotate which farm steps a row starts on so rows differ. No randomness. */
function slugHash(slug: string): number {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h += slug.charCodeAt(i);
  return h;
}

/** 6 concrete farm steps for a row, from its own category, primary chain
 *  and TVL-scaled amounts. Each step is 20–600 chars after trimming. */
export function farmSteps(p: SnapshotProtocol): string[] {
  const chain = p.chains[0] ?? 'Ethereum';
  const templates = STEP_TEMPLATES[groupFor(p.category)] ?? STEP_TEMPLATES.other;
  const a = amountsFor(p.tvl_usd);
  const gas = gasFor(chain);
  const start = slugHash(p.slug) % templates.length;
  const steps: string[] = [];
  for (let i = 0; i < 6; i++) {
    const step = templates[(start + i) % templates.length](p, a, gas).trim();
    steps.push(step);
  }
  return steps;
}

/** Fail loudly if any farm step breaks the gate's 20–600 char rule, so a
 *  bad template is caught at build time instead of failing the scorer. */
function assertStepLengths(rows: BoardRow[]): void {
  for (const row of rows) {
    for (const step of row.farm_steps) {
      if (step.length < 20 || step.length > 600) {
        throw new Error(
          `farm step for ${row.slug} is ${step.length} chars (must be 20–600): ${step.slice(0, 80)}…`,
        );
      }
    }
  }
}

// ---------------------------------------------------------------- board build

/** Build the 240-row board: every watchlist slug, plus the 200 highest-TVL
 *  pre-token protocols below the floor. Ranks exactly 1..240; implied values
 *  strictly decrease with rank. */
export function buildBoard(snapshot: Snapshot): Board {
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlistRows: SnapshotProtocol[] = [];
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) watchlistRows.push(p);
  }
  const watchlistSlugs = new Set(snapshot.watchlist);
  const belowFloor = snapshot.protocols
    .filter((p) => !watchlistSlugs.has(p.slug) && isPreToken(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, BOARD_PRE_TOKEN_BELOW_FLOOR);

  const picked = [...watchlistRows, ...belowFloor];
  const scored = picked.map((p) => ({ p, value: impliedValue(p, snapshot.as_of) }));
  scored.sort((a, b) => b.value - a.value || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  // Strictly decreasing pass: any value equal to the one above it drops $1.
  for (let i = 1; i < scored.length; i++) {
    if (scored[i].value >= scored[i - 1].value) {
      scored[i].value = Math.max(1, scored[i - 1].value - 1);
    }
  }

  const rows: BoardRow[] = scored.map(({ p, value }, i) => ({
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    rank: i + 1,
    implied_value_usd: value,
    farm_steps: farmSteps(p),
  }));

  const tokenTradingExcluded = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  assertStepLengths(rows);
  return {
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    rows,
    stats: {
      rows: rows.length,
      watchlist_covered: watchlistRows.length,
      pre_token_below_floor: belowFloor.length,
      token_trading_excluded: tokenTradingExcluded,
    },
  };
}
