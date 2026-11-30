// Real Micro QR (ISO/IEC 18004 M2-M4): ONE finder corner, 13-17 modules wide instead of 21+.
// Alphanumeric mode only (the short link is upper-cased: 360EYE.IN/12). Self-contained, no deps.

// version -> { size, modeBits, ccBits, term, levels: { L|M|Q: [symbolNo, dataBits, ecCodewords] } }
const SPEC = {
  2: { size: 13, modeBits: 1, ccBits: 3, term: 5, levels: { L: [1, 40, 5], M: [2, 32, 6] } },
  3: { size: 15, modeBits: 2, ccBits: 4, term: 7, levels: { L: [3, 84, 6], M: [4, 68, 8] } },
  4: { size: 17, modeBits: 3, ccBits: 5, term: 9, levels: { L: [5, 128, 8], M: [6, 112, 10], Q: [7, 80, 14] } },
};
const ALNUM = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

// GF(256), poly 0x11D
const EXP = new Array(512), LOG = new Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();
const gmul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function rsEc(data, n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const ng = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) { ng[j] ^= g[j]; ng[j + 1] ^= gmul(g[j], EXP[i]); }
    g = ng;
  }
  const res = new Array(n).fill(0);
  for (const d of data) {
    const f = d ^ res[0];
    res.shift(); res.push(0);
    for (let i = 0; i < n; i++) res[i] ^= gmul(g[i + 1], f);
  }
  return res;
}

const MASKS = [
  (i, j) => i % 2 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i + j) % 2) + ((i * j) % 3)) % 2 === 0,
];

function formatBits(symbolNo, mask) {
  const data = (symbolNo << 2) | mask;
  let v = data << 10;
  for (let i = 14; i >= 10; i--) if (v & (1 << i)) v ^= 0x537 << (i - 10);
  return ((data << 10) | v) ^ 0x4445;
}

function buildBits(text, ver, level) {
  const sp = SPEC[ver];
  const [, dataBits, ecCw] = sp.levels[level];
  const cap = ver === 3 ? Math.floor(dataBits / 8) + 1 : Math.floor(dataBits / 8); // codewords (M3: last is 4 bits)
  let bits = "";
  const push = (v, n) => { bits += v.toString(2).padStart(n, "0"); };
  push(1, sp.modeBits); // alphanumeric mode indicator (M2:1, M3:01, M4:001)
  if (text.length >= 1 << sp.ccBits) return null;
  push(text.length, sp.ccBits);
  for (let i = 0; i < text.length; i += 2) {
    const a = ALNUM.indexOf(text[i]);
    if (i + 1 < text.length) push(a * 45 + ALNUM.indexOf(text[i + 1]), 11);
    else push(a, 6);
  }
  if (bits.length > dataBits) return null;
  bits += "0".repeat(Math.min(sp.term, dataBits - bits.length));
  if (bits.length % 8 && bits.length < dataBits) bits += "0".repeat(Math.min(8 - (bits.length % 8), dataBits - bits.length));
  // pad codewords
  const pads = ["11101100", "00010001"];
  let pi = 0;
  const full = Math.floor(dataBits / 8);
  while (bits.length < full * 8) bits += pads[pi++ % 2];
  if (ver === 3) while (bits.length < dataBits) bits += "0000".slice(0, dataBits - bits.length);
  bits = bits.slice(0, dataBits);
  const cws = [];
  for (let i = 0; i < full; i++) cws.push(parseInt(bits.slice(i * 8, i * 8 + 8), 2));
  const ec = rsEc(ver === 3 ? [...cws, parseInt(bits.slice(full * 8).padEnd(8, "0"), 2) & 0xf0] : cws, ecCw);
  // NOTE for M3 the 4-bit final codeword is used in the RS calculation as the 4 bits shifted into the high nibble
  let all = bits;
  for (const e of ec) all += e.toString(2).padStart(8, "0");
  return all;
}

function layout(size) {
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const val = Array.from({ length: size }, () => new Array(size).fill(0));
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) fn[r][c] = true;
  for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
    const edge = r === 0 || r === 6 || c === 0 || c === 6;
    const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
    val[r][c] = edge || core ? 1 : 0;
  }
  for (let k = 8; k < size; k++) {
    fn[0][k] = fn[k][0] = true;
    val[0][k] = val[k][0] = k % 2 === 0 ? 1 : 0;
  }
  for (let k = 1; k <= 8; k++) { fn[8][k] = true; fn[k][8] = true; }
  return { fn, val };
}

function placeOrder(size, fn) {
  const pos = [];
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    const rows = up ? [...Array(size).keys()].reverse() : [...Array(size).keys()];
    for (const r of rows) for (const c of [col, col - 1]) if (!fn[r][c]) pos.push([r, c]);
    up = !up;
  }
  return pos;
}

function evalMask(m, size) {
  let s1 = 0, s2 = 0;
  for (let k = 1; k < size; k++) { s1 += m[k][size - 1]; s2 += m[size - 1][k]; }
  return s1 <= s2 ? s1 * 16 + s2 : s2 * 16 + s1;
}

/** Returns { version, level, modules, size, matrix } or null if it does not fit M4. */
export function buildMicroQr(textIn, { level = "L" } = {}) {
  const text = String(textIn).toUpperCase();
  if (!/^[0-9A-Z $%*+\-./:]+$/.test(text)) return null;
  for (const ver of [2, 3, 4]) {
    const sp = SPEC[ver];
    const lv = sp.levels[level] ? level : null;
    if (!lv) continue;
    const bits = buildBits(text, ver, lv);
    if (!bits) continue;
    const { fn, val } = layout(sp.size);
    const order = placeOrder(sp.size, fn);
    if (order.length !== bits.length) throw new Error(`micro qr layout mismatch ${order.length} vs ${bits.length}`);
    let best = null;
    for (let mk = 0; mk < 4; mk++) {
      const m = val.map((r) => r.slice());
      order.forEach(([r, c], i) => {
        const bit = bits[i] === "1" ? 1 : 0;
        m[r][c] = MASKS[mk](r, c) ? bit ^ 1 : bit;
      });
      const fb = formatBits(sp.levels[lv][0], mk);
      for (let i = 0; i < 8; i++) {
        m[i + 1][8] = (fb >> i) & 1; // column 8, rows 1..8 : LSB first
        m[8][i + 1] = (fb >> (14 - i)) & 1; // row 8, cols 1..8 : MSB first
      }
      const score = evalMask(m, sp.size);
      if (!best || score > best.score) best = { score, m, mk };
    }
    return { version: `M${ver}`, level: lv, size: sp.size, matrix: best.m };
  }
  return null;
}

export function microQrSvg(text, { mm = 0, level = "L", margin = 2 } = {}) {
  const q = buildMicroQr(text, { level });
  if (!q) return null;
  const n = q.size, m = Math.max(2, Math.min(8, Number(margin) || 2)); // spec quiet zone is 2 modules
  const total = n + m * 2;
  let d = "";
  for (let y = 0; y < n; y++) {
    let x = 0;
    while (x < n) {
      if (q.matrix[y][x]) {
        let w = 1;
        while (x + w < n && q.matrix[y][x + w]) w++;
        d += `M${x + m} ${y + m}h${w}v1h-${w}z`;
        x += w;
      } else x++;
    }
  }
  const size = Number(mm) > 0 ? ` width="${Number(mm)}mm" height="${Number(mm)}mm"` : "";
  return {
    version: q.version,
    modules: n,
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}"${size} shape-rendering="crispEdges">` +
      `<rect width="${total}" height="${total}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`,
  };
}
