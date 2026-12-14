#!/usr/bin/env node
/**
 * Baseline benchmark: ShrinkIt (SB01 Huffman) vs gzip, Brotli and zstd.
 *
 *   npm run bench            -> Markdown tables on stdout
 *   npm run bench -- --json  -> raw numbers as JSON
 *
 * The corpus is fixed so the numbers are reproducible: files tracked in this
 * repository plus three synthetic 1 MiB files generated from a seeded PRNG.
 * Every codec's output is decompressed and compared with the input, so a
 * result only counts if it is lossless.
 *
 * gzip, Brotli and zstd come from Node's built-in zlib (zstd needs Node 22.15+
 * / 23.8+; it is skipped when unavailable). All run at their default levels.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { performance } = require('perf_hooks');
const SB01 = require('../sb01.js');

const ROOT = path.join(__dirname, '..');
const RUNS = 5; // timings are the fastest of RUNS runs

// ---------- corpus ----------

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MiB = 1024 * 1024;

// Bytes drawn independently from a skewed distribution (P(k) ~ 0.6^k over 16
// symbols). No repeated substrings beyond chance: the case Huffman is built for.
function skewedBytes(n) {
  const rnd = mulberry32(1);
  const out = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    let k = 0;
    while (k < 15 && rnd() > 0.4) k++;
    out[i] = 65 + k;
  }
  return out;
}

// Uniform random bytes: no compressor can shrink these.
function randomBytes(n) {
  const rnd = mulberry32(2);
  const out = Buffer.alloc(n);
  for (let i = 0; i < n; i++) out[i] = Math.floor(rnd() * 256);
  return out;
}

// Server-log-like text: long repeated phrases, the case LZ matching is built for.
function logText(n) {
  const rnd = mulberry32(3);
  const levels = ['INFO', 'INFO', 'INFO', 'WARN', 'DEBUG', 'ERROR'];
  const paths = ['/api/compress', '/api/decompress', '/index.html', '/app.js', '/style.css'];
  let s = '';
  let t = 1733800000;
  while (s.length < n) {
    t += Math.floor(rnd() * 5);
    const lvl = levels[Math.floor(rnd() * levels.length)];
    const p = paths[Math.floor(rnd() * paths.length)];
    const ms = Math.floor(rnd() * 900);
    s += `${new Date(t * 1000).toISOString()} ${lvl} request handled method=GET path=${p} status=200 duration_ms=${ms}\n`;
  }
  return Buffer.from(s.slice(0, n));
}

function corpus() {
  const file = (rel, kind) => ({ name: rel, kind, data: fs.readFileSync(path.join(ROOT, rel)) });
  return [
    file('sample_files/proposal_text.txt', 'English text'),
    file('sample_files/project_data.csv', 'CSV'),
    file('sample_files/example_code.c', 'C source'),
    file('README.md', 'Markdown'),
    file('style.css', 'CSS'),
    file('app.js', 'JavaScript'),
    file('Report.pdf', 'PDF (already compressed)'),
    { name: 'synthetic: skewed bytes', kind: '1 MiB, no repeats', data: skewedBytes(MiB) },
    { name: 'synthetic: server log', kind: '1 MiB, very repetitive', data: logText(MiB) },
    { name: 'synthetic: random bytes', kind: '1 MiB, incompressible', data: randomBytes(MiB) },
  ];
}

// ---------- codecs ----------

function toArrayBufferView(blob) {
  return blob.arrayBuffer().then(ab => Buffer.from(ab));
}

const codecs = [
  {
    name: 'ShrinkIt',
    async compress(buf) {
      try {
        const res = await SB01.compress(new Blob([buf]), { verify: false });
        return { out: await toArrayBufferView(res.blob), stored: false };
      } catch (err) {
        // ShrinkIt refuses to write an archive larger than the input; the
        // user keeps the original, so count the original size.
        if (err && err.status === SB01.Status.NOT_COMPRESSIBLE) return { out: buf, stored: true };
        throw err;
      }
    },
    async decompress(out, stored) {
      if (stored) return out;
      const res = await SB01.decompress(new Blob([out]));
      return toArrayBufferView(res.blob);
    },
  },
  {
    name: 'gzip',
    compress: async buf => ({ out: zlib.gzipSync(buf), stored: false }),
    decompress: async out => zlib.gunzipSync(out),
  },
  {
    name: 'Brotli',
    compress: async buf => ({ out: zlib.brotliCompressSync(buf), stored: false }),
    decompress: async out => zlib.brotliDecompressSync(out),
  },
];

if (typeof zlib.zstdCompressSync === 'function') {
  codecs.push({
    name: 'zstd',
    compress: async buf => ({ out: zlib.zstdCompressSync(buf), stored: false }),
    decompress: async out => zlib.zstdDecompressSync(out),
  });
}

// ---------- run ----------

function sb01HeaderBytes(buf) {
  const seen = new Set(buf);
  return 14 + seen.size * 5; // SB01: 14-byte header + 5 bytes per distinct byte value
}

async function measure(codec, buf) {
  let best = Infinity;
  let result;
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    result = await codec.compress(buf);
    best = Math.min(best, performance.now() - t0);
  }
  const back = await codec.decompress(result.out, result.stored);
  if (!Buffer.from(back).equals(buf)) {
    throw new Error(`${codec.name} did not round-trip`);
  }
  return { size: result.out.length, stored: result.stored, ms: best };
}

function fmtBytes(n) {
  if (n >= MiB) return (n / MiB).toFixed(2) + ' MiB';
  if (n >= 1024) return (n / 1024).toFixed(1) + ' KiB';
  return n + ' B';
}

function pct(out, orig) {
  return (100 * out / orig).toFixed(1) + '%';
}

async function main() {
  const files = corpus();
  const rows = [];
  for (const f of files) {
    const row = { name: f.name, kind: f.kind, original: f.data.length, header: sb01HeaderBytes(f.data), results: {} };
    for (const c of codecs) row.results[c.name] = await measure(c, f.data);
    rows.push(row);
  }

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ node: process.version, runs: RUNS, rows }, null, 2));
    return;
  }

  const names = codecs.map(c => c.name);
  console.log(`Node ${process.version}, default levels, output size as % of original (lower is better).`);
  console.log('Every result was decompressed and checked byte-for-byte.\n');

  console.log(`| File | Type | Original | ${names.join(' | ')} | SB01 header |`);
  console.log(`|---|---|---:|${names.map(() => '---:').join('|')}|---:|`);
  for (const r of rows) {
    const cells = names.map(n => {
      const res = r.results[n];
      const best = Math.min(...names.map(m => r.results[m].size));
      let s = pct(res.size, r.original);
      if (res.stored) s += ' (stored)';
      if (res.size === best) s = `**${s}**`;
      return s;
    });
    console.log(`| ${r.name} | ${r.kind} | ${fmtBytes(r.original)} | ${cells.join(' | ')} | ${r.header} B |`);
  }

  console.log('\nCompression time on the 1 MiB synthetic files (fastest of ' + RUNS + ' runs):\n');
  console.log(`| File | ${names.join(' | ')} |`);
  console.log(`|---|${names.map(() => '---:').join('|')}|`);
  for (const r of rows.filter(r => r.original === MiB)) {
    console.log(`| ${r.name} | ${names.map(n => r.results[n].ms.toFixed(1) + ' ms').join(' | ')} |`);
  }
}

main().catch(err => { console.error(err); process.exit(1); });
