// Tests for the SB01 codec. Run from the project root with: node --test
// The sample archives in sample_files/ were produced by the C++ CLI (HuffmanEncodercpp1.cpp),
// so the golden tests prove the browser codec stays byte-compatible with it.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const SB01 = require('../sb01.js');

const samples = path.join(__dirname, '..', 'sample_files');
const read = name => fs.readFileSync(path.join(samples, name));
const bytesOf = async blob => Buffer.from(await blob.arrayBuffer());

async function roundTrip(data) {
  const packed = await SB01.compress(new Blob([data]));
  const restored = await SB01.decompress(packed.blob);
  return { packed, restored: await bytesOf(restored.blob) };
}

async function decompressError(bytes) {
  try {
    await SB01.decompress(new Blob([bytes]));
  } catch (err) {
    return err.message;
  }
  return 'OK';
}

const GOLDEN = [
  ['example_code.c', 'example_code.c.sb'],
  ['proposal_text.txt', 'proposal_text.txt.shrink']
];

for (const [original, archive] of GOLDEN) {
  test(`compressing ${original} matches the C++ archive byte for byte`, async () => {
    const result = await SB01.compress(new Blob([read(original)]));
    assert.deepStrictEqual(await bytesOf(result.blob), read(archive));
    assert.strictEqual(result.verified, true);
  });

  test(`decompressing the C++ archive ${archive} restores ${original}`, async () => {
    const result = await SB01.decompress(new Blob([read(archive)]));
    assert.deepStrictEqual(await bytesOf(result.blob), read(original));
  });
}

test('round trip: every sample file', async () => {
  for (const name of fs.readdirSync(samples)) {
    const data = read(name);
    // The two already-compressed golden archives correctly refuse to compress further.
    if (name.endsWith('.sb') || name.endsWith('.shrink')) {
      await assert.rejects(SB01.compress(new Blob([data])), { status: SB01.Status.NOT_COMPRESSIBLE }, name);
      continue;
    }
    const { restored } = await roundTrip(data);
    assert.deepStrictEqual(restored, data, name);
  }
});

test('round trip: one repeated byte compresses; empty, one byte, and all 256 values do not', async () => {
  const compressible = [Buffer.alloc(1000, 'Z')];
  for (const data of compressible) {
    const { restored } = await roundTrip(data);
    assert.deepStrictEqual(restored, data);
  }

  const notCompressible = [
    Buffer.alloc(0),
    Buffer.from('A'),
    Buffer.from(Array.from({ length: 256 }, (_, i) => i))
  ];
  for (const data of notCompressible) {
    await assert.rejects(SB01.compress(new Blob([data])), { status: SB01.Status.NOT_COMPRESSIBLE });
  }
});

test('round trip: input larger than one 4 MB chunk', async () => {
  const data = Buffer.alloc(SB01.CHUNK_SIZE + 12345);
  let x = 7;
  for (let i = 0; i < data.length; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    data[i] = (x >>> 24) % 17; // skewed so it compresses
  }
  const { packed, restored } = await roundTrip(data);
  assert.ok(packed.outputSize < data.length);
  assert.deepStrictEqual(restored, data);
});

test('round trip: codes longer than 24 bits use the slow path correctly', async () => {
  // Fibonacci-like counts produce a very deep tree
  const parts = [];
  let a = 1, b = 1;
  for (let s = 0; s < 30; s++) {
    parts.push(Buffer.alloc(a, s));
    [a, b] = [b, a + b];
  }
  const data = Buffer.concat(parts);
  const { restored } = await roundTrip(data);
  assert.deepStrictEqual(restored, data);
});

test('empty input is refused as not compressible, same as the C++ engine', async () => {
  await assert.rejects(SB01.compress(new Blob([])), { status: SB01.Status.NOT_COMPRESSIBLE });
});

test('corrupt archives are rejected with the same messages as the C++ engine', async () => {
  const good = read('example_code.c.sb');
  const cases = [
    ['bad magic', b => { b[0] = 0x58; return b; }, 'Bad magic: not a ShrinkByte (SB01) file'],
    ['too short', b => b.subarray(0, 3), 'Truncated data: file ends too early'],
    ['truncated header', b => b.subarray(0, 8), 'Truncated data: file ends too early'],
    ['truncated payload', b => b.subarray(0, b.length - 10), 'Truncated data: file ends too early'],
    ['size mismatch', b => { b[4] ^= 1; return b; }, 'Size mismatch between header and data'],
    ['zero frequency', b => { b.writeUInt32LE(0, 15); return b; }, 'Corrupt data'],
    ['duplicate byte', b => { b[19] = b[14]; return b; }, 'Corrupt data'],
    ['more than 256 entries', b => { b.writeUInt16LE(300, 12); return b; }, 'Corrupt data']
  ];
  for (const [name, mutate, expected] of cases) {
    assert.strictEqual(await decompressError(mutate(Buffer.from(good))), expected, name);
  }
});

test('an archive claiming more than 1 GB of output is refused before decoding', async () => {
  // One distinct byte with a count just over 1 GB, and enough payload to pass the size check
  const size = SB01.MAX_INPUT_BYTES + 1;
  const header = Buffer.alloc(14 + 5);
  header.write('SB01', 0, 'latin1');
  header.writeBigUInt64LE(BigInt(size), 4);
  header.writeUInt16LE(1, 12);
  header[14] = 0x41;
  header.writeUInt32LE(size, 15);
  const archive = new Blob([header, new Uint8Array(Math.ceil(size / 8))]);
  await assert.rejects(SB01.decompress(archive), { status: SB01.Status.TOO_LARGE });
});

