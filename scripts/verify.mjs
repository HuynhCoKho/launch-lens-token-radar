import assert from 'node:assert/strict';
import { readFileSync, readdirSync, lstatSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { buildDossier } from '../vendor/makefun-board.ts';

const out = resolve(process.argv[2] ?? 'out');
const snapshot = JSON.parse(readFileSync(resolve(process.argv[3] ?? 'token-radar-01-kit/input/snapshot.json'), 'utf8'));
const boardBytes = readFileSync(join(out, 'board.json'));
assert.ok(boardBytes.length <= 8 * 1024 * 1024, 'board <=8 MiB');
const board = JSON.parse(boardBytes).rows;
assert.ok(board.length >= 100 && board.length <= 4000, '100–4000 rows');
const universe = new Map(snapshot.protocols.map(p => [p.slug, p]));
const slugs = new Set(), ranks = new Set();
for (const r of board) {
  assert.ok(universe.has(r.slug), `known protocol ${r.slug}`);
  assert.ok(!slugs.has(r.slug) && /^\S{1,128}$/.test(r.slug), 'unique safe slug');
  slugs.add(r.slug);
  assert.ok(typeof r.name === 'string' && r.name.trim(), 'protocol name');
  assert.ok(Number.isInteger(r.rank) && r.rank > 0 && r.rank <= board.length && !ranks.has(r.rank), 'rank permutation');
  ranks.add(r.rank);
  assert.ok(Number.isInteger(r.implied_value_usd) && r.implied_value_usd > 0 && r.implied_value_usd <= 1e14, 'integer implied USD');
  assert.ok(Array.isArray(r.farm_steps) && r.farm_steps.length >= 3 && r.farm_steps.length <= 12, '3–12 farm steps');
  assert.ok(r.farm_steps.every(s => typeof s === 'string' && s.trim().length >= 20 && s.trim().length <= 600), 'farm step lengths');
  const p = universe.get(r.slug);
  assert.equal(r.tvl_usd, p.tvl_usd, 'TVL from snapshot');
  assert.equal(r.change_7d, p.change_7d, 'growth from snapshot');
}
const ranked = [...board].sort((a,b) => a.rank-b.rank);
assert.ok(ranked.every((r,i) => !i || ranked[i-1].implied_value_usd >= r.implied_value_usd), 'values nonincreasing by rank');
assert.ok(new Set(board.map(r => r.implied_value_usd)).size > 1, 'nontrivial ranking');
assert.ok(snapshot.watchlist.every(s => slugs.has(s)), 'full watchlist coverage');
function files(path, prefix = '') {
  return readdirSync(path).sort().flatMap(name => {
    assert.match(name, /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/, 'safe output asset name');
    const p = join(path,name), stat = lstatSync(p);
    assert.ok(!stat.isSymbolicLink(), 'no asset symlinks');
    return stat.isDirectory() ? files(p,prefix+name+'/') : [{name:prefix+name,path:p,bytes:stat.size}];
  });
}
const dashboard = files(join(out, 'dashboard'));
assert.ok(dashboard.some(f=>f.name==='index.html') && dashboard.some(f=>f.name.endsWith('.css')) && dashboard.some(f=>f.name.endsWith('.js')), 'HTML, CSS and JS present');
assert.ok(dashboard.length <= 400 && dashboard.reduce((s,f)=>s+f.bytes,0)<=4194304, 'dashboard file/byte caps');
for (const f of dashboard) {
  const source = readFileSync(f.path,'utf8');
  if (f.name.endsWith('.css')) assert.ok(!/https?:\/\//i.test(source), 'offline CSS');
  if (f.name.endsWith('.html')) assert.ok(!/\w+\s*=\s*["'][^"']*https?:\/\//i.test(source), 'offline HTML attributes');
  if (f.name.endsWith('.js')) assert.ok(!/(?:import\s*(?:\(|[^;]*?from\s*)|require\s*\()\s*["']https?:\/\//i.test(source), 'offline JS imports');
}
const images = files(join(out,'screenshots'));
assert.ok(images.length>=3 && images.length<=4 && images.every(f=>f.bytes<=524288), 'screenshot count/bytes');
function imageSize(bytes) {
  if (bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
  assert.equal(bytes.readUInt16BE(0),0xffd8,'PNG or JPEG screenshot');
  for (let at=2;at+8<bytes.length;) {
    assert.equal(bytes[at],255,'JPEG marker');
    const marker=bytes[at+1];
    if (marker===255) { at++; continue; }
    const length=bytes.readUInt16BE(at+2);
    if ([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)) return [bytes.readUInt16BE(at+7),bytes.readUInt16BE(at+5)];
    assert.ok(length>=2,'valid JPEG segment');
    at+=length+2;
  }
  throw new Error('Image dimensions unavailable');
}
for (const f of images) {
  const dimensions=imageSize(readFileSync(f.path));
  assert.ok(Math.max(...dimensions)<=1440 && Math.min(...dimensions)>=800, `screenshot dimensions: ${f.name}`);
  f.dimensions=dimensions;
}
const dossier = readFileSync(join(out,'dossier.json'));
assert.ok(dossier.equals(Buffer.from(buildDossier(out,{text_max_bytes:65536}))), 'canonical dossier byte match');
assert.ok(dossier.length<=1572864, 'dossier <=1.5 MiB');
const document = JSON.parse(dossier);
assert.ok(!document.text.includes('lines not shown') && !document.text.includes('whole files omitted'), 'dashboard source available to judge');
console.log(JSON.stringify({status:'PASS',snapshot_as_of:snapshot.as_of,protocols:snapshot.protocols.length,ranked:board.length,watchlist_coverage:`${snapshot.watchlist.length}/${snapshot.watchlist.length}`,dashboard_bytes:dashboard.reduce((s,f)=>s+f.bytes,0),images:images.map(({name,bytes,dimensions})=>({name,bytes,dimensions})),dossier_bytes:dossier.length,board_sha256:createHash('sha256').update(boardBytes).digest('hex')},null,2));
