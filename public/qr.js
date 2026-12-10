'use strict';
// QRコードを作る（アプリのアドレス表示専用）。42バイトまではバージョン3・誤り訂正M、106バイトまではバージョン5・誤り訂正L
function qrMatrix(text) {
  const data = [...new TextEncoder().encode(text)], ECC = 26, small = data.length <= 42;
  const [N, DATA, AL, LEVEL] = small ? [29, 44, 22, 0] : [37, 108, 30, 1];
  if (data.length > 106) throw new Error('長すぎます');
  // 中身: 種類(4bit) + 長さ(8bit) + 本文 + 埋め草
  let bits = '0100' + data.length.toString(2).padStart(8, '0') + data.map((b) => b.toString(2).padStart(8, '0')).join('') + '0000';
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  const code = bits.match(/.{8}/g).map((b) => parseInt(b, 2)).slice(0, DATA);
  for (let i = 0; code.length < DATA; i++) code.push(i % 2 ? 0x11 : 0xec);
  // 誤り訂正（リード・ソロモン符号）
  const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; };
  const gen = Array(ECC).fill(0); gen[ECC - 1] = 1;
  for (let i = 0, root = 1; i < ECC; i++, root = mul(root, 2)) for (let j = 0; j < ECC; j++) { gen[j] = mul(gen[j], root); if (j + 1 < ECC) gen[j] ^= gen[j + 1]; }
  const rem = Array(ECC).fill(0);
  for (const b of code) { const f = b ^ rem.shift(); rem.push(0); gen.forEach((g, i) => { rem[i] ^= mul(g, f); }); }
  const all = [...code, ...rem];
  // 固定の模様
  const m = Array.from({ length: N }, () => Array(N).fill(null)), set = (x, y, v) => { if (x >= 0 && y >= 0 && x < N && y < N) m[y][x] = !!v; };
  for (let i = 0; i < N; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [N - 4, 3], [3, N - 4]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, d !== 2 && d !== 4); }
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(AL + x, AL + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  // 形式情報（マスクは0番）
  const info = LEVEL << 3; let r = info; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
  const f = ((info << 10) | r) ^ 0x5412, bit = (i) => (f >>> i) & 1;
  for (let i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(N - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, N - 15 + i, bit(i));
  set(8, N - 8, 1);
  // 本文を右下からジグザグに置く
  let k = 0;
  for (let right = N - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < N; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? N - 1 - v : v;
      if (m[y][x] !== null) continue;
      const b = k < all.length * 8 ? (all[k >> 3] >>> (7 - (k & 7))) & 1 : 0; k++;
      m[y][x] = !!(b ^ ((x + y) % 2 === 0 ? 1 : 0));
    }
  }
  return m;
}
function qrSVG(text) {
  const m = qrMatrix(text), n = m.length + 8;
  const d = m.flatMap((row, y) => row.map((v, x) => (v ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
  return `<svg viewBox="0 0 ${n} ${n}" role="img" aria-label="スマホで開くためのQRコード" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
if (typeof module !== 'undefined') module.exports = { qrMatrix, qrSVG };
