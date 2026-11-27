import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const moduleUrl = new URL('../lib/model.ts', import.meta.url);
const model = existsSync(moduleUrl) ? await import(moduleUrl.href) : {};
const implemented = typeof model.buildRadar === 'function';
const fixture = (extra = {}) => ({
  slug: 'candidate', name: 'Candidate', category: 'Lending', chains: ['Example chain'],
  tvl_usd: 100_000_000, change_7d: 0, mcap_usd: null,
  listed_at: '2024-11-14', gecko_id: null, symbol: null, ...extra,
});
const snapshot = (protocols = [fixture()], watchlist: string[] = []) => ({
  as_of: '2026-11-14', source: 'Test fixture, no live financial data',
  floor_usd: 50_000_000, protocols, watchlist,
});

test('the model exposes its four public operations', () => {
  for (const key of ['parseSnapshot', 'buildRadar', 'dataScript', 'boardIssue']) {
    assert.equal(typeof model[key], 'function', `Missing ${key}`);
  }
});

test('any recorded token indicator separates a protocol from candidate values', { skip: !implemented }, () => {
  const protocols = [fixture(), fixture({ slug: 'cap', mcap_usd: 0 }),
    fixture({ slug: 'gecko', gecko_id: 'recorded-token' }), fixture({ slug: 'symbol', symbol: 'REC' })];
  const data = model.buildRadar(snapshot(protocols));
  assert.deepEqual(data.rows.map((p) => p.slug), ['candidate']);
  assert.deepEqual(new Set(data.live.map((p) => p.slug)), new Set(['cap', 'gecko', 'symbol']));
});

test('product and version exclusions are explicit while the official watchlist is covered', { skip: !implemented }, () => {
  const blocked = [
    fixture({ slug: 'bridge', category: 'Bridge' }), fixture({ slug: 'cross-bridge', category: 'Cross Chain Bridge' }),
    fixture({ slug: 'wrapped', name: 'Wrapped Asset' }), fixture({ slug: 'staked', name: 'Staked Asset' }),
    fixture({ slug: 'version', name: 'Product V2' }), fixture({ slug: 'exchange', name: 'Binance Product' }),
  ];
  const data = model.buildRadar(snapshot([fixture(), ...blocked], ['bridge']));
  assert.deepEqual(new Set(data.rows.map((p) => p.slug)), new Set(['candidate', 'bridge']));
  assert.ok(data.excluded.every((p) => p.reason.length > 10));
  assert.equal(data.rows.find((p) => p.slug === 'bridge').watchlist, true);
});

test('peer multiples use a clipped median and category shrinkage, not protocol names', { skip: !implemented }, () => {
  const a = fixture({ slug: 'a', name: 'Arbitrary A' });
  const b = fixture({ slug: 'b', name: 'Arbitrary B' });
  const peers = [1, 2, 100].map((ratio, i) => fixture({
    slug: `peer-${i}`, mcap_usd: ratio * 100_000_000, symbol: `P${i}`,
  }));
  const data = model.buildRadar(snapshot([a, b, ...peers]));
  assert.equal(data.calibration.global_multiple, 2);
  assert.equal(data.rows[0].implied_value_usd, data.rows[1].implied_value_usd);
  assert.equal(data.rows[0].valuation.peer_multiple, 2);
  assert.equal(data.rows[0].valuation.peer_n, 3);
  const foreign = fixture({ slug: 'foreign', category: 'Dexs', symbol: 'FORE', mcap_usd: 10_000_000 });
  const d = model.buildRadar(snapshot([a, peers[0], foreign]));
  const globalMedian = 0.55;
  assert.equal(d.rows[0].valuation.peer_multiple, (1 / 6) * 1 + (5 / 6) * globalMedian);
});

test('growth and tracking age have bounded effects and missing data is disclosed', { skip: !implemented }, () => {
  const data = model.buildRadar(snapshot([
    fixture({ slug: 'null', listed_at: null, change_7d: null }),
    fixture({ slug: 'high', change_7d: 5000 }), fixture({ slug: 'low', change_7d: -5000 }),
    fixture({ slug: 'future', listed_at: '2027-01-01' }),
  ]));
  const by = Object.fromEntries(data.rows.map((p) => [p.slug, p]));
  assert.equal(by.null.age_days, null);
  assert.equal(by.null.valuation.clipped_growth, 0);
  assert.equal(by.null.valuation.maturity_multiplier, 0.825);
  assert.ok(by.null.risks.some((risk) => /tracking|age/i.test(risk)));
  assert.equal(by.high.valuation.growth_multiplier, 1.42);
  assert.equal(by.low.valuation.growth_multiplier, 0.79);
  assert.equal(by.future.age_days, 0);
  for (const row of data.rows) {
    assert.ok(row.low_value_usd <= row.implied_value_usd && row.implied_value_usd <= row.high_value_usd);
    assert.equal(row.low_value_usd, Math.max(1, Math.round(row.implied_value_usd * 0.55)));
    assert.equal(row.high_value_usd, Math.max(1, Math.round(row.implied_value_usd * 1.65)));
  }
});

