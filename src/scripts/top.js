// トップのドットマトリクス：KV（灰色の点の面にホロの光が流れる）と、プロジェクトのアイコン
// どちらも12fps。動きを減らす設定では、最初の1枚だけ描いて止める
import { bayer, holo, LIGHT, DARK } from '../lib/dots.js'

const FPS = 12, CELL = 6
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
const dark = matchMedia('(prefers-color-scheme: dark)')
const theme = () => (dark.matches ? DARK : LIGHT)
let t = 0

function fit(el) {
  const dpr = devicePixelRatio || 1, w = el.clientWidth, h = el.clientHeight
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr)
    el.height = Math.round(h * dpr)
  }
  const ctx = el.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  return { ctx, w, h }
}

// 値ノイズ（格子点に乱数を置き、なめらかにつなぐ）。0〜1
function noise(x, y) {
  const h = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v) }
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy)
  const a = h(i, j) + (h(i + 1, j) - h(i, j)) * u, b = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * u
  return a + (b - a) * v
}

// ---- KV：巨大なノイズの一部が見えている。ノイズは右へゆっくり流れ、細かい層は少し速く流れて形がゆっくり変わる ----
const kv = document.getElementById('kv')
// ノイズの大きさは、KVの幅が1104pxのときを基準に幅に比例させる。狭い画面でも同じ数の山と谷が入り、灰色一面になりにくい
const BASE = 1104
const scale = () => (kv ? kv.clientWidth / BASE : 1)
// x・yは基準の幅での座標
const field = (x, y, t) => 0.65 * noise((x - t * 1.1) / 520, y / 520) + 0.35 * noise((x - t * 1.8) / 230 + 5.2, y / 230 + 1.3)
const lit = (n) => { const s = Math.max(0, Math.min(1, (n - 0.42) / 0.3)); return s * s * (3 - 2 * s) }
// 開くたびにランダムな時刻から始める。光がほとんど見えない時刻に当たったときだけ、3割以上に光が入るところまで進める
function startTime() {
  if (!kv) return 0
  const k = scale(), w = kv.clientWidth / k, h = kv.clientHeight / k, r = Math.floor(Math.random() * 20000)
  for (let t0 = r; t0 < r + 20000; t0 += 40) {
    let on = 0, all = 0
    for (let y = 0; y < h; y += 24) for (let x = 0; x < w; x += 24, all++) if (lit(field(x, y, t0)) > 0.18) on++
    if (on >= all * 0.3) return t0
  }
  return r
}

// 引っぱる：マウスを上で動かすか、指を置いたまま動かすと、模様が遅れて重たそうについてくる。
// 位置はどちらも画面の上の座標で見る。スマホではスクロールを止めず（passiveで見るだけ）、スクロールで指が画面の上を動いた分も効く。
// マウスはホイールでスクロールしただけでは動かない
const pull = { x: 0, y: 0, tx: 0, ty: 0, last: null }
const grab = (x, y) => { pull.last = [x, y] }
function drag(x, y) {
  if (!pull.last) return
  pull.tx += x - pull.last[0]
  pull.ty += y - pull.last[1]
  pull.last = [x, y]
}
const release = () => { pull.last = null }
// 目標との差を1コマで1割ずつ詰める（12fpsで、7割ほど追いつくのに約1秒）
function stepPull() {
  pull.x += (pull.tx - pull.x) * 0.1
  pull.y += (pull.ty - pull.y) * 0.1
}
if (kv && !reduce) {
  kv.addEventListener('touchstart', (e) => grab(e.touches[0].clientX, e.touches[0].clientY), { passive: true })
  kv.addEventListener('touchmove', (e) => drag(e.touches[0].clientX, e.touches[0].clientY), { passive: true })
  kv.addEventListener('touchend', release, { passive: true })
  kv.addEventListener('touchcancel', release, { passive: true })
  kv.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && grab(e.clientX, e.clientY))
  kv.addEventListener('pointermove', (e) => e.pointerType === 'mouse' && drag(e.clientX, e.clientY))
  kv.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && release())
}

function drawKV() {
  if (!kv) return
  const { ctx, w, h } = fit(kv), c = theme(), tone = t / 480, k = scale()
  const cols = Math.floor(w / CELL), rows = Math.floor(h / CELL)
  const ox = Math.floor((w - cols * CELL) / 2), oy = Math.floor((h - rows * CELL) / 2)
  ctx.clearRect(0, 0, w, h)
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = ox + i * CELL, y = oy + j * CELL, th = bayer(i, j), px = (x - pull.x) / k, py = (y - pull.y) / k
    const n = field(px, py, t), I = lit(n)
    if (0.2 + I * 0.95 <= th) continue
    ctx.fillStyle = I > 0.6 && th > 1.45 - I ? c.glint : I > 0.18 ? holo(n * 4 + px / 900 + (1 - I) * 1.6, tone, c.holoL) : c.base
    ctx.fillRect(x, y, CELL - 1, CELL - 1)
  }
}

// ---- カード：アイコンは小さなホロ箔。模様はプロジェクトごとに違う（斜めの縞・中心から広がる輪・うねる波） ----
const tiles = [...document.querySelectorAll('.tile-box canvas')].map((canvas, k) => ({ canvas, kind: k % 3, tone: k * 2.1, phase: k * 2 }))

// 座標はアイコン1辺＝20の単位
function pattern(tile, u, v) {
  const ph = tile.phase
  let s
  if (tile.kind === 0) s = Math.sin(u * 0.25 + v * 0.17 - ph)
  else if (tile.kind === 1) s = Math.sin(Math.hypot(u + 14, v - 10) * 0.34 - ph * 1.3)
  else s = Math.sin(u * 0.18 + 1.8 * Math.sin(v * 0.18 + ph * 0.3) - ph * 0.8)
  return 0.5 + 0.5 * s
}

function drawTile(tile) {
  const { ctx, w } = fit(tile.canvas), c = theme(), n = Math.round(w / CELL), unit = 20 / n
  ctx.clearRect(0, 0, w, w)
  if (!reduce) tile.phase += 0.035
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = i * unit, v = j * unit
    if (pattern(tile, u, v) <= bayer(i, j) * 0.9) continue
    ctx.fillStyle = holo(tile.tone + Math.max(-0.3, Math.min(0.9, (u + v) / 45)), 0, c.holoL)
    ctx.fillRect(i * CELL, j * CELL, CELL - 1, CELL - 1)
  }
}

t = startTime()
function tick() {
  stepPull()
  drawKV()
  tiles.forEach(drawTile)
  t += 1
}
tick()
// 動きを減らす設定では、最初の1枚のまま。色の設定が変わったときと画面の幅が変わったときだけ描き直す
if (!reduce) setInterval(tick, 1000 / FPS)
else {
  dark.addEventListener('change', tick)
  addEventListener('resize', tick)
}
