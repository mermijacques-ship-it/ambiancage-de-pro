/**
 * Self-contained QR Code SVG generator (Model 2, Byte mode, ECC Level M, Versions 1..6).
 * Zero external CDN dependencies — works 100% offline.
 */

// GF(256) with primitive polynomial 0x11D
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    EXP[i] = EXP[i - 255];
  }
}

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}

function rsGeneratorPoly(ecCount) {
  let poly = [1];
  for (let i = 0; i < ecCount; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    for (let j = 0; j < ecCount; j += 1) {
      rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

// Level M specifications for versions 1..6 (single-block up to v3, 2 blocks v4..v6)
const VERSION_SPECS = [
  null,
  { size: 21, totalData: 16, ecPerBlock: 10, blocks: [16], align: [] },
  { size: 25, totalData: 28, ecPerBlock: 16, blocks: [28], align: [6, 18] },
  { size: 29, totalData: 44, ecPerBlock: 26, blocks: [44], align: [6, 22] },
  { size: 33, totalData: 64, ecPerBlock: 18, blocks: [32, 32], align: [6, 26] },
  { size: 37, totalData: 86, ecPerBlock: 24, blocks: [43, 43], align: [6, 30] },
  { size: 41, totalData: 108, ecPerBlock: 16, blocks: [27, 27, 27, 27], align: [6, 34] },
];

function chooseVersion(byteLen) {
  for (let v = 1; v <= 6; v += 1) {
    // 4 bits mode + 8 bits len + data + up to 4 bits terminator
    const capacityBytes = VERSION_SPECS[v].totalData - 2;
    if (byteLen <= capacityBytes) return v;
  }
  throw new Error("URL trop longue pour le QR code (max 106 octets).");
}

function encodeCodewords(bytes, spec) {
  const bits = [];
  const pushBits = (val, count) => {
    for (let i = count - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = spec.totalData * 8;
  pushBits(0, Math.min(4, maxBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j += 1) val = (val << 1) | bits[i + j];
    dataBytes.push(val);
  }
  const pads = [0xec, 0x11];
  let p = 0;
  while (dataBytes.length < spec.totalData) {
    dataBytes.push(pads[p % 2]);
    p += 1;
  }

  // Split into RS blocks & interleave
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const blkLen of spec.blocks) {
    const slice = Uint8Array.from(dataBytes.slice(offset, offset + blkLen));
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
    offset += blkLen;
  }

  const out = [];
  const maxDataLen = Math.max(...spec.blocks);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const blk of dataBlocks) if (i < blk.length) out.push(blk[i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const blk of ecBlocks) out.push(blk[i]);
  }
  return out;
}

function makeMatrix(size) {
  return Array.from({ length: size }, () => new Int8Array(size).fill(-1));
}

function placeFinder(mat, fixed, r0, c0) {
  const n = mat.length;
  for (let dr = -1; dr <= 7; dr += 1) {
    for (let dc = -1; dc <= 7; dc += 1) {
      const r = r0 + dr;
      const c = c0 + dc;
      if (r < 0 || r >= n || c < 0 || c >= n) continue;
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      mat[r][c] = inOuter && (onBorder || inCenter) ? 1 : 0;
      fixed[r][c] = 1;
    }
  }
}

function placeAlignment(mat, fixed, cr, cc) {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      mat[cr + dr][cc + dc] = dark ? 1 : 0;
      fixed[cr + dr][cc + dc] = 1;
    }
  }
}

function drawFormatBits(mat, fixed, maskId) {
  // ECC level M = 00
  const data = (0b00 << 3) | maskId;
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  const bits = ((data << 10) | rem) ^ 0x5412;
  const n = mat.length;

  for (let i = 0; i <= 5; i += 1) {
    const bit = (bits >>> i) & 1;
    mat[i][8] = bit;
    fixed[i][8] = 1;
  }
  mat[7][8] = (bits >>> 6) & 1;
  fixed[7][8] = 1;
  mat[8][8] = (bits >>> 7) & 1;
  fixed[8][8] = 1;
  mat[8][7] = (bits >>> 8) & 1;
  fixed[8][7] = 1;
  for (let i = 9; i < 15; i += 1) {
    mat[8][14 - i] = (bits >>> i) & 1;
    fixed[8][14 - i] = 1;
  }

  for (let i = 0; i < 8; i += 1) {
    mat[8][n - 1 - i] = (bits >>> i) & 1;
    fixed[8][n - 1 - i] = 1;
  }
  for (let i = 8; i < 15; i += 1) {
    mat[n - 15 + i][8] = (bits >>> i) & 1;
    fixed[n - 15 + i][8] = 1;
  }
  mat[n - 8][8] = 1;
  fixed[n - 8][8] = 1;
}

export function generateQrMatrix(text) {
  const bytes = new TextEncoder().encode(text);
  const version = chooseVersion(bytes.length);
  const spec = VERSION_SPECS[version];
  const n = spec.size;
  const codewords = encodeCodewords(bytes, spec);

  const mat = makeMatrix(n);
  const fixed = makeMatrix(n);

  placeFinder(mat, fixed, 0, 0);
  placeFinder(mat, fixed, 0, n - 7);
  placeFinder(mat, fixed, n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i += 1) {
    const val = i % 2 === 0 ? 1 : 0;
    mat[6][i] = val;
    fixed[6][i] = 1;
    mat[i][6] = val;
    fixed[i][6] = 1;
  }

  // Alignment patterns
  const align = spec.align;
  for (const r of align) {
    for (const c of align) {
      if ((r === 6 && c === 6) || (r === 6 && c === n - 7) || (r === n - 7 && c === 6)) continue;
      placeAlignment(mat, fixed, r, c);
    }
  }

  // Reserve format info cells
  drawFormatBits(mat, fixed, 0);

  // Place data bits (mask 0: (r + c) % 2 === 0, clean & reliable)
  const maskId = 0;
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let up = true;

  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right -= 1;
    for (let step = 0; step < n; step += 1) {
      const r = up ? n - 1 - step : step;
      for (const dc of [0, 1]) {
        const c = right - dc;
        if (fixed[r][c] !== -1) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
        }
        bitIdx += 1;
        if ((r + c) % 2 === 0) bit ^= 1;
        mat[r][c] = bit;
      }
    }
    up = !up;
  }

  drawFormatBits(mat, fixed, maskId);
  return mat;
}

export function renderQrSvg(text, { size = 220, dark = "#0E1014", light = "#FFFFFF", quiet = 4 } = {}) {
  const mat = generateQrMatrix(text);
  const n = mat.length;
  const total = n + quiet * 2;
  let rects = "";
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (mat[r][c] === 1) {
        rects += `<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1" />`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" shape-rendering="crispEdges" role="img" aria-label="QR Code vers ${text}">
    <rect width="${total}" height="${total}" fill="${light}" />
    <g fill="${dark}">${rects}</g>
  </svg>`;
}