test('rank assignment and data serialization do not depend on input order', { skip: !implemented }, () => {
  const s = snapshot([fixture({ slug: 'z' }), fixture({ slug: 'a' }), fixture({ slug: 'm', tvl_usd: 500_000_000 })]);
  const data = model.buildRadar(s);
  assert.deepEqual(data.rows.map((p) => p.slug), ['m', 'a', 'z']);
  assert.deepEqual(data.rows.map((p) => p.rank), [1, 2, 3]);
  assert.equal(JSON.stringify(data), JSON.stringify(model.buildRadar({ ...s, protocols: [...s.protocols].reverse() })));
});

test('category plans contain concrete costs, times and stop rules without invented rewards', { skip: !implemented }, () => {
  const categories = ['Lending', 'Dexs', 'Derivatives', 'CDP', 'RWA', 'Risk Curators', 'Chain', 'Other'];
  const data = model.buildRadar(snapshot(categories.map((category, i) => fixture({ slug: `p${i}`, category }))));
  assert.equal(new Set(data.rows.map((p) => p.plan[2].action)).size, categories.length);
  for (const row of data.rows) {
    assert.ok(row.plan.length >= 3 && row.plan.length <= 12);
    assert.equal(row.farm_steps.length, row.plan.length);
    for (const [i, step] of row.plan.entries()) {
      assert.ok(step.cost.length > 5 && step.time.length > 3 && step.stop.length > 10);
      assert.ok(row.farm_steps[i].trim().length >= 20 && row.farm_steps[i].trim().length <= 600);
    }
    assert.ok(row.risks.some((risk) => /airdrop|reward/i.test(risk)));
    assert.ok(row.plan.some((step) => /Example chain/.test(step.action)));
  }
});

test('parseSnapshot rejects duplicate slugs, corrupt dates, invalid TVL and watchlist references', { skip: !implemented }, () => {
  assert.throws(() => model.parseSnapshot(JSON.stringify(snapshot([fixture(), fixture()]))), /duplicate/i);
  assert.throws(() => model.parseSnapshot(JSON.stringify({ ...snapshot(), as_of: '2026-02-30' })), /date|as_of/i);
  assert.throws(() => model.parseSnapshot(JSON.stringify(snapshot([fixture({ tvl_usd: -1 })]))), /tvl/i);
  assert.throws(() => model.parseSnapshot(JSON.stringify(snapshot([fixture()], ['missing']))), /watchlist/i);
  assert.deepEqual(model.parseSnapshot(JSON.stringify(snapshot())), snapshot());
});

test('a negative recorded market cap is preserved as an anomaly but never calibrated as a peer', { skip: !implemented }, () => {
  const s = model.parseSnapshot(JSON.stringify(snapshot([
    fixture(), fixture({ slug: 'negative-cap', mcap_usd: -1, symbol: 'REC' }),
    fixture({ slug: 'positive-cap', mcap_usd: 100_000_000, symbol: 'POS' }),
  ])));
  const data = model.buildRadar(s);
  assert.equal(data.live.find((p) => p.slug === 'negative-cap').mcap_usd, -1);
  assert.equal(data.calibration.global_multiple, 1);
  assert.equal(data.rows[0].valuation.peer_n, 1);
});

test('dataScript preserves content while escaping script termination and line separators', { skip: !implemented }, () => {
  const data = model.buildRadar(snapshot([fixture({ name: '</script><script>bad()</script>\u2028\u2029' })]));
  const source = model.dataScript(data);
  assert.equal(source.includes('</script>'), false);
  assert.equal(source.includes('\u2028'), false);
  const context = vm.createContext({ window: {} });
  vm.runInContext(source, context);
  assert.equal(context.window.RADAR_DATA.rows[0].name, data.rows[0].name);
});

test('the sealed input produces a complete, valid board and all rows have farm plans', { skip: !implemented }, () => {
  const input = new URL('../input/snapshot.json', import.meta.url);
  const kit = new URL('../../token-radar-01-prep-20261127/token-radar-01-kit/input/snapshot.json', import.meta.url);
  const sealed = model.parseSnapshot(readFileSync(existsSync(input) ? input : kit, 'utf8'));
  const data = model.buildRadar(sealed);
  assert.ok(data.rows.length >= 100 && data.rows.length <= 4000);
  assert.equal(data.stats.watchlist, 40);
  assert.equal(data.stats.protocols, 758);
  assert.equal(data.rows.filter((p) => p.watchlist).length, sealed.watchlist.length);
  assert.equal(model.boardIssue(data.rows, sealed), null);
  assert.ok(model.boardIssue(data.rows.slice(1), sealed));
  assert.equal(data.rows.length + data.live.length + data.excluded.length, sealed.protocols.length);
});
