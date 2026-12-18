/** Small self-contained QR encoder (byte mode, ECC M, versions 1–10).
 * Used for TOTP setup so the otpauth secret never leaves the browser. */

export interface QrMatrix {
  version: number;
  size: number;
  mask: number;
  modules: boolean[][];
}

/** [blockCount, totalCodewords, dataCodewords] groups for ECC level M. */
const BLOCKS: number[][][] = [
  [],
  [[1, 26, 16]],
  [[1, 44, 28]],
  [[1, 70, 44]],
  [[2, 50, 32]],
  [[2, 67, 43]],
  [[4, 43, 27]],
  [[4, 49, 31]],
  [[2, 60, 38], [2, 61, 39]],
  [[3, 58, 36], [2, 59, 37]],
  [[4, 69, 43], [1, 70, 44]],
];

const ALIGN: number[][] = [
  [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
];

function dataCodewords(version: number): number {
  return BLOCKS[version].reduce((n, b) => n + b[0] * b[2], 0);
}

function appendBits(bits: number[], value: number, len: number): void {
  for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1);
}

// GF(256) with primitive polynomial 0x11d.
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x = (x << 1) ^ ((x & 0x80) ? 0x11d : 0);
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}
function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}
function rsDivisor(degree: number): Uint8Array {
  const result = new Uint8Array(degree);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 2);
  }
  return result;
}
function rsRemainder(data: Uint8Array, divisor: Uint8Array): Uint8Array {
  const result = new Uint8Array(divisor.length);
  for (const b of data) {
    const factor = b ^ result[0];
    result.copyWithin(0, 1);
    result[result.length - 1] = 0;
    for (let i = 0; i < result.length; i++) result[i] ^= gfMul(divisor[i], factor);
  }
  return result;
}

function buildCodewords(text: string, version: number): Uint8Array {
  const bytes = new TextEncoder().encode(text);
  const countBits = version <= 9 ? 8 : 16;
  const capacity = dataCodewords(version) * 8;
  const bits: number[] = [];
  appendBits(bits, 0b0100, 4);
  appendBits(bits, bytes.length, countBits);
  for (const b of bytes) appendBits(bits, b, 8);
  for (let i = 0; i < 4 && bits.length < capacity; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  let pad = 0xec;
  while (bits.length < capacity) {
    appendBits(bits, pad, 8);
    pad = pad === 0xec ? 0x11 : 0xec;
  }
  const data = new Uint8Array(dataCodewords(version));
  for (let i = 0; i < data.length; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
    data[i] = b;
  }
  const divisor = rsDivisor(BLOCKS[version][0][1] - BLOCKS[version][0][2]);
  const blocks: { data: Uint8Array; ecc: Uint8Array }[] = [];
  let offset = 0;
  for (const [count, total, dc] of BLOCKS[version]) {
    for (let i = 0; i < count; i++) {
      const part = data.slice(offset, offset + dc);
      offset += dc;
      blocks.push({ data: part, ecc: rsRemainder(part, divisor) });
    }
  }
  const totalCodewords = BLOCKS[version].reduce((n, b) => n + b[0] * b[1], 0);
  const out = new Uint8Array(totalCodewords);
  let p = 0;
  const maxData = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < maxData; i++) for (const b of blocks) if (i < b.data.length) out[p++] = b.data[i];
  for (let i = 0; i < divisor.length; i++) for (const b of blocks) out[p++] = b.ecc[i];
  if (p !== out.length) throw new Error("QR block layout mismatch");
  return out;
}

