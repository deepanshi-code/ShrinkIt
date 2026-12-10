// "Try it on a word" playground: runs the real SB01 tree builder on whatever
// the visitor types and shows each byte's count and code, the encoded bits,
// and the size saving. Uses the same buildTree/buildCodes as the archive codec.
(function () {
  const input = document.getElementById('playInput');
  const table = document.getElementById('playTable');
  const bitsEl = document.getElementById('playBits');
  const statEl = document.getElementById('playStats');
  if (!input || !window.SB01) return;

  const MAX = 120;
  const enc = new TextEncoder();
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const glyph = b => b === 32 ? '␠' : (b >= 33 && b <= 126 ? String.fromCharCode(b) : b.toString(16).toUpperCase().padStart(2, '0'));

  function render() {
    const bytes = enc.encode(input.value.slice(0, MAX));
    if (!bytes.length) {
      table.innerHTML = '';
      bitsEl.textContent = '';
      statEl.innerHTML = '<span class="play-empty">Type something to see its Huffman codes.</span>';
      return;
    }

    const counts = new Array(256).fill(0);
    for (const b of bytes) counts[b]++;
    const codes = SB01.buildCodes(SB01.buildTree(counts));

    const rows = [];
    let huffBits = 0;
    for (let b = 0; b < 256; b++) {
      if (!counts[b]) continue;
      const code = codes.bits[b].join('');
      huffBits += counts[b] * code.length;
      rows.push({ b, n: counts[b], code });
    }
    rows.sort((x, y) => y.n - x.n || x.b - y.b);

    table.innerHTML = rows.map(r =>
      `<div class="play-row"><span class="play-sym">${esc(glyph(r.b))}</span><span class="play-n">×${r.n}</span><span class="play-code">${r.code}</span></div>`
    ).join('');

    // Encoded stream, symbol by symbol, alternating tone so boundaries show.
    bitsEl.innerHTML = Array.from(bytes, (b, i) =>
      `<span class="pb pb-${i % 2}">${codes.bits[b].join('')}</span>`
    ).join('');

    const plain = bytes.length * 8;
    const saved = plain ? Math.round((1 - huffBits / plain) * 100) : 0;
    statEl.innerHTML =
      `<div><b>${plain}</b><span>bits as plain bytes</span></div>` +
      `<div><b>${huffBits}</b><span>bits with Huffman</span></div>` +
      `<div><b>${saved}%</b><span>smaller payload</span></div>`;
  }

  input.maxLength = MAX;
  input.addEventListener('input', render);
  render();
})();
