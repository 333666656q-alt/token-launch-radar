// Launch Radar's model: one sealed snapshot in, one ranked board of pre-token protocols out.
//
// The board covers every slug on the snapshot's watchlist (the floor, never a ceiling) and adds every
// other protocol that records no token and is not a wrapped, staked, bridged or versioned product of
// one that trades, at any TVL: the early finds are the radar's reason to exist. Protocols whose token
// already trades are never ranked; they are the calibration set, shown apart with the market's values.
// Every one of the snapshot's protocols is accounted for: ranked, live, or an excluded product.
//
// Rows rank by expected value: the value a launch would carry if it happened, times the odds that a
// protocol like this one issues a token at all. Both halves are fitted on the snapshot itself and
// tested held-out before they are trusted:
//
//   value   log10(mcap) = a + b x log10(TVL) + offset(category), fitted by least squares on the
//           snapshot's live-token comps (b is well under 1: the market pays less per TVL dollar as a
//           protocol grows, which a flat category multiple misses). The category offset is the
//           median residual of the category's comps, shrunk toward zero by the comp count. Half-
//           weight growth, maturity and reach adjustments sit on top; full weight tested worse. The
//           intercept is then median-recentered: shifted by the median log residual (actual over
//           predicted, adjustments included) on the comps it was fitted on, so the typical comp is
//           priced at par rather than systematically under it. In held-out folds the shift comes
//           from the training folds only, like every other fitted quantity.
//   odds    a logistic model of "records a token" over the 442 non-product peers (the ranked 198
//           plus the live peers they are compared with), on size, age, chain reach, growth and the
//           category's own token rate, the rate shrunk toward the peer base rate by twenty peers
//           (a five-peer shrink tested worse held-out: small categories were too loud). It measures
//           resemblance to protocols that already issued, never a promise that one will.
//   tested  both models are scored in five held-out folds (fold = slug hash) inside this file: the
//           value model's median predicted/actual ratio and log error on comps it never fitted, the
//           odds model's AUC and Brier score against the base rate, each fold's scores on their own,
//           and the odds' calibration by predicted decile. The dashboard prints all of it, and
//           the old flat-multiple model's held-out numbers beside the curve's, so the choice of model
//           is itself evidence, not assertion.
//   range   each row's rank is recomputed under the five fold odds models, two category-shrink
//           strengths and a slope nudge either way; the board shows the span, not a false point.
//   verdict the farm plan is priced: a stated share of expected value to users, split pro-rata by
//           capital, minus fees and a T-bill hurdle on the capital, per hour of effort. Farm, watch
//           or skip follows from that arithmetic, and the detail view shows every term.
//
// No protocol name is ever special-cased: one function scores every row, and the dashboard restates
// the fitted parameters so a reader can recompute any row from the snapshot's figures alone.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  shrink_weight: number;
  growth_weight: number;
  growth_floor_pct: number;
  growth_cap_pct: number;
  maturity_base: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  reach_per_chain: number;
  reach_max_extra_chains: number;
  odds_ridge: number;
  /** Peers of base rate blended into each category's token rate. */
  token_rate_shrink: number;
  user_share: number;
  flat_share: number;
  tvl_per_wallet: number;
  tbill_rate: number;
}