function maskBit(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

function penalty(modules: boolean[][]): number {
  const n = modules.length;
  let score = 0;
  const runScore = (get: (i: number) => boolean) => {
    let color = false;
    let len = 0;
    for (let i = 0; i < n; i++) {
      const c = get(i);
      if (i === 0 || c !== color) { color = c; len = 1; }
      else { len++; if (len === 5) score += 3; else if (len > 5) score++; }
    }
  };
  for (let y = 0; y < n; y++) runScore((x) => modules[y][x]);
  for (let x = 0; x < n; x++) runScore((y) => modules[y][x]);
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
    const c = modules[y][x];
    if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) score += 3;
  }
  const isFinderLike = (get: (i: number) => boolean, at: number): boolean => {
    const pattern = [true, false, true, true, true, false, true];
    for (let i = 0; i < 7; i++) if (get(at + i) !== pattern[i]) return false;
    let before = true, after = true;
    if (at < 4) before = false;
    else for (let i = at - 4; i < at; i++) if (get(i)) before = false;
    if (at + 11 > n) after = false;
    else for (let i = at + 7; i < at + 11; i++) if (get(i)) after = false;
    return before || after;
  };
  for (let y = 0; y < n; y++) for (let x = 0; x + 7 <= n; x++) if (isFinderLike((i) => modules[y][i], x)) score += 40;
  for (let x = 0; x < n; x++) for (let y = 0; y + 7 <= n; y++) if (isFinderLike((i) => modules[i][x], y)) score += 40;
  let dark = 0;
  for (const row of modules) for (const c of row) if (c) dark++;
  const total = n * n;
  const k = Math.max(0, Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1);
  return score + k * 10;
}

export function encodeQr(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  let version = 0;
  for (let v = 1; v <= 10; v++) {
    const countBits = v <= 9 ? 8 : 16;
    if (4 + countBits + bytes.length * 8 <= dataCodewords(v) * 8) { version = v; break; }
  }
  if (!version) throw new Error("QR payload too large");
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const fn = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const setFn = (x: number, y: number, dark: boolean) => { modules[y][x] = dark; fn[y][x] = true; };
  const drawFinder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      setFn(x, y, dist !== 2 && dist !== 4);
    }
  };
  const drawAlignment = (cx: number, cy: number) => {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
      setFn(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  };
  const drawFormat = (mask: number) => {
    const data = mask; // ECC level M has format bits 00.
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = (i: number) => ((bits >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) setFn(8, i, bit(i));
    setFn(8, 7, bit(6));
    setFn(8, 8, bit(7));
    setFn(7, 8, bit(8));
    for (let i = 9; i < 15; i++) setFn(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) setFn(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) setFn(8, size - 15 + i, bit(i));
    setFn(8, size - 8, true);
  };
  const drawVersion = () => {
    if (version < 7) return;
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(a, b, dark);
      setFn(b, a, dark);
    }
  };
  // Timing patterns, then function patterns that overwrite them.
  for (let i = 0; i < size; i++) { setFn(6, i, i % 2 === 0); setFn(i, 6, i % 2 === 0); }
  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);
  const pos = ALIGN[version];
  for (const cx of pos) for (const cy of pos) {
    if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)) continue;
    drawAlignment(cx, cy);
  }
  drawFormat(0);
  drawVersion();
  // Place data codewords in the two-column zig-zag (skip timing column 6).
  const codewords = buildCodewords(text, version);
  let bi = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j;
      const y = upward ? size - 1 - vert : vert;
      if (!fn[y][x] && bi < codewords.length * 8) {
        modules[y][x] = ((codewords[bi >>> 3] >>> (7 - (bi & 7))) & 1) !== 0;
        bi++;
      }
    }
  }
  if (bi !== codewords.length * 8) throw new Error("QR data placement mismatch");
  const applyMask = (mask: number) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++)
      if (!fn[y][x] && maskBit(mask, x, y)) modules[y][x] = !modules[y][x];
  };
  let bestMask = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask++) {
    applyMask(mask);
    drawFormat(mask);
    const score = penalty(modules);
    if (score < bestScore) { bestScore = score; bestMask = mask; }
    applyMask(mask);
  }
  applyMask(bestMask);
  drawFormat(bestMask);
  return { version, size, mask: bestMask, modules };
}

/** SVG path data for the dark modules with a white quiet zone. */
export function qrSvgPath(qr: QrMatrix, border = 2): string {
  const parts: string[] = [];
  for (let y = 0; y < qr.size; y++) for (let x = 0; x < qr.size; x++)
    if (qr.modules[y][x]) parts.push(`M${x + border},${y + border}h1v1h-1z`);
  return parts.join("");
}
