// ウィジェット用のアイコンを描いて、グレースケールの PNG にする(外部ライブラリなし)。
// G2 は緑一色の表示で、黒(透明)は消灯、白ほど明るく光る。
// 実行: node widget-backend/icons.mjs <出力フォルダ>
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// ---- PNG(8bit グレースケール) ----

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

/** gray: Uint8Array(w*h) 0=黒 255=白 */
export function encodePng(gray, w, h) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 0 // grayscale
  const raw = Buffer.alloc((w + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w + 1)] = 0 // filter: none
    for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = gray[y * w + x]
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// ---- 描画(座標は 0〜1。細かく描いて縮めることで縁をなめらかにする) ----

const SS = 8

class Canvas {
  constructor(size) {
    this.size = size
    this.n = size * SS
    this.buf = new Float32Array(this.n * this.n)
  }
  /** 形(inside(x,y) が true の所)を値 v で塗る。v=0 で消す */
  fill(inside, v = 1, box = [0, 0, 1, 1]) {
    const n = this.n
    const x0 = Math.max(0, Math.floor(box[0] * n))
    const y0 = Math.max(0, Math.floor(box[1] * n))
    const x1 = Math.min(n, Math.ceil(box[2] * n))
    const y1 = Math.min(n, Math.ceil(box[3] * n))
    for (let py = y0; py < y1; py++) {
      const y = (py + 0.5) / n
      for (let px = x0; px < x1; px++) {
        const x = (px + 0.5) / n
        if (inside(x, y)) this.buf[py * n + px] = v
      }
    }
  }
  disk(cx, cy, r, v = 1) {
    this.fill((x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r, v, [cx - r, cy - r, cx + r, cy + r])
  }
  rect(x0, y0, x1, y1, v = 1) {
    this.fill(() => true, v, [x0, y0, x1, y1])
  }
  /** 太さ w の線(両端は丸) */
  line(ax, ay, bx, by, w, v = 1) {
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy || 1e-9
    const r = w / 2
    this.fill(
      (x, y) => {
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2))
        return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 <= r * r
      },
      v,
      [Math.min(ax, bx) - r, Math.min(ay, by) - r, Math.max(ax, bx) + r, Math.max(ay, by) + r],
    )
  }
  polygon(pts, v = 1) {
    const xs = pts.map((p) => p[0])
    const ys = pts.map((p) => p[1])
    this.fill(
      (x, y) => {
        let inside = false
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [xi, yi] = pts[i]
          const [xj, yj] = pts[j]
          if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
        }
        return inside
      },
      v,
      [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    )
  }
  toGray() {
    const s = this.size
    const out = new Uint8Array(s * s)
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        let sum = 0
        for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) sum += this.buf[(y * SS + j) * this.n + x * SS + i]
        out[y * s + x] = Math.round((sum / (SS * SS)) * 255)
      }
    }
    return out
  }
}

// ---- 部品 ----

/** 雲。stroke>0 なら輪郭だけ、0 なら塗りつぶし。gap>0 なら周りを消して後ろの物と離す */
function cloud(c, cx, cy, s, stroke, gap = 0) {
  // d だけ内側(負なら外側)に縮めた雲の形を、値 v で塗る
  const shape = (d, v) => {
    c.disk(cx - 0.2 * s, cy + 0.06 * s, 0.17 * s - d, v)
    c.disk(cx + 0.01 * s, cy - 0.06 * s, 0.25 * s - d, v)
    c.disk(cx + 0.22 * s, cy + 0.07 * s, 0.16 * s - d, v)
    c.rect(cx - 0.2 * s, cy + 0.06 * s - (0.1 * s - d), cx + 0.22 * s, cy + 0.23 * s - d, v)
  }
  if (gap > 0) shape(-gap, 0)
  shape(0, 1)
  if (stroke > 0) shape(stroke, 0)
}

function sun(c, cx, cy, r, stroke, rays = 8) {
  if (stroke > 0) {
    c.disk(cx, cy, r, 1)
    c.disk(cx, cy, r - stroke, 0)
  } else {
    c.disk(cx, cy, r, 1)
  }
  const w = stroke > 0 ? stroke : r * 0.32
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2
    c.line(cx + Math.cos(a) * r * 1.4, cy + Math.sin(a) * r * 1.4, cx + Math.cos(a) * r * 1.85, cy + Math.sin(a) * r * 1.85, w)
  }
}

// ---- アイコン(大: 天気 / 小: 日の出・日の入り・傘) ----

const BIG_STROKE = 0.065