export const MODEL: ModelConstants = {
  shrink_weight: 5,
  growth_weight: 0.3,
  growth_floor_pct: -50,
  growth_cap_pct: 100,
  maturity_base: 0.89,
  maturity_range: 0.21,
  maturity_days: 1460,
  unknown_age_days: 300,
  reach_per_chain: 0.0075,
  reach_max_extra_chains: 12,
  odds_ridge: 1.0,
  token_rate_shrink: 20,
  user_share: 0.1,
  flat_share: 0.5,
  tvl_per_wallet: 2500,
  tbill_rate: 0.04,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'ev-4';

/** How many live-token protocols the Live view carries, by market cap. */
export const LIVE_ROWS = 48;

/** One category's calibration: its comps, their median residual on the size curve, the offset used. */
export interface CategoryCal {
  category: string;
  comps: number;
  median_residual_dex: number | null;
  offset_dex: number;
  /** The multiple the curve implies at $100M of TVL in this category. */
  multiple_at_100m: number;
  /** The share of the category's non-product peers that record a token, shrunk to the base rate. */
  token_rate: number;
  peers: number;
}

/** The size curve: log10(mcap) = intercept + slope x log10(TVL) + offset(category). */
export interface SizeCurve {
  intercept: number;
  slope: number;
  /** The median-recentering shift already folded into the intercept, in dex. */
  recenter_dex: number;
}

/** One held-out fold of the value model: the comps it priced without fitting, and how it did. */
export interface ValueFold {
  fold: number;
  comps: number;
  median_ratio: number;
  median_log_error: number;
  within_3x: number;
}

/** Held-out scores of the value model and of the flat-multiple model it replaced. */
export interface ValueValidation {
  comps: number;
  folds: number;
  median_ratio: number;
  median_log_error: number;
  within_3x: number;
  flat_median_ratio: number;
  flat_median_log_error: number;
  flat_within_3x: number;
  fold_scores: ValueFold[];
}

/** One held-out fold of the odds model: the peers it scored without fitting, and how it did. */
export interface OddsFold {
  fold: number;
  peers: number;
  positives: number;
  auc: number;
  brier: number;
}

/** One decile of held-out odds predictions: what the model said against what the peers did. */
export interface OddsCalibrationBin {
  decile: number;
  peers: number;
  predicted: number;
  observed: number;
}

/** The odds model: weights, the peer set it was fitted on, and its held-out scores. */
export interface OddsModel {
  weights: number[];
  feature_names: string[];
  peers: number;
  positives: number;
  base_rate: number;
  auc: number;
  brier: number;
  brier_base: number;
  fold_scores: OddsFold[];
  calibration: OddsCalibrationBin[];
}

/** Every protocol in the snapshot, accounted for in one of three buckets. */
export interface Accounting {
  scanned: number;
  ranked: number;
  watchlist: number;
  early: number;
  live: number;
  excluded_products: number;
  comps: number;
  peers: number;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One term of a row's odds: what pushed the probability up or down, in log-odds. */
export interface OddsTerm {
  name: string;
  contribution: number;
}

/** The model's arithmetic for one row, as the detail view shows it. */
export interface RowModel {
  category_offset_dex: number;
  category_comps: number;
  curve_value_usd: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  reach_multiplier: number;
  age_days: number | null;
  odds_terms: OddsTerm[];
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  /** Value if a token launches, from the size curve. */
  conditional_value_usd: number;
  /** Odds a protocol like this one issues a token, 0..1. */
  odds: number;
  /** conditional x odds: the board's implied value, and what rows rank by. */
  implied_value_usd: number;
  /** The rank's span under the model variants, best to worst. */
  rank_low: number;
  rank_high: number;
  model: RowModel;
  plan_capital_usd: number;
  plan_fees_usd: number;
  plan_weeks: number;
  /** The farm plan priced: expected reward, net of fees and the T-bill hurdle, and the verdict. */
  reward_ev_usd: number;
  verdict_net_usd: number;
  verdict_net_per_hour: number;
  verdict: 'farm' | 'watch' | 'skip';
  farm_steps: string[];
}

/** The dashboard's view of one board row: the row, its farm plan in structured steps. */
export interface RadarRow extends BoardRow {
  steps: FarmStep[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  multiple: number | null;
}

/** Everything the dashboard needs: the board, the live set, the calibration and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  curve: SizeCurve;
  calibration: CategoryCal[];
  value_validation: ValueValidation;
  odds_model: OddsModel;
  accounting: Accounting;
  comps_size: number;
  scanned_size: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** Categories that are products of a token that already trades, per the watchlist's own rule. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** Exchange names a product may begin with, per the watchlist's own rule. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol is a wrapped, staked, bridged or versioned product of one whose token trades. */
export function isProduct(p: SnapshotProtocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (VERSIONED.test(p.name)) return true;
  const words = p.name.toLowerCase().split(/[^a-z]+/);
  if (words.includes('wrapped') || words.includes('staked') || words.includes('staking')) return true;
  return EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x));
}

/** Whether a protocol is one the board may rank: it records no token and is no token's product. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !isProduct(p);
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The live-token protocols the value model calibrates on: a token, a market cap and a TVL. */
export function compsOf(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
}

/** The non-product peers the odds model learns from: the ranked set plus the live peers beside it. */
export function peersOf(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => !isProduct(p));
}

/** A deterministic fold for held-out tests: FNV-1a of the slug, so every run folds the same way. */
export function foldOf(slug: string, folds = 5): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % folds;
}

/**
 * The size curve, fitted by least squares on the comps: log10(mcap) against log10(TVL), plus each
 * category's median residual shrunk toward zero by its comp count. The slope comes out well under
 * one, which is the fact a flat multiple cannot say: a $5B protocol's token is not worth ten $500M
 * tokens. `shrink` is a parameter so rank ranges can vary it.
 *
 * The intercept is then median-recentered on the same comps: shifted by the median of
 * log10(actual / predicted), predicted with the category offset and the growth, maturity and reach
 * adjustments included, so the typical fitted comp sits at par. Least squares centers the mean log
 * residual, and the adjustments only ever scale down on average, which left the median comp priced
 * near 0.89x held-out; the shift is what removes that tilt. Callers fitting on a training fold pass
 * that fold's comps, so the shift never sees the comps being scored.
 */
