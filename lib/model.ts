/** Launch Lens: deterministic snapshot analysis. No API calls, current clock or wallet access. */
export interface Protocol {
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
  protocols: Protocol[];
  watchlist: string[];
}

export interface PlanStep {
  title: string;
  action: string;
  cost: string;
  time: string;
  stop: string;
}

export interface Valuation {
  peer_multiple: number;
  peer_n: number;
  peer_scope: string;
  growth_multiplier: number;
  maturity_multiplier: number;
  clipped_growth: number;
  confidence: string;
}

export interface BoardRow extends Protocol {
  rank: number;
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  low_value_usd: number;
  high_value_usd: number;
  valuation: Valuation;
  plan: PlanStep[];
  farm_steps: string[];
  risks: string[];
}

export interface PeerCohort {
  category: string;
  n: number;
  median_multiple: number;
  shrunk_multiple: number;
  weight: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  rows: BoardRow[];
  live: Protocol[];
  excluded: (Protocol & { reason: string })[];
  calibration: {
    version: string;
    formula: string;
    global_multiple: number;
    peers: PeerCohort[];
    caveats: string[];
  };
  stats: { protocols: number; watchlist: number; ranked: number; early: number; live: number; excluded: number };
}

const DAY = 86_400_000;
const VALUE_CAP = 100_000_000_000_000;
const textOrder = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
const clamp = (value: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, value));
const dollars = (value: number): number => Math.max(1, Math.min(VALUE_CAP, Math.round(value)));
const categoryOf = (p: Protocol): string => p.category ?? 'Unclassified';

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** Validate external data rather than silently turning corrupt financial inputs into zero. */
export function parseSnapshot(raw: string): Snapshot {
  const s = JSON.parse(raw);
  if (!s || typeof s !== 'object' || !validDate(s.as_of)) throw new Error('Invalid snapshot as_of date');
  if (typeof s.source !== 'string' || !s.source.trim()) throw new Error('Missing snapshot source');
  if (!Number.isSafeInteger(s.floor_usd) || s.floor_usd <= 0) throw new Error('Invalid snapshot floor_usd');
  if (!Array.isArray(s.protocols) || !s.protocols.length || s.protocols.length > 100_000) throw new Error('Invalid protocols array');
  if (!Array.isArray(s.watchlist)) throw new Error('Invalid watchlist array');
  const seen = new Set<string>();
  for (const p of s.protocols) {
    if (!p || typeof p.slug !== 'string' || !/^\S{1,128}$/.test(p.slug)) throw new Error('Invalid protocol slug');
    if (seen.has(p.slug)) throw new Error(`Duplicate protocol slug: ${p.slug}`);
    seen.add(p.slug);
    if (typeof p.name !== 'string' || !p.name.trim()) throw new Error(`Invalid name: ${p.slug}`);
    if (!Number.isSafeInteger(p.tvl_usd) || p.tvl_usd <= 0) throw new Error(`Invalid tvl_usd: ${p.slug}`);
    if (p.change_7d !== null && (typeof p.change_7d !== 'number' || !Number.isFinite(p.change_7d))) throw new Error(`Invalid change_7d: ${p.slug}`);
    // The sealed input itself has a -1 market-cap sentinel. Preserve it as recorded;
    // nonpositive caps identify a token record but are not usable valuation peers.
    if (p.mcap_usd !== null && !Number.isSafeInteger(p.mcap_usd)) throw new Error(`Invalid mcap_usd: ${p.slug}`);
    if (!Array.isArray(p.chains) || !p.chains.every((c: unknown) => typeof c === 'string' && c.trim())) throw new Error(`Invalid chains: ${p.slug}`);
    for (const field of ['category', 'gecko_id', 'symbol']) {
      if (p[field] !== null && (typeof p[field] !== 'string' || !p[field].trim())) throw new Error(`Invalid ${field}: ${p.slug}`);
    }
    if (p.listed_at !== null && !validDate(p.listed_at)) throw new Error(`Invalid listed_at date: ${p.slug}`);
  }
  const watch = new Set<string>();
  for (const slug of s.watchlist) {
    if (typeof slug !== 'string' || !seen.has(slug) || watch.has(slug)) throw new Error('Invalid or duplicate watchlist reference');
    watch.add(slug);
  }
  return s as Snapshot;
}

