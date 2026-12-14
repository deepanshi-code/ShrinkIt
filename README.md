# ShrinkIt

## Lossless File Compression and Decompression using Huffman Coding

**Live:** https://deepanshi-code.github.io/ShrinkIt/

ShrinkIt is a lossless file compression and decompression system built using **Huffman Coding**. It reduces file size while guaranteeing that the original data is recovered exactly, and it shows every step it took: the byte counts, the codes, the Huffman tree, and the bits written to the archive.

ShrinkIt continues **ShrinkByte**, a team PBL project built as a practical implementation of **Data Structures in C** and **Object-Oriented Programming in C++** (see [Project history](#-project-history)).

---

## ✨ Features

- **Lossless.** Every compression is decoded again and compared byte for byte with the original.
- **Private.** On the live site the codec runs entirely in the browser; the file is never sent anywhere.
- **Two engines, one format.** The C++ engine and its JavaScript port (`sb01.js`) write byte-identical SB01 archives, so either one can open the other's output.
- **Shows its work.** After each run: a preview of the data, the frequency and code table, the Huffman tree, the first bytes encoded bit by bit, and the archive's header, table and bitstream.
- **Playground.** Type any text and see its Huffman codes and bit savings update live.

---

## ▶️ Running Locally

```
node server.js
```
Then open `http://localhost:3000`.

If `g++` is available, the server compiles the C++ Huffman engine (`main1.cpp`, `HuffmanEncodercpp1.cpp`, `minheap.cpp`) on start, and rebuilds it whenever a source file changes. Compression and decompression then go through the compiled binary via `/api/compress` and `/api/decompress`. Without `g++`, the app uses the in-browser JavaScript engine instead; the UI works the same either way.

The server listens on `127.0.0.1` only and serves just the web app's own files. The page only talks to the C++ backend when it is opened from `localhost`; on any other host it never uploads the file.

### C++ command line

```
g++ -std=c++11 -O2 -DUSE_DARSH_TREE main1.cpp HuffmanEncodercpp1.cpp minheap.cpp -o shrinkbyte
./shrinkbyte compress   input.txt  input.txt.sb
./shrinkbyte decompress input.txt.sb restored.txt
```

---

## ✅ Testing

Both suites run on every push in CI (`.github/workflows/ci.yml`).

```
npm test
```
JavaScript engine (`tests/sb01.test.js`, 20 cases): byte-for-byte compatibility with archives produced by the C++ engine, round trips, the tree and code-table helpers, corrupt-archive rejection, oversized input, and cancellation/progress reporting.

```
npm run lint
```
Syntax-checks every script the site and server load.

```
./shrinkbyte test
```
C++ engine (16 cases): round trips of empty, single-byte, single-symbol, text, random binary and all-256-values input; oversized input; bad magic, truncated headers and payloads, size mismatches; zero, duplicate or too many table entries; and archives claiming more than 1 GB of output.

---

## 📊 Benchmark: ShrinkIt vs gzip, Brotli and zstd

How does plain Huffman coding compare with the compressors people actually use? Reproduce with:

```
npm run bench
```

The corpus is fixed: files from this repository plus three 1 MiB synthetic files from a seeded generator. Every output is decompressed and checked byte-for-byte. Each codec runs at its default level. Numbers are output size as a % of the original (lower is better, best in **bold**). Measured on Node v24.16.0:

| File | Type | Original | ShrinkIt | gzip | Brotli | zstd | SB01 header |
|---|---|---:|---:|---:|---:|---:|---:|
| sample_files/proposal_text.txt | English text | 842 B | 80.5% | 56.4% | **43.2%** | 58.4% | 219 B |
| sample_files/project_data.csv | CSV | 456 B | 98.2% | 58.1% | **44.3%** | 60.5% | 199 B |
| sample_files/example_code.c | C source | 1.7 KiB | 81.9% | 37.7% | **32.8%** | 39.7% | 369 B |
| README.md | Markdown | 8.6 KiB | 67.6% | 44.0% | **35.1%** | 45.5% | 534 B |
| style.css | CSS | 30.4 KiB | 63.8% | 20.3% | **17.6%** | 23.5% | 384 B |
| app.js | JavaScript | 57.1 KiB | 65.7% | 27.7% | **23.9%** | 29.6% | 569 B |
| Report.pdf | PDF (already compressed) | 227.7 KiB | 100.0% (stored) | 95.7% | **94.6%** | 95.9% | 1294 B |
| synthetic: skewed bytes | 1 MiB, no repeats | 1.00 MiB | 31.3% | 36.5% | **31.2%** | 38.8% | 94 B |
| synthetic: server log | 1 MiB, very repetitive | 1.00 MiB | 63.8% | 7.2% | **5.1%** | 8.9% | 269 B |
| synthetic: random bytes | 1 MiB, incompressible | 1.00 MiB | **100.0% (stored)** | 100.0% | 100.0% | 100.0% | 1294 B |

Compression time on the 1 MiB files (fastest of 5 runs; ShrinkIt is the JavaScript engine):

| File | ShrinkIt | gzip | Brotli | zstd |
|---|---:|---:|---:|---:|
| synthetic: skewed bytes | 25.3 ms | 159.2 ms | 2006.9 ms | 14.8 ms |
| synthetic: server log | 18.6 ms | 12.9 ms | 3379.4 ms | 5.3 ms |
| synthetic: random bytes | 3.7 ms | 31.5 ms | 621.3 ms | 1.9 ms |

**What this shows**

- **Huffman alone loses on real files.** gzip, Brotli and zstd all find repeated strings first (LZ77-style matching) and only then entropy-code what is left. ShrinkIt codes each byte on its own, so it cannot exploit repetition: on the server log it reaches 63.8% while Brotli reaches 5.1%.
- **When there is nothing to repeat, Huffman is near-optimal.** On the skewed-bytes file every byte is drawn independently, so there are no repeats beyond chance. Here ShrinkIt (31.3%) ties Brotli and beats gzip and zstd at their default levels.
- **The header dominates small files.** The 5-byte-per-symbol frequency table is 199 B of the 448 B CSV archive. A canonical-Huffman table (code lengths only) would cut that to about 1 byte per symbol.
- **ShrinkIt never makes a file bigger.** On incompressible input it refuses to write an archive and keeps the original. The other formats always add a few bytes of framing, which is why they show 100.0% but are slightly larger.

The natural next step for the engine is an LZ77 stage before Huffman coding, which is the DEFLATE design that gzip uses.

---

## 📦 SB01 Archive Format

| Size | Field |
|------|-------|
| 4 bytes | Magic `SB01` |
| 8 bytes | Original size, unsigned 64-bit little-endian |
| 2 bytes | Number of distinct byte values `N`, unsigned 16-bit little-endian |
| 5 × `N` bytes | Frequency table: byte value (1 byte) + count (unsigned 32-bit little-endian) |
| rest | Huffman bitstream, packed most-significant bit first, zero-padded to a whole byte |

The decoder rebuilds the exact same tree from the table. Both engines break frequency ties the same way, which is what keeps their output identical.

---

## 🗂️ Project Structure

| Path | Purpose |
|------|---------|
| `main1.cpp`, `HuffmanEncodercpp1.cpp`, `minheap.cpp`, `*.h` | C++ engine and CLI, with its own test suite |
| `sb01.js`, `sb01-worker.js` | JavaScript port of the engine, run in a Web Worker |
| `index.html`, `style.css`, `app.js` | Web app: upload, progress, results and the step-by-step walkthrough |
| `example.js` | "Try it on a word" playground |
| `hero-art.js` | Decorative isometric illustration |
| `server.js` | Local dev server and bridge to the C++ binary |
| `sample_files/` | Sample inputs, plus golden archives made by the C++ engine |
| `tests/` | JavaScript test suite |
| `bench/` | Benchmark against gzip, Brotli and zstd (`npm run bench`) |

---

## 📌 Motivation

With the continuous growth of digital data, storing and transferring files efficiently has become an important requirement. Larger files consume more storage space and may require more time and bandwidth during transfer.

Many files contain repetitive data that can be represented more efficiently without removing any information.

This motivated us to develop **ShrinkByte**, a system that applies lossless compression using Huffman Coding. The project allows us to explore how fundamental Data Structures such as frequency tables, minimum heaps and binary trees can be combined to solve a practical problem.

The goal is not to replace mature compression software, but to understand and implement the underlying compression process from the fundamentals.

---

## 🎯 Problem Statement

Develop a software system that can efficiently compress files using lossless data compression and restore them to their original form without any loss of information.

The system should:

- Reduce the size of suitable input files.
- Preserve all original information.
- Decompress the compressed file correctly.
- Verify that the recovered file is identical to the original.
- Demonstrate the practical use of Data Structures and OOP concepts.

---

## 💡 Proposed Solution

ShrinkIt uses **Huffman Coding**, a variable-length prefix coding technique used for lossless data compression.

The basic idea is to assign:

- **Shorter codes** to frequently occurring bytes.
- **Longer codes** to less frequently occurring bytes.

This allows the same information to be represented using fewer bits when the input contains suitable frequency patterns.

The system consists of two major operations:

### Compression

Input File → Frequency Analysis → Minimum Heap → Huffman Tree → Code Generation → Encoding → Compressed File

### Decompression

Compressed File → Metadata → Huffman Tree → Decoding → Reconstructed Data → Original File

---

# ⚙️ Technical Approach

## 1. File Reading

The input file is read in **binary mode** so that the system processes the actual byte values instead of relying on text-specific interpretation.

This makes byte-level processing possible and helps maintain the lossless property.

---

## 2. Frequency Analysis

The file is scanned and the frequency of each byte is calculated.

For example:

```text
Byte        Frequency
'A'         15
'B'          7
'C'          3
'D'          1
```

## 3. Minimum Heap

Every byte that occurs becomes a leaf node, and all leaves go into a **minimum heap** ordered by frequency. The heap always returns the two rarest nodes in `O(log n)` time.

## 4. Huffman Tree

The two rarest nodes are removed, joined under a new parent whose frequency is their sum, and the parent is pushed back. This repeats until one node remains: the root. Frequent bytes end up close to the root; rare bytes end up deep in the tree.

## 5. Code Generation

Walking from the root, a left branch adds `0` and a right branch adds `1`. Each leaf's path is its code. No code is a prefix of another, so the bitstream can be decoded without separators. For the example above, ShrinkIt's engine produces:

```text
Byte   Frequency   Code
'A'    15          1
'B'     7          01
'C'     3          001
'D'     1          000
```

That is 15·1 + 7·2 + 3·3 + 1·3 = 41 bits instead of 26 × 8 = 208 bits.

## 6. Encoding

Each byte of the file is replaced by its code, and the bits are packed eight to a byte. The SB01 header and frequency table are written in front so the decoder can rebuild the tree.

## 7. Decompression

The decoder reads the header, rebuilds the same tree from the table, and walks it bit by bit: on reaching a leaf it outputs that byte and starts again from the root. It stops after producing the original size recorded in the header.

## 8. Verification

After compressing, the archive is decoded again and compared with the input byte for byte. A file whose archive would not be smaller than the original is reported as not compressible instead of being written.

---

## 📜 Project History

ShrinkIt started as **ShrinkByte**, a team PBL project. On the team repository, **`main`** is the canonical branch; the individual branches (`Darsh`, `Avika`, `Aayushe`, `deepanshi`) preserve each member's original, independent development history and are not kept in sync with `main` after their work was merged in.

This repository continues the project independently: a redesigned interface, the step-by-step walkthrough, the playground, and further testing and security work.

---

## 📄 License

MIT. See [LICENSE](LICENSE).