export function fitCurve(
  comps: SnapshotProtocol[],
  shrink: number,
  asOf: string,
  model: ModelConstants = MODEL,
): { curve: SizeCurve; offsets: Map<string, { comps: number; medianResidual: number; offset: number }> } {
  const xs = comps.map((p) => Math.log10(p.tvl_usd));
  const ys = comps.map((p) => Math.log10(p.mcap_usd!));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    den += (xs[i]! - mx) ** 2;
  }
  const slope = den > 0 ? num / den : 0.5;
  const intercept = my - slope * mx;
  const residuals = new Map<string, number[]>();
  for (const p of comps) {
    const key = p.category ?? 'Uncategorised';
    const r = Math.log10(p.mcap_usd!) - (intercept + slope * Math.log10(p.tvl_usd));
    const list = residuals.get(key);
    if (list === undefined) residuals.set(key, [r]);
    else list.push(r);
  }
  const offsets = new Map<string, { comps: number; medianResidual: number; offset: number }>();
  for (const [category, list] of residuals) {
    const med = median(list);
    offsets.set(category, { comps: list.length, medianResidual: med, offset: (list.length * med) / (list.length + shrink) });
  }
  const logResiduals = comps.map((p) => {
    const offset = offsets.get(p.category ?? 'Uncategorised')?.offset ?? 0;
    const adj = adjustments(p, asOf, model);
    const predicted = 10 ** (intercept + slope * Math.log10(Math.max(p.tvl_usd, 1)) + offset) * adj.growthMult * adj.maturityMult * adj.reachMult;
    return Math.log10(p.mcap_usd! / predicted);
  });
  const recenter = logResiduals.length > 0 ? median(logResiduals) : 0;
  return { curve: { intercept: intercept + recenter, slope, recenter_dex: recenter }, offsets };
}

/** The flat category-multiple model this one replaced, kept only to be beaten in the open. */
function fitFlatMultiples(comps: SnapshotProtocol[], shrink: number): { global: number; byCategory: Map<string, number> } {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of comps) {
    const ratio = p.mcap_usd! / p.tvl_usd;
    all.push(ratio);
    const key = p.category ?? 'Uncategorised';
    const list = ratios.get(key);
    if (list === undefined) ratios.set(key, [ratio]);
    else list.push(ratio);
  }
  const global = all.length > 0 ? median(all) : 0.2;
  const byCategory = new Map<string, number>();
  for (const [category, list] of ratios) {
    const shrunk = (list.length * median(list) + shrink * global) / (list.length + shrink);
    byCategory.set(category, Math.min(2.5, Math.max(0.02, shrunk)));
  }
  return { global, byCategory };
}

/** The half-weight growth, maturity and reach adjustments, shared by both value models. */
function adjustments(protocol: SnapshotProtocol, asOf: string, model: ModelConstants): { growthPct: number; growthMult: number; maturityMult: number; reachMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const growthPct = Math.min(model.growth_cap_pct, Math.max(model.growth_floor_pct, protocol.change_7d ?? 0));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_base + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const reachMult = 1 + model.reach_per_chain * Math.min(Math.max(protocol.chains.length - 1, 0), model.reach_max_extra_chains);
  return { growthPct, growthMult, maturityMult, reachMult, age };
}

/** Conditional value under a fitted curve: what a launch would be worth if it happened. */
export function conditionalValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  curve: SizeCurve,
  offsets: Map<string, { comps: number; medianResidual: number; offset: number }>,
): { value: number; curveValue: number; offsetDex: number; comps: number; adj: ReturnType<typeof adjustments> } {
  const entry = offsets.get(protocol.category ?? 'Uncategorised');
  const offsetDex = entry === undefined ? 0 : entry.offset;
  const curveValue = 10 ** (curve.intercept + curve.slope * Math.log10(Math.max(protocol.tvl_usd, 1)) + offsetDex);
  const adj = adjustments(protocol, asOf, model);
  const value = Math.max(1, Math.round(curveValue * adj.growthMult * adj.maturityMult * adj.reachMult));
  return { value, curveValue, offsetDex, comps: entry === undefined ? 0 : entry.comps, adj };
}

/**
 * Five held-out folds over the comps: each fold's curve and flat multiples are fitted on the other
 * four, then asked to price comps they never saw. The dashboard prints both models' numbers.
 */
