/**
 * Zero-dependency PNG icon generator for Butterbean's Café: The Ultimate Choice
 * Run via: node generate-icons.js
 */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(size, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA

  const stride = 1 + size * 4;
  const raw = Buffer.alloc(size * stride);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0; // filter: None
    rgba.copy(raw, y * stride + 1, y * size * 4, (y + 1) * size * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, makeChunk("IHDR", ihdr), makeChunk("IDAT", idat), makeChunk("IEND", Buffer.alloc(0))]);
}

const clamp255 = v => Math.max(0, Math.min(255, Math.round(v)));
const dist = (x1, y1, x2, y2) => Math.hypot(x1 - x2, y1 - y2);

function inRoundedRect(nx, ny, r) {
  const cx = Math.max(r, Math.min(1 - r, nx));
  const cy = Math.max(r, Math.min(1 - r, ny));
  return dist(nx, ny, cx, cy) <= r;
}

function drawCupcakeIcon(size, maskable) {
  const rgba = Buffer.alloc(size * size * 4);
  const scale = maskable ? 0.74 : 0.96;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;
      const off = (y * size + x) * 4;

      if (!maskable && !inRoundedRect(nx, ny, 0.2)) {
        rgba[off + 3] = 0;
        continue;
      }

      // Base dark plum gradient + soft pink center glow
      const gDist = dist(nx, ny, 0.5, 0.42);
      const glow = Math.max(0, 1 - gDist / 0.55);
      let r = 26 + 18 * ny + 55 * glow * glow;
      let g = 21 + 6 * ny + 18 * glow * glow;
      let b = 39 + 29 * ny + 48 * glow * glow;
      const blend = (cr, cg, cb, a) => {
        r = r * (1 - a) + cr * a;
        g = g * (1 - a) + cg * a;
        b = b * (1 - a) + cb * a;
      };

      // Scaled cupcake coordinates
      const px = (nx - 0.5) / scale + 0.5;
      const py = (ny - 0.5) / scale + 0.5;

      // Subtle glowing halo ring
      const ringD = dist(px, py, 0.5, 0.52);
      if (ringD > 0.365 && ringD < 0.39) {
        blend(255, 209, 102, 0.55);
      }

      // Wrapper trapezoid (y: 0.55..0.83)
      if (py >= 0.55 && py <= 0.83) {
        const t = (py - 0.55) / (0.83 - 0.55);
        const halfW = 0.215 * (1 - t) + 0.145 * t;
        if (Math.abs(px - 0.5) <= halfW) {
          const flute = Math.sin(((px - 0.5) / halfW) * Math.PI * 3.5);
          if (flute > 0.15) blend(245, 190, 92, 1);
          else blend(214, 145, 58, 1);
          if (py < 0.58) blend(90, 40, 20, 0.25); // shadow under frosting
        }
      }

      // Strawberry frosting dome + 3 scalloped puffs
      const inDome = ((px - 0.5) / 0.24) ** 2 + ((py - 0.49) / 0.19) ** 2 <= 1 && py <= 0.56;
      const inPuffs =
        dist(px, py, 0.32, 0.535) <= 0.085 ||
        dist(px, py, 0.50, 0.555) <= 0.095 ||
        dist(px, py, 0.68, 0.535) <= 0.085;
      const inSwirl = ((px - 0.5) / 0.15) ** 2 + ((py - 0.37) / 0.11) ** 2 <= 1;

      if (inDome || inPuffs || inSwirl) {
        blend(255, 119, 183, 1);
        if (py < 0.44 && px > 0.33 && px < 0.60) blend(255, 196, 224, 0.55); // soft sheen
        if (py > 0.56) blend(210, 68, 136, 0.45); // lower shading
      }

      // Sprinkles (gold, mint, cyan)
      const sprinkles = [
        [0.37, 0.45, 255, 209, 102],
        [0.62, 0.46, 94, 242, 165],
        [0.46, 0.49, 87, 217, 255],
        [0.56, 0.39, 255, 209, 102],
        [0.42, 0.38, 255, 248, 252]
      ];
      for (const [sx, sy, sr, sg, sb] of sprinkles) {
        if (dist(px, py, sx, sy) <= 0.022) blend(sr, sg, sb, 1);
      }

      // Cherry on top + specular dot
      if (dist(px, py, 0.5, 0.255) <= 0.072) {
        blend(255, 46, 99, 1);
        if (dist(px, py, 0.475, 0.232) <= 0.022) blend(255, 232, 240, 0.9);
      }

      rgba[off] = clamp255(r);
      rgba[off + 1] = clamp255(g);
      rgba[off + 2] = clamp255(b);
      rgba[off + 3] = 255;
    }
  }
  return encodePng(size, rgba);
}

const outDir = path.join(__dirname, "icons");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "icon-192.png"), drawCupcakeIcon(192, false));
fs.writeFileSync(path.join(outDir, "icon-512.png"), drawCupcakeIcon(512, false));
fs.writeFileSync(path.join(outDir, "icon-512-maskable.png"), drawCupcakeIcon(512, true));
console.log("Generated icons/icon-192.png, icons/icon-512.png, and icons/icon-512-maskable.png");