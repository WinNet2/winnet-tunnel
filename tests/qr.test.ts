import { describe, expect, it } from "vitest";
import { encodeQr } from "@/lib/qr";

// ECC-M block table (independent copy used by the test decoder).
const BLOCKS: number[][][] = [
  [], [[1, 26, 16]], [[1, 44, 28]], [[1, 70, 44]], [[2, 50, 32]], [[2, 67, 43]],
  [[4, 43, 27]], [[4, 49, 31]], [[2, 60, 38], [2, 61, 39]], [[3, 58, 36], [2, 59, 37]],
  [[4, 69, 43], [1, 70, 44]],
];
const ALIGN: number[][] = [
  [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
];

function gfMul(a: number, b: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((b >>> i) & 1) * a;
  }
  return z & 0xff;
}
function rsDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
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
function rsRemainder(data: number[], divisor: number[]): number[] {
  const result = new Array<number>(divisor.length).fill(0);
  for (const b of data) {
    const factor = b ^ result[0];
    result.shift(); result.push(0);
    for (let i = 0; i < result.length; i++) result[i] ^= gfMul(divisor[i], factor);
  }
  return result;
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
function functionMask(version: number): boolean[][] {
  const size = version * 4 + 17;
  const fn = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const mark = (x: number, y: number) => { fn[y][x] = true; };
  for (let i = 0; i < size; i++) { mark(6, i); mark(i, 6); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy; if (x >= 0 && y >= 0 && x < size && y < size) mark(x, y);
    }
  }
  for (const cx of ALIGN[version]) for (const cy of ALIGN[version]) {
    if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) mark(cx + dx, cy + dy);
  }
  // format information (both copies) and dark module
  for (let i = 0; i <= 5; i++) mark(8, i);
  mark(8, 7); mark(8, 8); mark(7, 8);
  for (let i = 9; i < 15; i++) mark(14 - i, 8);
  for (let i = 0; i < 8; i++) mark(size - 1 - i, 8);
  for (let i = 8; i < 15; i++) mark(8, size - 15 + i);
  mark(8, size - 8);
  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3), b = Math.floor(i / 3);
      mark(a, b); mark(b, a);
    }
  }
  return fn;
}
function decode(text: string): string {
  const qr = encodeQr(text);
  const size = qr.size;
  const fn = functionMask(qr.version);
  // Assert the visible finder cores/rings are intact after masking.
  expect(qr.modules[3][3]).toBe(true);
  expect(qr.modules[1][1]).toBe(false);
  expect(qr.modules[0][0]).toBe(true);
  const bits: number[] = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = upward ? size - 1 - vert : vert;
      if (fn[y][x]) continue;
      const dark = qr.modules[y][x] !== maskBit(qr.mask, x, y);
      bits.push(dark ? 1 : 0);
    }
  }
  const totalCodewords = BLOCKS[qr.version].reduce((n, b) => n + b[0] * b[1], 0);
  const stream = bits.slice(0, totalCodewords * 8);
  const cw: number[] = [];
  for (let i = 0; i < stream.length; i += 8) {
    let b = 0; for (let j = 0; j < 8; j++) b = (b << 1) | stream[i + j]; cw.push(b);
  }
  const specs = BLOCKS[qr.version].flatMap(([count, total, data]) => Array.from({ length: count }, () => ({ total, data })));
  const eccLen = specs[0].total - specs[0].data;
  const dataBlocks = specs.map(() => [] as number[]);
  const eccBlocks = specs.map(() => [] as number[]);
  let ci = 0;
  const maxData = Math.max(...specs.map((s) => s.data));
  for (let i = 0; i < maxData; i++) for (let b = 0; b < specs.length; b++) if (i < specs[b].data) dataBlocks[b].push(cw[ci++]);
  for (let i = 0; i < eccLen; i++) for (let b = 0; b < specs.length; b++) eccBlocks[b].push(cw[ci++]);
  expect(ci).toBe(totalCodewords);
  // Reed-Solomon remainder must reproduce the ECC codewords.
  const divisor = rsDivisor(eccLen);
  for (let b = 0; b < specs.length; b++) expect(rsRemainder(dataBlocks[b], divisor)).toEqual(eccBlocks[b]);
  const dataCw = dataBlocks.flat();
  const dBits: number[] = [];
  for (const b of dataCw) for (let i = 7; i >= 0; i--) dBits.push((b >>> i) & 1);
  let pos = 0;
  const read = (n: number) => { let v = 0; for (let i = 0; i < n; i++) v = (v << 1) | dBits[pos++]; return v; };
  expect(read(4)).toBe(4);
  const count = read(qr.version <= 9 ? 8 : 16);
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(read(8));
  return new TextDecoder().decode(new Uint8Array(out));
}

describe("qr encoder", () => {
  it("round-trips short and multiline text in byte mode", () => {
    for (const s of ["hello", "WinNet Tunnel · 1.4.0", "سلام دنیا"]) expect(decode(s)).toBe(s);
  });
  it("round-trips a full TOTP provisioning URL (multi-block version 8)", () => {
    const url = "otpauth://totp/WinNet%20Tunnel:admin?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=WinNet%20Tunnel&algorithm=SHA1&digits=6&period=30";
    const qr = encodeQr(url);
    expect(qr.version).toBe(8);
    expect(qr.size).toBe(49);
    expect(decode(url)).toBe(url);
  });
  it("uses a version large enough for a 32-character username", () => {
    const url = "otpauth://totp/WinNet%20Tunnel:" + "a".repeat(32) + "?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=WinNet%20Tunnel&algorithm=SHA1&digits=6&period=30";
    const qr = encodeQr(url);
    expect(qr.version).toBe(9);
    expect(qr.size).toBe(53);
    expect(decode(url)).toBe(url);
  });
});
