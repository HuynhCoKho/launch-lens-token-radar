import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';
import { assertOutputPath } from './lib/output-path.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const help = `Launch Lens • sealed-snapshot token research
Usage: node main.ts [--input <file|directory>] [--output <directory>] [--preview]
Defaults: --input /input, --output MAKEFUN_OUTPUT_DIR or /output
--preview writes the board and dashboard before screenshots exist; it is not a submission build.
The strict build requires 3–4 actual dashboard screenshots and writes the canonical dossier.
`;

function options(args: string[]): { input: string; output: string; preview: boolean } {
  const result = { input: '/input', output: process.env.MAKEFUN_OUTPUT_DIR || '/output', preview: false };
  for (let i = 0; i < args.length; i++) {
    const value = args[i]!;
    if (value === '--preview') { result.preview = true; continue; }
    const match = /^(--input|--output)(?:=(.*))?$/.exec(value);
    if (!match) throw new Error(`unknown option ${value}; use --help`);
    const next = match[2] ?? args[++i];
    if (!next || next.startsWith('--')) throw new Error(`${match[1]} needs a path; use --help`);
    result[match[1] === '--input' ? 'input' : 'output'] = next;
  }
  return result;
}

function copyDirectory(from: string, to: string): number {
  if (!existsSync(from)) throw new Error(`required asset directory is missing: ${from}`);
  mkdirSync(to, { recursive: true });
  let count = 0;
  for (const name of readdirSync(from).sort()) {
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) throw new Error(`invalid asset name: ${name}`);
    const src = join(from, name), dst = join(to, name), stat = lstatSync(src);
    if (stat.isSymbolicLink()) throw new Error(`asset symlinks are not supported: ${name}`);
    if (stat.isDirectory()) count += copyDirectory(src, dst);
    else if (stat.isFile()) { copyFileSync(src, dst); count++; }
    else throw new Error(`asset is not a regular file: ${name}`);
  }
  return count;
}

function run(): void {
  if (process.argv.slice(2).includes('--help')) { process.stdout.write(help); return; }
  const opt = options(process.argv.slice(2));
  const candidate = resolve(opt.input);
  const input = existsSync(candidate) && lstatSync(candidate).isDirectory() ? join(candidate, 'snapshot.json') : candidate;
  if (!existsSync(input)) throw new Error(`snapshot not found at ${input}; use --input <snapshot.json|directory>`);
  const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
  const data = buildRadar(snapshot);
  const issue = boardIssue(data.rows, snapshot);
  if (issue) throw new Error(`board validation failed: ${issue}`);
  const out = resolve(opt.output);
  assertOutputPath(out, root);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'board.json'), JSON.stringify({ rows: data.rows }) + '\n');
  writeFileSync(join(out, 'data.js'), dataScript(data));
  const assets = copyDirectory(join(root, 'dashboard'), join(out, 'dashboard'));
  if (opt.preview) {
    process.stdout.write(`PREVIEW: ${data.rows.length} ranked rows; ${snapshot.watchlist.length} watchlist protocols; ${assets} dashboard files. Open ${join(out, 'dashboard/index.html')}\n`);
    return;
  }
  const shots = copyDirectory(join(root, 'screenshots'), join(out, 'screenshots'));
  if (shots < 3 || shots > 4) throw new Error(`screenshots/ needs 3–4 actual dashboard captures; found ${shots}`);
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, {
    text_max_bytes: 65_536,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }));
  process.stdout.write(`Launch Lens: ${data.rows.length} ranked rows, ${data.live.length} recorded-token comparables, ${shots} screenshots; dossier written to ${out}\n`);
}

try { run(); }
catch (error) {
  process.stderr.write(`Launch Lens: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
}