export function validateValue(snapshot: Snapshot, model: ModelConstants = MODEL): ValueValidation {
  const comps = compsOf(snapshot);
  const curveRatios: number[] = [];
  const flatRatios: number[] = [];
  const foldScores: ValueFold[] = [];
  const score = (ratios: number[]) => ({
    medianRatio: round4(median(ratios)),
    medianLogError: round4(median(ratios.map((r) => Math.abs(Math.log10(r))))),
    within3x: round4(ratios.filter((r) => r > 1 / 3 && r < 3).length / ratios.length),
  });
  for (let fold = 0; fold < 5; fold++) {
    const train = comps.filter((p) => foldOf(p.slug) !== fold);
    const test = comps.filter((p) => foldOf(p.slug) === fold);
    const { curve, offsets } = fitCurve(train, model.shrink_weight, snapshot.as_of, model);
    const flat = fitFlatMultiples(train, model.shrink_weight);
    const foldRatios: number[] = [];
    for (const p of test) {
      const ratio = conditionalValue(p, snapshot.as_of, model, curve, offsets).value / p.mcap_usd!;
      curveRatios.push(ratio);
      foldRatios.push(ratio);
      const adj = adjustments(p, snapshot.as_of, model);
      const multiple = flat.byCategory.get(p.category ?? 'Uncategorised') ?? flat.global;
      flatRatios.push((p.tvl_usd * multiple * adj.growthMult * adj.maturityMult * adj.reachMult) / p.mcap_usd!);
    }
    const s = score(foldRatios);
    foldScores.push({
      fold: fold + 1,
      comps: test.length,
      median_ratio: s.medianRatio,
      median_log_error: s.medianLogError,
      within_3x: s.within3x,
    });
  }
  const c = score(curveRatios);
  const f = score(flatRatios);
  return {
    comps: comps.length,
    folds: 5,
    median_ratio: c.medianRatio,
    median_log_error: c.medianLogError,
    within_3x: c.within3x,
    flat_median_ratio: f.medianRatio,
    flat_median_log_error: f.medianLogError,
    flat_within_3x: f.within3x,
    fold_scores: foldScores,
  };
}

// ---------------------------------------------------------------- the odds model

/** The odds features, in weight order: size, age, reach, growth and the category's token rate. */
export const ODDS_FEATURES = [
  'base rate',
  'TVL size',
  'size bend',
  'age',
  'log age',
  'age unreported',
  'chain reach',
  '7d growth',
  'growth unreported',
  'category token rate',
  'category x size',
];

/**
 * Each category's token rate among the peers, shrunk toward the peer base rate by `shrink` peers
 * of base rate blended in. Twenty tested better held-out than five (AUC and Brier both), and the
 * gain held across alternative fold splits: at five, a category with a handful of peers could
 * claim a near-certain or near-impossible rate the held-out peers did not back up.
 */
export function categoryTokenRates(
  peers: SnapshotProtocol[],
  shrink: number = MODEL.token_rate_shrink,
): { rates: Map<string, { peers: number; rate: number }>; baseRate: number } {
  const agg = new Map<string, { peers: number; tokens: number }>();
  let tokens = 0;
  for (const p of peers) {
    const key = p.category ?? 'Uncategorised';
    const entry = agg.get(key) ?? { peers: 0, tokens: 0 };
    entry.peers += 1;
    if (!isPreToken(p)) {
      entry.tokens += 1;
      tokens += 1;
    }
    agg.set(key, entry);
  }
  const baseRate = peers.length > 0 ? tokens / peers.length : 0.5;
  const rates = new Map<string, { peers: number; rate: number }>();
  for (const [category, entry] of agg) {
    rates.set(category, { peers: entry.peers, rate: (entry.tokens + shrink * baseRate) / (entry.peers + shrink) });
  }
  return { rates, baseRate };
}

/** One protocol's odds features. The category rate comes from the training peers, never the row. */
export function oddsFeatures(
  protocol: SnapshotProtocol,
  asOf: string,
  rates: Map<string, { peers: number; rate: number }>,
  baseRate: number,
): number[] {
  const age = ageDays(asOf, protocol.listed_at);
  const lt = Math.log10(Math.max(protocol.tvl_usd, 1)) - 7;
  const ageYears = Math.min(age ?? 300, 1825) / 365;
  const growth = Math.min(100, Math.max(-50, protocol.change_7d ?? 0)) / 50;
  const catTerm = (rates.get(protocol.category ?? 'Uncategorised')?.rate ?? baseRate) * 2 - 1;
  return [
    1,
    lt,
    (lt * lt) / 4,
    ageYears,
    Math.log1p(age ?? 300) / 2,
    age === null ? 1 : 0,
    Math.sqrt(Math.min(protocol.chains.length, 25)) / 2,
    growth,
    protocol.change_7d === null ? 1 : 0,
    catTerm,
    (catTerm * lt) / 2,
  ];
}

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-Math.min(30, Math.max(-30, z))));

/** Ridge logistic regression by fixed-step gradient descent: deterministic, no randomness anywhere. */
export function fitOdds(
  peers: SnapshotProtocol[],
  asOf: string,
  ridge: number,
  tokenRateShrink: number = MODEL.token_rate_shrink,
): { weights: number[]; rates: Map<string, { peers: number; rate: number }>; baseRate: number } {
  const { rates, baseRate } = categoryTokenRates(peers, tokenRateShrink);
  const X = peers.map((p) => oddsFeatures(p, asOf, rates, baseRate));
  const Y = peers.map((p) => (isPreToken(p) ? 0 : 1));
  const w = new Array<number>(ODDS_FEATURES.length).fill(0);
  const lr = 0.3;
  for (let iter = 0; iter < 400; iter++) {
    const grad = new Array<number>(w.length).fill(0);
    for (let i = 0; i < X.length; i++) {
      const x = X[i]!;
      const err = sigmoid(w.reduce((s, wi, j) => s + wi * x[j]!, 0)) - Y[i]!;
      for (let j = 0; j < w.length; j++) grad[j]! += err * x[j]!;
    }
    for (let j = 0; j < w.length; j++) {
      const g = grad[j]! / X.length + (j > 0 ? (ridge / X.length) * w[j]! : 0);
      w[j]! -= lr * g;
    }
  }
  return { weights: w, rates, baseRate };
}