test('compressing an input over the 1 GB limit is refused without reading it', async () => {
  // A Proxy that reports a huge .size without actually holding that much data, so the
  // limit check (which must happen before any real reading) can be tested cheaply.
  function fakeSizedBlob(reportedSize) {
    const real = new Blob(['x']);
    return new Proxy(real, {
      get(target, prop) {
        if (prop === 'size') return reportedSize;
        const v = target[prop];
        return typeof v === 'function' ? v.bind(target) : v;
      }
    });
  }
  const TEN_GB = 10 * 1024 * 1024 * 1024;
  const ONE_GB_PLUS_1 = SB01.MAX_INPUT_BYTES + 1;
  await assert.rejects(SB01.compress(fakeSizedBlob(TEN_GB)), { status: SB01.Status.TOO_LARGE });
  await assert.rejects(SB01.compress(fakeSizedBlob(ONE_GB_PLUS_1)), { status: SB01.Status.TOO_LARGE });
});

test('two distinct bytes, evenly split, each get a 1-bit code', async () => {
  const data = Buffer.alloc(2000);
  for (let i = 0; i < data.length; i++) data[i] = i % 2 === 0 ? 0x41 : 0x42; // 'A' / 'B'
  const { packed, restored } = await roundTrip(data);
  assert.deepStrictEqual(restored, data);
  // header(14) + 2 table entries(5 each) + ceil(2000/8) payload = 274 bytes
  assert.strictEqual(packed.outputSize, 274);
});

test('cancelling stops the job with a CANCELLED status', async () => {
  const data = new Blob([Buffer.alloc(SB01.CHUNK_SIZE * 2, 1)]);
  let calls = 0;
  await assert.rejects(
    SB01.compress(data, { isCancelled: () => ++calls > 1 }),
    { status: SB01.Status.CANCELLED }
  );
});

test('progress is reported in phase order and reaches the total', async () => {
  const seen = [];
  await SB01.compress(new Blob([read('example_code.c')]), {
    onProgress: p => seen.push(p)
  });
  const phases = [...new Set(seen.map(p => p.phase))];
  assert.deepStrictEqual(phases, ['read', 'tree', 'encode', 'verify']);
  for (const phase of phases) {
    const last = seen.filter(p => p.phase === phase).pop();
    assert.strictEqual(last.done, last.total, phase);
  }
});

// readHeader() and buildTree() are exported for the Huffman tree visualization
// (app.js), which rebuilds the tree straight from an archive's own frequency
// table rather than re-implementing tree-building itself.
test('readHeader reports the same distinct-byte count and frequencies the archive was built from', async () => {
  const data = read('example_code.c');
  const packed = await SB01.compress(new Blob([data]));
  const header = await SB01.readHeader(packed.blob);

  assert.strictEqual(header.originalSize, data.length);
  assert.strictEqual(header.distinct, packed.distinctBytes);

  const expectedCounts = new Array(256).fill(0);
  for (const byte of data) expectedCounts[byte]++;
  for (let b = 0; b < 256; b++) assert.strictEqual(header.counts[b], expectedCounts[b], `byte ${b}`);
});

test('buildTree returns null for an all-zero frequency table (nothing to visualize)', () => {
  assert.strictEqual(SB01.buildTree(new Float64Array(256)), null);
});

test('buildTree on a single distinct byte hangs it under a root with code "0"', () => {
  const counts = new Float64Array(256);
  counts[0x41] = 7; // 'A'
  const tree = SB01.buildTree(counts);
  assert.strictEqual(tree.distinct, 1);
  assert.strictEqual(tree.symbol[tree.left[tree.root]], 0x41);
  assert.strictEqual(tree.right[tree.root], -1);
});

test('buildTree assigns shorter codes to more frequent bytes', () => {
  const counts = new Float64Array(256);
  counts[0x41] = 100; // 'A': most frequent
  counts[0x42] = 10;  // 'B'
  counts[0x43] = 1;   // 'C': least frequent
  const tree = SB01.buildTree(counts);

  function depthOf(symbol) {
    function walk(n, depth) {
      if (tree.left[n] < 0 && tree.right[n] < 0) return tree.symbol[n] === symbol ? depth : -1;
      const l = tree.left[n] >= 0 ? walk(tree.left[n], depth + 1) : -1;
      if (l >= 0) return l;
      return tree.right[n] >= 0 ? walk(tree.right[n], depth + 1) : -1;
    }
    return walk(tree.root, 0);
  }

  assert.ok(depthOf(0x41) <= depthOf(0x42));
  assert.ok(depthOf(0x42) <= depthOf(0x43));
});

test('buildCodes yields a prefix-free code whose concatenation is the archive bitstream', async () => {
  const data = read('example_code.c');
  const packed = await SB01.compress(new Blob([data]));
  const header = await SB01.readHeader(packed.blob);
  const codes = SB01.buildCodes(SB01.buildTree(header.counts));

  const present = [];
  for (let b = 0; b < 256; b++) if (header.counts[b] > 0) present.push(codes.bits[b].join(''));
  for (const a of present) {
    for (const b of present) {
      if (a !== b) assert.ok(!b.startsWith(a), `${a} is a prefix of ${b}`);
    }
  }

  // The first 40 symbols' codes must equal the first bits of the real payload
  const expected = Array.from(data.subarray(0, 40), b => codes.bits[b].join('')).join('');
  const archive = await bytesOf(packed.blob);
  const payloadBits = Array.from(archive.subarray(header.tableEnd), b => b.toString(2).padStart(8, '0')).join('');
  assert.strictEqual(payloadBits.slice(0, expected.length), expected);
});