export const ICONS = {
  /** 晴れ */
  sun(size) {
    const c = new Canvas(size)
    sun(c, 0.5, 0.5, 0.2, BIG_STROKE)
    return c
  },
  /** 晴れときどきくもり */
  partly(size) {
    const c = new Canvas(size)
    sun(c, 0.36, 0.36, 0.15, BIG_STROKE)
    cloud(c, 0.56, 0.6, 0.78, BIG_STROKE, 0.06)
    return c
  },
  /** くもり */
  cloud(size) {
    const c = new Canvas(size)
    cloud(c, 0.5, 0.5, 1.0, BIG_STROKE)
    return c
  },
  /** 雨 */
  rain(size) {
    const c = new Canvas(size)
    cloud(c, 0.5, 0.36, 0.9, BIG_STROKE)
    for (const x of [0.32, 0.5, 0.68]) c.line(x + 0.03, 0.7, x - 0.05, 0.9, BIG_STROKE)
    return c
  },
  /** 雪 */
  snow(size) {
    const c = new Canvas(size)
    cloud(c, 0.5, 0.36, 0.9, BIG_STROKE)
    for (const [x, y] of [
      [0.32, 0.74],
      [0.5, 0.86],
      [0.68, 0.74],
    ]) {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI
        c.line(x - Math.cos(a) * 0.055, y - Math.sin(a) * 0.055, x + Math.cos(a) * 0.055, y + Math.sin(a) * 0.055, 0.035)
      }
    }
    return c
  },
  /** 雷 */
  thunder(size) {
    const c = new Canvas(size)
    cloud(c, 0.5, 0.36, 0.9, BIG_STROKE)
    c.polygon([
      [0.54, 0.6],
      [0.38, 0.8],
      [0.5, 0.8],
      [0.44, 0.96],
      [0.64, 0.74],
      [0.52, 0.74],
      [0.6, 0.6],
    ])
    return c
  },
  /** 霧 */
  fog(size) {
    const c = new Canvas(size)
    cloud(c, 0.5, 0.32, 0.8, BIG_STROKE)
    c.line(0.2, 0.7, 0.8, 0.7, BIG_STROKE)
    c.line(0.28, 0.84, 0.72, 0.84, BIG_STROKE)
    return c
  },
  /** 日の出(小) */
  sunrise(size) {
    const c = new Canvas(size)
    horizonSun(c)
    arrow(c, 0.16, 0.84, 0.04, true)
    return c
  },
  /** 日の入り(小) */
  sunset(size) {
    const c = new Canvas(size)
    horizonSun(c)
    arrow(c, 0.16, 0.0, 0.8, false)
    return c
  },
  /** 傘(小) */
  umbrella(size) {
    const c = new Canvas(size)
    // 傘の布: 上半分の円から、下を3つの小さな半円でへこませる
    c.fill((x, y) => y <= 0.5 && (x - 0.5) ** 2 + (y - 0.5) ** 2 <= 0.42 ** 2, 1, [0, 0, 1, 0.5])
    for (const x of [0.22, 0.5, 0.78]) c.disk(x, 0.52, 0.14, 0)
    c.line(0.5, 0.36, 0.5, 0.82, 0.11)
    // 持ち手(J の字)
    c.fill((x, y) => {
      const d = Math.hypot(x - 0.36, y - 0.82)
      return y >= 0.82 && d <= 0.195 && d >= 0.085
    }, 1, [0.1, 0.8, 0.6, 1])
    return c
  },
}

function horizonSun(c) {
  // 地平線と、上半分だけの太陽(右に寄せ、左に矢印を置く)
  c.fill((x, y) => y <= 0.8 && (x - 0.62) ** 2 + (y - 0.8) ** 2 <= 0.34 ** 2, 1, [0.28, 0.46, 0.96, 0.8])
  c.rect(0, 0.86, 1, 1)
}

/** 縦の矢印。up=true で上向き(from が下端、to が先端) */
function arrow(c, x, from, to, up) {
  const dir = up ? 1 : -1
  c.line(x, from, x, to + dir * 0.2, 0.14)
  c.polygon([
    [x - 0.17, to + dir * 0.26],
    [x + 0.17, to + dir * 0.26],
    [x, to],
  ])
}

/** 天気の大アイコンの大きさ(px)と、小アイコンの大きさ(px) */
export const BIG = 84
export const SMALL = 24

export const BIG_ICONS = ['sun', 'partly', 'cloud', 'rain', 'snow', 'thunder', 'fog']
export const SMALL_ICONS = ['sunrise', 'sunset', 'umbrella']

export function renderIcon(name) {
  const size = BIG_ICONS.includes(name) ? BIG : SMALL
  const gray = ICONS[name](size).toGray()
  return encodePng(gray, size, size)
}

// コマンドとして実行されたときは、全部の PNG を書き出す
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const out = process.argv[2] ?? 'icons'
  mkdirSync(out, { recursive: true })
  for (const name of [...BIG_ICONS, ...SMALL_ICONS]) {
    writeFileSync(join(out, `${name}.png`), renderIcon(name))
    console.log(`${out}/${name}.png`)
  }
}