/** One protocol's odds and the terms that produced them, largest push first. */
export function oddsOf(
  protocol: SnapshotProtocol,
  asOf: string,
  weights: number[],
  rates: Map<string, { peers: number; rate: number }>,
  baseRate: number,
): { odds: number; terms: OddsTerm[] } {
  const x = oddsFeatures(protocol, asOf, rates, baseRate);
  const terms = ODDS_FEATURES.map((name, j) => ({ name, contribution: round4(weights[j]! * x[j]!) }));
  const z = weights.reduce((s, wi, j) => s + wi * x[j]!, 0);
  return { odds: sigmoid(z), terms: [...terms].sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)) };
}

/** AUC of scored peers by rank sum: the chance a token peer outscores a pre-token one. */
function aucOf(preds: { p: number; y: number }[]): number {
  const positives = preds.filter((d) => d.y === 1).length;
  const negatives = preds.length - positives;
  if (positives === 0 || negatives === 0) return 0.5;
  const ranked = [...preds].sort((a, b) => a.p - b.p);
  let rankSum = 0;
  ranked.forEach((d, i) => {
    if (d.y === 1) rankSum += i + 1;
  });
  return (rankSum - (positives * (positives + 1)) / 2) / (positives * negatives);
}

/**
 * Five held-out folds over the peers: AUC and Brier of odds fitted without the fold they score,
 * pooled and fold by fold, plus calibration by predicted decile — the held-out predictions sorted
 * into ten equal bins, mean predicted odds against the share that actually record a token. A model
 * can rank well (AUC) while its probabilities run hot or cold; the deciles are where that shows.
 */
