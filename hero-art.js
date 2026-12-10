// Decorative isometric line drawing for the hero: a stack of byte layers
// (the input file) shedding bits into one small solid cube (the archive).
// Pure SVG built at load time; no effect on the codec.
(function () {
  const host = document.getElementById('heroArt');
  if (!host) return;

  const S = 26;                       // pixels per world unit
  const COS = Math.cos(Math.PI / 6);
  const iso = (x, y, z) => [(x - y) * COS * S, ((x + y) * 0.5 - z) * S];

  const parts = [];
  const pts = [];                     // every projected point, for the viewBox
  const P = (x, y, z) => { const p = iso(x, y, z); pts.push(p); return p; };
  const poly = (list, cls) => {
    parts.push(`<polygon class="${cls}" points="${list.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ')}"/>`);
  };
  const line = (a, b, cls) => {
    parts.push(`<line class="${cls}" x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}"/>`);
  };

  // A box shows three faces from this angle: top, the +x side and the +y side.
  function box(x, y, z, w, d, h, kind, extra) {
    const g0 = parts.length;
    poly([P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x, y + d, z + h)], `face side-l ${kind}`);
    poly([P(x + w, y, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x + w, y, z + h)], `face side-r ${kind}`);
    poly([P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h)], `face top ${kind}`);
    if (extra) {
      const inner = parts.splice(g0);
      parts.push(`<g ${extra}>${inner.join('')}</g>`);
    }
  }

  // Floor grid
  for (let i = 0; i <= 14; i++) {
    line(P(i, 0, 0), P(i, 14, 0), 'grid');
    line(P(0, i, 0), P(14, i, 0), 'grid');
  }

  // Input file: seven byte layers
  for (let k = 0; k < 7; k++) box(1, 3, k * 0.6, 4, 4, 0.42, 'wire');

  // Bits in flight, shrinking as they move toward the archive
  const bits = [[6.1, 4.6, 1.6, 0.62], [7.1, 4.8, 1.3, 0.54], [8.0, 5.0, 1.0, 0.46], [8.8, 5.1, 0.7, 0.38], [9.4, 5.2, 0.45, 0.3]];
  bits.forEach(([x, y, z, s], i) => box(x, y, z, s, s, s, 'wire', `class="bit-cube" style="animation-delay:${i * 0.18}s"`));

  // Archive: one compact solid cube with a port panel on its +x face
  box(10, 3.6, 0, 2.4, 2.4, 2.4, 'solid');
  for (let r = 0; r < 3; r++) {
    const zz = 0.5 + r * 0.6;
    line(P(12.4, 4.0, zz), P(12.4, 5.6, zz), 'port');
  }
  box(10.6, 4.2, 2.4, 1.2, 1.2, 0.18, 'solid-cap');

  // A few loose cubes above, like the reference art's floating blocks
  box(11.6, 1.2, 3.6, 0.5, 0.5, 0.5, 'wire', 'class="float-cube"');
  box(3.0, 0.4, 5.2, 0.4, 0.4, 0.4, 'wire', 'class="float-cube" style="animation-delay:1.2s"');

  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const pad = 8;
  const minX = Math.min(...xs) - pad, minY = Math.min(...ys) - pad;
  const w = Math.max(...xs) - minX + pad, h = Math.max(...ys) - minY + pad;

  host.innerHTML = `<svg viewBox="${minX.toFixed(0)} ${minY.toFixed(0)} ${w.toFixed(0)} ${h.toFixed(0)}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
})();