function tokenRecorded(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null || p.mcap_usd !== null;
}

/** A conservative screen; the snapshot does not supply parentProtocol outside its watchlist. */
function exclusionReason(p: Protocol): string | null {
  if (p.category && /bridge|liquid staking|liquid restaking|restaked btc|staking pool|stablecoin wrapper|^cex$/i.test(p.category)) {
    return 'Wrapped, staking, bridge or exchange product category; no independent launch assumed.';
  }
  if (/\b(wrapped|staked|staking|bridged)\b/i.test(p.name)) return 'Name suggests a derivative of an existing asset.';
  if (/\s(?:[Vv]\d+(?:\.\d+)?|\d+\.\d+)$/.test(p.name)) return 'Versioned product; an independent protocol token is not assumed.';
  if (/^(?:Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i.test(p.name)) return 'Exchange-branded product; an independent protocol token is not assumed.';
  return null;
}

function trackingAge(asOf: string, listedAt: string | null): number | null {
  return listedAt === null ? null : Math.max(0, Math.floor((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${listedAt}T00:00:00Z`)) / DAY));
}

function median(values: number[]): number {
  const a = [...values].sort((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid]! : (a[mid - 1]! + a[mid]!) / 2;
}

function calibrate(protocols: Protocol[]): RadarData['calibration'] {
  const peers = protocols.filter((p) => tokenRecorded(p) && (p.mcap_usd ?? 0) > 0 && exclusionReason(p) === null);
  const ratios = peers.map((p) => clamp(p.mcap_usd! / p.tvl_usd, 0.02, 5));
  const global = ratios.length ? median(ratios) : 0.25;
  const groups = new Map<string, number[]>();
  for (const p of peers) {
    const key = categoryOf(p);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(clamp(p.mcap_usd! / p.tvl_usd, 0.02, 5));
  }
  const cohorts = [...groups].sort(([a], [b]) => textOrder(a, b)).map(([category, values]) => {
    const weight = values.length / (values.length + 5);
    const m = median(values);
    return { category, n: values.length, median_multiple: m, shrunk_multiple: weight * m + (1 - weight) * global, weight };
  });
  return {
    version: 'launch-lens-1.0',
    formula: 'TVL × shrunk peer MCap/TVL × (1 + 0.35 × clamp(7d%, -60, 120)/100) × (0.65 + 0.35 × min(tracking days, 730)/730)',
    global_multiple: global,
    peers: cohorts,
    caveats: [
      'A hypothetical market-cap proxy in USD, not token price, FDV, expected return or a launch forecast. No supply or allocation is assumed.',
      `Peer ratios are clipped to 0.02–5.00×; ${peers.length} token-recorded peers with positive market cap survive the product screen. ${ratios.length ? 'Global anchor is their median.' : 'No usable peers: the disclosed fallback anchor is 0.25×.'}`,
      'Category medians shrink toward the global median with weight n/(n+5). Sparse categories rely more on the global anchor. Missing, zero and negative market caps never enter calibration.',
      'Missing 7d change uses 0%; missing tracking age uses 365 days. listed_at is the day tracking began, not the launch date or proof of time without a token.',
      'The low/base/high cases are fixed 0.55×/1.00×/1.65× sensitivity cases, not confidence intervals or estimated probabilities.',
      'No token recorded is not proof of no token. The 40 supplied watchlist members are included; outside it, parentProtocol is unavailable and product screening is approximate.',
      'Farm plans are conditional research checklists. Capital and fee caps are planning examples, not live quotes; actions, assets, access, rewards and eligibility require independent verification.',
    ],
  };
}

/** Category playbooks are deliberately conditional: the snapshot contains no product documentation. */
function activity(p: Protocol): { title: string; action: string; risk: string } {
  const category = p.category ?? '';
  if (/lending|collateral markets/i.test(category)) return {
    title: 'Test supply, then redemption',
    action: `If ${p.name}'s verified app permits it, supply $25–$100 of an asset you already hold to one documented lending market; keep borrowing disabled and test a small redemption.`,
    risk: 'Lending adds bad-debt, oracle, utilization and withdrawal-liquidity risk; do not borrow to farm.',
  };
  if (/dex|liquidity manager/i.test(category)) return {
    title: 'Test a small swap',
    action: `If ${p.name}'s verified app offers a suitable market, quote one $10–$25 swap between assets you already need; inspect minimum output and avoid wash trades or an unneeded LP position.`,
    risk: 'Swaps incur spread, MEV and slippage; LP positions add impermanent loss and should not be opened solely for hypothetical rewards.',
  };
  if (/derivative|prediction|basis trading/i.test(category)) return {
    title: 'Use a documented sandbox',
    action: `Look for ${p.name}'s official sandbox and place a practice order there if offered; otherwise study fees, funding and settlement without opening a leveraged real-money position.`,
    risk: 'Derivatives and prediction products can liquidate or settle at zero; points never justify leverage or turnover.',
  };
  if (/^cdp|dual-token stablecoin/i.test(category)) return {
    title: 'Check mint and redemption paths',
    action: `If ${p.name} documents a sandbox, rehearse a mint/redemption there; otherwise inspect collateral ratios, liquidation rules and redemption queues before considering any funded activity.`,
    risk: 'Minting debt introduces liquidation and depeg risk; no collateral, price oracle or redemption mechanism is verified by this snapshot.',
  };
  if (/risk curator|onchain capital allocator/i.test(category)) return {
    title: 'Inspect one curated vault',
    action: `Choose one ${p.name} strategy only after verifying its underlying markets, caps and withdrawal queue; if access is open and risks fit, test $25–$100 plus a small withdrawal, without looping deposits.`,
    risk: 'Curator and allocator TVL may include money already counted in underlying protocols; manager, strategy and nested exposure can compound.',
  };
  if (/rwa|otc|uncollateralized|insurance|card issuer|cedefi/i.test(category)) return {
    title: 'Check access before funding',
    action: `Read ${p.name}'s official eligibility, custody and redemption terms; verify jurisdiction and any minimum ticket. Remain research-only if access, counterparty terms or required identity checks are unsuitable.`,
    risk: 'RWA, credit and custodial products add counterparty, eligibility, legal and settlement risk; never submit identity documents to an unverified portal.',
  };
  if (/^chain$/i.test(category)) return {
    title: 'Try a documented test network',
    action: `If ${p.name} operates an official test network and faucet, test one transfer and inspect its receipt; otherwise use a verified existing network only for a transfer you already need, without bridging solely for points.`,
    risk: 'Network, bridge and faucet impersonation risks are separate; a chain entry does not establish token issuance or an incentive campaign.',
  };
  if (/yield|farm|indexes|restaking/i.test(category)) return {
    title: 'Trace the strategy before depositing',
    action: `Inspect ${p.name}'s underlying asset, strategy, lock and exit rules; only if the verified product fits an existing need, test $25–$100 and a small withdrawal before considering a longer holding period.`,
    risk: 'Yield can be variable, subsidized or offset by loss; nested vaults, locks and strategy changes can prevent a timely exit.',
  };
  return {
    title: 'Research a documented user action',
    action: `Read ${p.name}'s official product documentation and identify one genuine user action; rehearse in a sandbox if documented. Stay research-only until supported assets, access and a safe exit are verified.`,
    risk: 'The category does not establish a usable or eligible product; missing evidence is a reason to wait, not to invent an activity.',
  };
}

function farmPlan(p: Protocol): PlanStep[] {
  const chain = [...p.chains].sort(textOrder)[0];
  const task = activity(p);
  return [
    {
      title: 'Verify identity and incentives',
      action: `For ${p.name}, independently locate the official site and docs, check whether a token or incentive campaign now exists, and record the verified contract or app identity. No campaign is established by the snapshot.`,
      cost: '$0 capital; $0 fees for research', time: '15–20 min once',
      stop: 'Stop on mismatched contracts, seed-phrase requests, unclear eligibility or unverified links.',
    },
    {
      title: 'Select a route and a hard budget',
      action: chain
        ? `The snapshot lists ${chain}; verify that ${p.name}'s current app and your intended asset are supported there. Prefer assets already on that chain and reserve enough native gas to exit.`
        : `The snapshot lists no chain for ${p.name}; identify a documented supported route before connecting any wallet. Remain research-only while that is unknown.`,
      cost: 'Illustrative cap: $100 risk capital, $5 total fees per session; no quote is assumed',
      time: '10 min before any transaction',
      stop: 'Skip the route if access is restricted, the fee quote breaks the cap or an extra bridge adds unwanted risk.',
    },
    {
      title: task.title, action: task.action,
      cost: /sandbox|research-only/.test(task.action) ? '$0 capital and fees for research/testnet; do not buy access' : 'Example risk capital $25–$100 (swap $10–$25); fees within the $5 session cap',
      time: '10–20 min once; no repeated-volume target',
      stop: 'Do not proceed if the action is unavailable, the displayed risk is unclear or safe withdrawal cannot be verified.',
    },
    {
      title: 'Keep a small research journal',
      action: `For ${p.name}, record any genuine transaction receipt, actual fee and position size; review once after seven days. Keep no unnecessary position or repeated activity merely to manufacture volume.`,
      cost: '$0 extra capital; no recurring-fee commitment', time: '5 min weekly; a 7-day review is not a required hold',
      stop: 'Review sooner for an exploit, depeg, changed terms, withdrawal problems or an exceeded personal loss budget.',
    },
    {
      title: 'Test the exit and reassess',
      action: `If you opened a position in ${p.name}, verify and test its documented withdrawal or redemption, then close it when the original need ends. Revoke unneeded approvals where supported; ignore unsolicited claim links.`,
      cost: 'Return of principal is uncertain; exit fees must fit the reserved budget', time: '10–15 min plus any documented withdrawal queue',
      stop: 'Never pay an unknown claim or unlock fee; a hypothetical airdrop does not justify further deposits.',
    },
  ];
}

export function buildRadar(snapshot: Snapshot): RadarData {
  const calibration = calibrate(snapshot.protocols);
  const cohorts = new Map(calibration.peers.map((p) => [p.category, p]));
  const watchlist = new Set(snapshot.watchlist);
  const rows: BoardRow[] = [];
  const live: Protocol[] = [];
  const excluded: RadarData['excluded'] = [];
  for (const p of snapshot.protocols) {
    // The supplied watchlist is authoritative; its members are never dropped by our extra screen.
    if (!watchlist.has(p.slug) && tokenRecorded(p)) { live.push({ ...p }); continue; }
    const reason = exclusionReason(p);
    if (!watchlist.has(p.slug) && reason !== null) { excluded.push({ ...p, reason }); continue; }
    const cohort = cohorts.get(categoryOf(p));
    const age = trackingAge(snapshot.as_of, p.listed_at);
    const clipped = clamp(p.change_7d ?? 0, -60, 120);
    const growth = 1 + 0.35 * clipped / 100;
    const maturity = 0.65 + 0.35 * Math.min(age ?? 365, 730) / 730;
    const multiple = cohort?.shrunk_multiple ?? calibration.global_multiple;
    const implied = dollars(p.tvl_usd * multiple * growth * maturity);
    const plan = farmPlan(p);
    const risks = [
      'No token is recorded in this snapshot; a token may already exist. No launch, airdrop, reward or eligibility is promised.',
      'TVL is not revenue or equity, and may double-count nested assets. Market-cap comparables do not price token rights or supply.',
      activity(p).risk,
    ];
    if (age === null) risks.push('Tracking age is missing: the model uses a disclosed 365-day assumption.');
    if (p.change_7d === null) risks.push('Seven-day TVL change is missing: the model uses 0%, not evidence of flat activity.');
    if (!cohort || cohort.n < 5) risks.push('Fewer than five same-category peers: the global anchor carries most or all of the multiple.');
    if (!watchlist.has(p.slug)) risks.push('Outside the official watchlist, parentProtocol is unavailable; an undisclosed parent or derivative relationship may remain.');
    rows.push({
      ...p, rank: 0, watchlist: watchlist.has(p.slug), age_days: age,
      implied_value_usd: implied, low_value_usd: dollars(implied * 0.55), high_value_usd: dollars(implied * 1.65),
      valuation: {
        peer_multiple: multiple, peer_n: cohort?.n ?? 0,
        peer_scope: cohort ? `${categoryOf(p)} shrunk to global` : 'Global median fallback',
        growth_multiplier: growth, maturity_multiplier: maturity, clipped_growth: clipped,
        confidence: age === null || p.change_7d === null ? 'Missing inputs' : (cohort?.n ?? 0) < 5 ? 'Sparse peer cohort' : 'More complete inputs',
      },
      plan,
      farm_steps: plan.map((step) => `${step.title}: ${step.action} Budget: ${step.cost}. Time: ${step.time}. Stop: ${step.stop}`),
      risks,
    });
  }
  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || textOrder(a.slug, b.slug));
  rows.forEach((row, i) => { row.rank = i + 1; });
  live.sort((a, b) => (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1) || textOrder(a.slug, b.slug));
  excluded.sort((a, b) => textOrder(a.slug, b.slug));
  return {
    as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd,
    rows, live, excluded, calibration,
    stats: {
      protocols: snapshot.protocols.length, watchlist: snapshot.watchlist.length,
      ranked: rows.length, early: rows.filter((row) => !row.watchlist).length,
      live: live.length, excluded: excluded.length,
    },
  };
}

/** Embed ordinary JSON as data; neutralize HTML script termination and JS line separators. */
export function dataScript(data: RadarData): string {
  const escaped = JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return `window.RADAR_DATA = ${escaped};\n`;
}

/** Mirror the board's public shape and ordering requirements before producing an artifact. */
export function boardIssue(rows: BoardRow[], snapshot: Snapshot): string | null {
  if (!Array.isArray(rows) || rows.length < 100 || rows.length > 4000) return 'Board must contain 100–4000 rows';
  const allowed = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  const ranks = new Set<number>();
  for (const row of rows) {
    if (!allowed.has(row.slug) || !/^\S{1,128}$/.test(row.slug) || seen.has(row.slug)) return `Invalid or duplicate board slug: ${row.slug}`;
    seen.add(row.slug);
    if (typeof row.name !== 'string' || !row.name.trim()) return `Missing board name: ${row.slug}`;
    if (!Number.isSafeInteger(row.rank) || row.rank < 1 || row.rank > rows.length || ranks.has(row.rank)) return `Invalid rank: ${row.slug}`;
    ranks.add(row.rank);
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd < 1 || row.implied_value_usd > VALUE_CAP) return `Invalid value: ${row.slug}`;
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12 || row.farm_steps.some((step) => typeof step !== 'string' || step.trim().length < 20 || step.trim().length > 600)) return `Invalid farm steps: ${row.slug}`;
  }
  if (snapshot.watchlist.some((slug) => !seen.has(slug))) return 'Board is missing a watchlist protocol';
  const ranked = [...rows].sort((a, b) => a.rank - b.rank);
  if (ranked.some((row, i) => i > 0 && row.implied_value_usd > ranked[i - 1]!.implied_value_usd)) return 'Ranks must follow descending implied value';
  if (new Set(rows.map((row) => row.implied_value_usd)).size < 2) return 'The board must rank more than one distinct implied value';
  if (Buffer.byteLength(JSON.stringify({ rows }), 'utf8') > 8 * 1024 * 1024) return 'Board exceeds 8 MiB';
  return null;
}