export function validateOdds(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { auc: number; brier: number; brierBase: number; foldWeights: number[][]; foldScores: OddsFold[]; calibration: OddsCalibrationBin[] } {
  const peers = peersOf(snapshot);
  const preds: { p: number; y: number }[] = [];
  const foldWeights: number[][] = [];
  const foldScores: OddsFold[] = [];
  for (let fold = 0; fold < 5; fold++) {
    const train = peers.filter((p) => foldOf(p.slug) !== fold);
    const test = peers.filter((p) => foldOf(p.slug) === fold);
    const fit = fitOdds(train, snapshot.as_of, model.odds_ridge, model.token_rate_shrink);
    foldWeights.push(fit.weights);
    const foldPreds = test.map((p) => ({
      p: oddsOf(p, snapshot.as_of, fit.weights, fit.rates, fit.baseRate).odds,
      y: isPreToken(p) ? 0 : 1,
    }));
    preds.push(...foldPreds);
    foldScores.push({
      fold: fold + 1,
      peers: foldPreds.length,
      positives: foldPreds.filter((d) => d.y === 1).length,
      auc: round4(aucOf(foldPreds)),
      brier: round4(foldPreds.reduce((s, d) => s + (d.p - d.y) ** 2, 0) / foldPreds.length),
    });
  }
  const positives = preds.filter((d) => d.y === 1).length;
  const baseRate = positives / preds.length;
  const brier = preds.reduce((s, d) => s + (d.p - d.y) ** 2, 0) / preds.length;
  const brierBase = preds.reduce((s, d) => s + (baseRate - d.y) ** 2, 0) / preds.length;
  const sorted = [...preds].sort((a, b) => a.p - b.p);
  const calibration: OddsCalibrationBin[] = [];
  for (let decile = 0; decile < 10; decile++) {
    const bin = sorted.filter((_, i) => Math.floor((i * 10) / sorted.length) === decile);
    if (bin.length === 0) continue;
    calibration.push({
      decile: decile + 1,
      peers: bin.length,
      predicted: round4(bin.reduce((s, d) => s + d.p, 0) / bin.length),
      observed: round4(bin.reduce((s, d) => s + d.y, 0) / bin.length),
    });
  }
  return { auc: round4(aucOf(preds)), brier: round4(brier), brierBase: round4(brierBase), foldWeights, foldScores, calibration };
}

// ---------------------------------------------------------------- farm plans

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** A rough gas budget for one transaction on a chain, in dollars: the figure the plan quotes. */
function gasFor(chain: string): number {
  if (chain === 'Ethereum') return 4;
  if (chain === 'Solana') return 0.05;
  if (chain === 'Bitcoin') return 1.5;
  return 0.4;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 500;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 250_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category playbook: the core position and the second action that points systems usually count. */
function playbook(p: SnapshotProtocol, capital: number, chain: string): { core: string; second: string; weekly: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return {
      core: `Supply $${capital} of USDC as collateral to ${name} on ${chain}.`,
      second: `Borrow about $${Math.round(capital * 0.4)} of USDC against the position and re-supply it once, so both the supply and the borrow side of ${name} record your wallet.`,
      weekly: 'Repay and re-borrow a small amount, or top the collateral up by $10.',
    };
  if (c.includes('dex') || c.includes('leveraged farm'))
    return {
      core: `Provide $${capital} split evenly between ETH and USDC to ${name}'s busiest pool on ${chain}.`,
      second: `Make two swaps of about $${Math.round(capital * 0.2)} each through ${name}'s own interface, so the wallet carries trade volume as well as liquidity.`,
      weekly: 'Rebalance the position once, or add $10 of liquidity.',
    };
  if (c.includes('curator') || c.includes('allocator') || c.includes('liquidity manager'))
    return {
      core: `Deposit $${capital} of USDC into a ${name} vault on ${chain} and keep the vault shares in the wallet.`,
      second: `Split a second $${Math.round(capital * 0.5)} across a second ${name} vault on another chain it curates, if it lists one, so the wallet is active in two of its markets.`,
      weekly: 'Move $10 between vaults, or claim and re-deposit any rewards shown.',
    };
  if (c.includes('rwa'))
    return {
      core: `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it in the wallet.`,
      second: `Use the minted asset where ${name} lists it as accepted (a lending market or a second vault) with about $${Math.round(capital * 0.3)}, so the wallet shows both a mint and a use.`,
      weekly: 'Mint or redeem a token amount of $10 to keep the wallet current.',
    };
  if (c.includes('basis') || c.includes('cede') || c.includes('yield'))
    return {
      core: `Deposit $${capital} of USDC into ${name}'s main strategy on ${chain} and keep the receipt token.`,
      second: `Stake the receipt token in ${name}'s staking or points contract if it offers one, which is the step most farmers skip.`,
      weekly: 'Add $10 to the position, or claim and restake any points shown.',
    };
  if (c.includes('derivative') || c.includes('perpetual'))
    return {
      core: `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position (long and short the same size).`,
      second: `Close and reopen the hedge once a week so the wallet builds trade count without directional risk.`,
      weekly: 'Trade about $50 of volume in one hedged pair.',
    };
  if (c.includes('insurance'))
    return {
      core: `Buy $${capital} of cover from ${name} on ${chain} for a protocol you actually use, and keep the policy NFT.`,
      second: `Stake $${Math.round(capital * 0.5)} into ${name}'s capital pool as well, so the wallet appears on both the buyer and the underwriter side.`,
      weekly: 'Renew or extend the cover once before it lapses.',
    };
  if (c.includes('staking') || c.includes('restak'))
    return {
      core: `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt token.`,
      second: `Restake or delegate the receipt where ${name} offers it, rather than leaving it idle in the wallet.`,
      weekly: 'Claim rewards and restake them once.',
    };
  if (c.includes('chain') || c.includes('payment'))
    return {
      core: `Bridge $${capital} of USDC to ${chain} and hold it in a wallet on ${name}'s network.`,
      second: `Make two small payments or transfers between your own wallets on the network, so the wallet has native activity, not just a bridge-in.`,
      weekly: 'Make one transfer of about $5 on the network.',
    };
  if (c.includes('stable') || c.includes('wrapper'))
    return {
      core: `Mint $${capital} of ${name}'s stable asset on ${chain} from USDC and hold it.`,
      second: `Deposit about $${Math.round(capital * 0.4)} of the minted asset into a market that accepts it, so the wallet shows the asset in use.`,
      weekly: 'Mint or redeem about $10 to keep the position current.',
    };
  return {
    core: `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`,
    second: `Repeat the deposit with a second $${Math.round(capital * 0.5)} after the first week, so the wallet's activity spans more than one snapshot.`,
    weekly: 'Make one deposit, withdrawal or claim of about $10.',
  };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** A protocol's farm plan: seven steps with a cost and a time each, plus the plan's totals. */
export function farmPlan(p: SnapshotProtocol, age: number | null): { steps: FarmStep[]; capital: number; fees: number; weeks: number } {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const gasText = gas < 0.1 ? 'under $0.10' : gas < 1 ? 'about $0.40' : `about $${gas.toFixed(gas % 1 === 0 ? 0 : 2)}`;
  const play = playbook(p, capital, chain);
  const weeks = Math.max(4, Math.round(hold / 7));
  const fees = Math.round((gas * (4 + weeks) + weeks * gas) * 100) / 100;
  const steps: FarmStep[] = [
    {
      text: `Set up a fresh wallet for ${p.name} alone, fund it from an exchange (never from a wallet you farm other protocols with), and keep the seed phrase offline.`,
      cost: `${gasText} of gas for the first funding transaction`,
      time: '10 minutes',
    },
    {
      text: play.core,
      cost: `$${capital} of capital, plus ${gasText} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: play.second,
      cost: `${gasText} of gas, no new capital beyond the amounts named`,
      time: '10 minutes',
    },
    {
      text: `Repeat a small qualifying action every week: ${play.weekly}`,
      cost: `${gasText} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days without emptying it, so the wallet appears in several weekly snapshots of ${p.name}'s TVL rather than one.`,
      cost: `the $${capital} stays in the position for the whole period`,
      time: `${hold} days`,
    },
    {
      text: `Each month, open ${p.name}'s own points or rewards page from the link in its app and screenshot your balance; never follow a claim link from a message or a search ad.`,
      cost: 'nothing to check; never pay a fee to claim',
      time: '5 minutes a month',
    },
    {
      text: `Keep a farm log (wallet, dates, transaction hashes, amounts) and, when you decide to leave, unwind in two withdrawals a week apart so the exit does not read as a one-day farm.`,
      cost: `${gasText} of gas for each withdrawal`,
      time: '10 minutes, twice',
    },
  ];
  return { steps, capital, fees, weeks };
}

/**
 * The farm plan priced. A stated share of the expected value goes to users, split half pro-rata by
 * capital against the protocol's TVL and half as a flat per-wallet tier over the eligible wallets the
 * TVL implies (one per $2,500, bounded) — the two shapes real allocations take. Against that stand
 * the plan's fees and a T-bill hurdle on the capital for the weeks it is locked. The verdict is the
 * sign and size of what is left per hour of effort.
 */
export function pricePlan(
  expectedValue: number,
  tvlUsd: number,
  plan: { capital: number; fees: number; weeks: number },
  model: ModelConstants,
): { rewardEv: number; net: number; netPerHour: number; verdict: 'farm' | 'watch' | 'skip' } {
  const eligibleWallets = Math.min(250_000, Math.max(2_500, Math.round(tvlUsd / model.tvl_per_wallet)));
  const share =
    (1 - model.flat_share) * (plan.capital / Math.max(tvlUsd, plan.capital)) + model.flat_share / eligibleWallets;
  const rewardEv = expectedValue * model.user_share * share;
  const hurdle = plan.capital * model.tbill_rate * (plan.weeks / 52);
  const net = rewardEv - plan.fees - hurdle;
  const hours = 0.6 + (plan.weeks * 10) / 60 + 0.3;
  const netPerHour = net / hours;
  const verdict = net > 0 && netPerHour >= 5 ? 'farm' : net > 0 ? 'watch' : 'skip';
  return { rewardEv: round2(rewardEv), net: round2(net), netPerHour: round2(netPerHour), verdict };
}

/** The protocols the board ranks, by expected value, with ranks 1..n and each rank's span. */
export function buildBoard(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): {
  rows: RadarRow[];
  curve: SizeCurve;
  calibration: CategoryCal[];
  oddsModel: OddsModel;
  valueValidation: ValueValidation;
  accounting: Accounting;
} {
  const comps = compsOf(snapshot);
  const peers = peersOf(snapshot);
  const { curve, offsets } = fitCurve(comps, model.shrink_weight, snapshot.as_of, model);
  const oddsFit = fitOdds(peers, snapshot.as_of, model.odds_ridge, model.token_rate_shrink);
  const oddsCheck = validateOdds(snapshot, model);
  const valueValidation = validateValue(snapshot, model);
  const watch = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter((p) => watch.has(p.slug) || isRankable(p));

  const score = (
    p: SnapshotProtocol,
    c: SizeCurve,
    off: Map<string, { comps: number; medianResidual: number; offset: number }>,
    weights: number[],
  ): number => {
    const { value } = conditionalValue(p, snapshot.as_of, model, c, off);
    const { odds } = oddsOf(p, snapshot.as_of, weights, oddsFit.rates, oddsFit.baseRate);
    return value * odds;
  };

  // Rank spans: the five fold odds models, two shrink strengths and a slope nudge either way.
  const variants: { curve: SizeCurve; offsets: typeof offsets; weights: number[] }[] = [
    ...oddsCheck.foldWeights.map((weights) => ({ curve, offsets, weights })),
    { curve, offsets: fitCurve(comps, 2.5, snapshot.as_of, model).offsets, weights: oddsFit.weights },
    { curve, offsets: fitCurve(comps, 10, snapshot.as_of, model).offsets, weights: oddsFit.weights },
    { curve: { intercept: curve.intercept, slope: curve.slope + 0.04, recenter_dex: curve.recenter_dex }, offsets, weights: oddsFit.weights },
    { curve: { intercept: curve.intercept, slope: curve.slope - 0.04, recenter_dex: curve.recenter_dex }, offsets, weights: oddsFit.weights },
  ];
  const variantRanks = variants.map((v) => {
    const order = chosen
      .map((p) => ({ slug: p.slug, ev: score(p, v.curve, v.offsets, v.weights) }))
      .sort((a, b) => b.ev - a.ev || (a.slug < b.slug ? -1 : 1));
    return new Map(order.map((d, i) => [d.slug, i + 1]));
  });

  const scored = chosen.map((p) => {
    const cond = conditionalValue(p, snapshot.as_of, model, curve, offsets);
    const { odds, terms } = oddsOf(p, snapshot.as_of, oddsFit.weights, oddsFit.rates, oddsFit.baseRate);
    const expected = Math.max(1, Math.round(cond.value * odds));
    const plan = farmPlan(p, cond.adj.age);
    const priced = pricePlan(expected, p.tvl_usd, plan, model);
    const ranks = variantRanks.map((m) => m.get(p.slug)!);
    return { p, cond, odds, terms, expected, plan, priced, rankLow: Math.min(...ranks), rankHigh: Math.max(...ranks) };
  });
  scored.sort((a, b) => b.expected - a.expected || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const rows = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    watchlist: watch.has(s.p.slug),
    age_days: s.cond.adj.age,
    conditional_value_usd: s.cond.value,
    odds: round4(s.odds),
    implied_value_usd: s.expected,
    rank_low: Math.min(s.rankLow, i + 1),
    rank_high: Math.max(s.rankHigh, i + 1),
    model: {
      category_offset_dex: round4(s.cond.offsetDex),
      category_comps: s.cond.comps,
      curve_value_usd: Math.round(s.cond.curveValue),
      growth_pct: round2(s.cond.adj.growthPct),
      growth_multiplier: round4(s.cond.adj.growthMult),
      maturity_multiplier: round4(s.cond.adj.maturityMult),
      reach_multiplier: round4(s.cond.adj.reachMult),
      age_days: s.cond.adj.age,
      odds_terms: s.terms,
    },
    plan_capital_usd: s.plan.capital,
    plan_fees_usd: s.plan.fees,
    plan_weeks: s.plan.weeks,
    reward_ev_usd: s.priced.rewardEv,
    verdict_net_usd: s.priced.net,
    verdict_net_per_hour: s.priced.netPerHour,
    verdict: s.priced.verdict,
    farm_steps: s.plan.steps.map(stepText),
    steps: s.plan.steps,
  }));

  const categories = new Set<string>([...offsets.keys(), ...oddsFit.rates.keys()]);
  const calibration: CategoryCal[] = [...categories]
    .map((category) => {
      const off = offsets.get(category);
      const rate = oddsFit.rates.get(category);
      const offsetDex = off === undefined ? 0 : off.offset;
      return {
        category,
        comps: off === undefined ? 0 : off.comps,
        median_residual_dex: off === undefined ? null : round4(off.medianResidual),
        offset_dex: round4(offsetDex),
        multiple_at_100m: round4(10 ** (curve.intercept + curve.slope * 8 + offsetDex) / 1e8),
        token_rate: round4(rate === undefined ? oddsFit.baseRate : rate.rate),
        peers: rate === undefined ? 0 : rate.peers,
      };
    })
    .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));

  const live = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const accounting: Accounting = {
    scanned: snapshot.protocols.length,
    ranked: rows.length,
    watchlist: rows.filter((r) => r.watchlist).length,
    early: rows.filter((r) => !r.watchlist).length,
    live,
    excluded_products: snapshot.protocols.length - rows.length - live,
    comps: comps.length,
    peers: peers.length,
  };
  const oddsModel: OddsModel = {
    weights: oddsFit.weights.map(round4),
    feature_names: ODDS_FEATURES,
    peers: peers.length,
    positives: peers.filter((p) => !isPreToken(p)).length,
    base_rate: round4(oddsFit.baseRate),
    auc: oddsCheck.auc,
    brier: oddsCheck.brier,
    brier_base: oddsCheck.brierBase,
    fold_scores: oddsCheck.foldScores,
    calibration: oddsCheck.calibration,
  };
  return {
    rows,
    curve: { intercept: round4(curve.intercept), slope: round4(curve.slope), recenter_dex: round4(curve.recenter_dex) },
    calibration,
    oddsModel,
    valueValidation,
    accounting,
  };
}

/** The live-token protocols, by market cap, for the dashboard's Live view: the calibration set. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const built = buildBoard(snapshot, model);
  const { rows } = built;
  const live = liveRows(snapshot);
  const board: BoardRow[] = rows.map(({ steps, ...rest }) => rest);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    curve: built.curve,
    calibration: built.calibration,
    value_validation: built.valueValidation,
    odds_model: built.oddsModel,
    accounting: built.accounting,
    comps_size: built.accounting.comps,
    scanned_size: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: rows.length,
    early_size: rows.filter((r) => !r.watchlist).length,
    live_size: live.length,
    rows,
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'a slug appears twice on the board';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
