/* Minimal ISO/IEC 18004 QR Code (Byte mode, ECC Level M, Versions 1-10) SVG renderer. */
((root, factory) => {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.IoneQrCode = api;
})(globalThis, () => {
  'use strict';

  // [dataBytes, ecPerBlock, [[blockCount, dataBytesPerBlock], ...], alignmentCenters]
  const VERSIONS = [
    null,
    [16, 10, [[1, 16]], []],
    [28, 16, [[1, 28]], [6, 18]],
    [44, 26, [[1, 44]], [6, 22]],
    [64, 18, [[2, 32]], [6, 26]],
    [86, 24, [[2, 43]], [6, 30]],
    [108, 16, [[4, 27]], [6, 34]],
    [124, 18, [[4, 31]], [6, 22, 38]],
    [154, 22, [[2, 38], [2, 39]], [6, 24, 42]],
    [182, 22, [[3, 36], [2, 37]], [6, 26, 46]],
    [216, 26, [[4, 43], [1, 44]], [6, 28, 50]],
  ];

  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  }

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
  }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecCount) {
    const gen = rsGenerator(ecCount);
    const buf = new Uint8Array(data.length + ecCount);
    buf.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = buf[i];
      if (coef !== 0) {
        for (let j = 1; j < gen.length; j++) {
          buf[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return buf.slice(data.length);
  }

  function chooseVersion(byteLen) {
    for (let v = 1; v < VERSIONS.length; v++) {
      const countBits = v <= 9 ? 8 : 16;
      const neededBytes = Math.ceil((4 + countBits + byteLen * 8) / 8);
      if (neededBytes <= VERSIONS[v][0]) return v;
    }
    throw new Error('QR 코드에 담기에는 주소가 너무 깁니다.');
  }

  function buildCodewords(bytes, version) {
    const [dataCapacity, ecPerBlock, groups] = VERSIONS[version];
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

    const maxBits = dataCapacity * 8;
    const term = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < term; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      data.push(b);
    }
    const pads = [0xec, 0x11];
    for (let i = 0; data.length < dataCapacity; i++) data.push(pads[i & 1]);

    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const [count, size] of groups) {
      for (let i = 0; i < count; i++) {
        const block = Uint8Array.from(data.slice(offset, offset + size));
        offset += size;
        dataBlocks.push(block);
        ecBlocks.push(rsRemainder(block, ecPerBlock));
      }
    }

    const result = [];
    const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
    for (let i = 0; i < maxDataLen; i++) {
      for (const b of dataBlocks) if (i < b.length) result.push(b[i]);
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (const b of ecBlocks) result.push(b[i]);
    }
    return result;
  }

  function formatBits(mask) {
    // ECC Level M = 00
    const data = (0b00 << 3) | mask;
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) {
      if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function versionBits(version) {
    let rem = version << 12;
    for (let i = 17; i >= 12; i--) {
      if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
    }
    return (version << 12) | rem;
  }

  function makeBaseMatrix(version) {
    const size = version * 4 + 17;
    const mod = Array.from({ length: size }, () => new Uint8Array(size));
    const func = Array.from({ length: size }, () => new Uint8Array(size));
    const set = (r, c, dark) => {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        mod[r][c] = dark ? 1 : 0;
        func[r][c] = 1;
      }
    };

    const finder = (row, col) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = row + dr;
          const c = col + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          const dark =
            dr >= 0 &&
            dr <= 6 &&
            dc >= 0 &&
            dc <= 6 &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          set(r, c, dark);
        }
      }
    };
    finder(0, 0);
    finder(0, size - 7);
    finder(size - 7, 0);

    for (let i = 8; i < size - 8; i++) {
      set(6, i, i % 2 === 0);
      set(i, 6, i % 2 === 0);
    }

    const centers = VERSIONS[version][3];
    const firstCenter = centers[0];
    const lastCenter = centers[centers.length - 1];
    for (const r of centers) {
      for (const c of centers) {
        if (
          (r === firstCenter && c === firstCenter) ||
          (r === firstCenter && c === lastCenter) ||
          (r === lastCenter && c === firstCenter)
        )
          continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dist = Math.max(Math.abs(dr), Math.abs(dc));
            set(r + dr, c + dc, dist === 2 || dist === 0);
          }
        }
      }
    }

    // Reserve format areas + dark module
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        set(8, i, false);
        set(i, 8, false);
      }
    }
    for (let i = 0; i < 8; i++) set(8, size - 1 - i, false);
    for (let i = 0; i < 7; i++) set(size - 1 - i, 8, false);
    set(4 * version + 9, 8, true);

    if (version >= 7) {
      const vb = versionBits(version);
      for (let i = 0; i < 18; i++) {
        const bit = ((vb >>> i) & 1) === 1;
        const a = Math.floor(i / 3);
        const b = size - 11 + (i % 3);
        set(a, b, bit);
        set(b, a, bit);
      }
    }

    return { size, mod, func };
  }

  function applyFormat(mod, size, mask) {
    const bits = formatBits(mask);
    for (let i = 0; i <= 5; i++) mod[8][i] = (bits >>> (14 - i)) & 1;
    mod[8][7] = (bits >>> 8) & 1;
    mod[8][8] = (bits >>> 7) & 1;
    mod[7][8] = (bits >>> 6) & 1;
    for (let i = 9; i < 15; i++) mod[14 - i][8] = (bits >>> (14 - i)) & 1;

    for (let i = 0; i < 8; i++) mod[8][size - 1 - i] = (bits >>> i) & 1;
    for (let i = 0; i < 7; i++) mod[size - 1 - i][8] = (bits >>> (14 - i)) & 1;
  }

  const MASKS = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];

  function penalty(mod, size) {
    let score = 0;
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let c = 1; c < size; c++) {
        if (mod[r][c] === mod[r][c - 1]) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (let c = 0; c < size; c++) {
      let run = 1;
      for (let r = 1; r < size; r++) {
        if (mod[r][c] === mod[r - 1][c]) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = mod[r][c];
        if (v === mod[r][c + 1] && v === mod[r + 1][c] && v === mod[r + 1][c + 1]) score += 3;
      }
    }
    let dark = 0;
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) dark += mod[r][c];
    score += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
    return score;
  }

  function encode(text) {
    const bytes = new TextEncoder().encode(String(text));
    const version = chooseVersion(bytes.length);
    const codewords = buildCodewords(bytes, version);
    const base = makeBaseMatrix(version);
    const { size, func } = base;

    const raw = base.mod.map((row) => Uint8Array.from(row));
    let bitIndex = 0;
    const totalBits = codewords.length * 8;
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      const upward = ((size - 1 - col) >> 1) % 2 === 0;
      for (let i = 0; i < size; i++) {
        const r = upward ? size - 1 - i : i;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (func[r][c]) continue;
          let bit = 0;
          if (bitIndex < totalBits) {
            bit = (codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1;
            bitIndex++;
          }
          raw[r][c] = bit;
        }
      }
    }

    let best = null;
    let bestScore = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      const candidate = raw.map((row) => Uint8Array.from(row));
      const fn = MASKS[mask];
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!func[r][c] && fn(r, c)) candidate[r][c] ^= 1;
        }
      }
      applyFormat(candidate, size, mask);
      const s = penalty(candidate, size);
      if (s < bestScore) {
        bestScore = s;
        best = candidate;
      }
    }

    return { version, size, modules: best };
  }

  function toSvg(text, label = '휴대폰 연동 QR 코드') {
    const { size, modules } = encode(text);
    const quiet = 4;
    const dim = size + quiet * 2;
    const parts = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (modules[r][c]) parts.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
    const safeLabel = String(label).replace(/[&<>"']/g, '');
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" ` +
      `shape-rendering="crispEdges" role="img" aria-label="${safeLabel}">` +
      `<rect width="${dim}" height="${dim}" fill="#ffffff"/>` +
      `<path d="${parts.join('')}" fill="#111827"/></svg>`
    );
  }

  return { encode, toSvg };
});
