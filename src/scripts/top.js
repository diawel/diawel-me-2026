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
const field = (x, y, t) => 0.65 * noise((x - t * 1.1) / 520, y / 520) + 0.35 * noise((x - t * 1.8) / 230 + 5.2, y / 230 + 1.3)
const lit = (n) => { const s = Math.max(0, Math.min(1, (n - 0.42) / 0.3)); return s * s * (3 - 2 * s) }
// 幅が狭いとノイズの暗いところだけが見えて、灰色一面から始まることがある。
// 開くたびにランダムな時刻を選び、そこから見えている範囲の3割以上に光が入る時刻まで進めて始める
function startTime() {
  if (!kv) return 0
  const w = kv.clientWidth, h = kv.clientHeight, r = Math.floor(Math.random() * 20000)
  for (let t0 = r; t0 < r + 20000; t0 += 40) {
    let on = 0, all = 0
    for (let y = 0; y < h; y += 24) for (let x = 0; x < w; x += 24, all++) if (lit(field(x, y, t0)) > 0.18) on++
    if (on >= all * 0.3) return t0
  }
  return 0
}

// 引っぱる：触れたまま動かすと、模様がその分だけ指（マウス）についてくる。離すと勢いが残り、だんだん元の流れに戻る。
// スマホではスクロールを止めない。passiveで指の動きを見るだけなので、縦に流すとページと一緒に動いて模様はほぼ動かず、
// 横に動いた分だけが効く（pageX・pageYはスクロールしても指とページが一緒に動く限り変わらない）
const pull = { x: 0, y: 0, vx: 0, vy: 0, ax: 0, ay: 0, held: false, last: null }
function grab(x, y) { pull.held = true; pull.last = [x, y]; pull.ax = pull.ay = 0 }
function drag(x, y) {
  if (!pull.held) return
  pull.ax += x - pull.last[0]
  pull.ay += y - pull.last[1]
  pull.last = [x, y]
}
function release() { pull.held = false }
function stepPull() {
  // 離す直前のコマで動いた分も使う（そのコマの動きが離したあとの勢いになる）
  if (pull.held || pull.ax || pull.ay) {
    pull.x += pull.ax; pull.y += pull.ay
    // 勢いは1コマ4マスまで（勢いよく払っても、光が画面の外へ飛んでいかないように）
    const cap = (v) => Math.max(-24, Math.min(24, v))
    pull.vx = cap(pull.ax); pull.vy = cap(pull.ay); pull.ax = pull.ay = 0
    return
  } else {
    pull.vx *= 0.8; pull.vy *= 0.8
  }
  pull.x += pull.vx; pull.y += pull.vy
}
if (kv && !reduce) {
  kv.addEventListener('touchstart', (e) => grab(e.touches[0].pageX, e.touches[0].pageY), { passive: true })
  kv.addEventListener('touchmove', (e) => drag(e.touches[0].pageX, e.touches[0].pageY), { passive: true })
  kv.addEventListener('touchend', release, { passive: true })
  kv.addEventListener('touchcancel', release, { passive: true })
  kv.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button) return
    kv.setPointerCapture(e.pointerId)
    kv.classList.add('held')
    grab(e.pageX, e.pageY)
  })
  kv.addEventListener('pointermove', (e) => e.pointerType === 'mouse' && drag(e.pageX, e.pageY))
  for (const type of ['pointerup', 'pointercancel']) kv.addEventListener(type, (e) => {
    if (e.pointerType !== 'mouse') return
    kv.classList.remove('held')
    release()
  })
}

function drawKV() {
  if (!kv) return
  const { ctx, w, h } = fit(kv), c = theme(), tone = t / 480
  const cols = Math.floor(w / CELL), rows = Math.floor(h / CELL)
  const ox = Math.floor((w - cols * CELL) / 2), oy = Math.floor((h - rows * CELL) / 2)
  ctx.clearRect(0, 0, w, h)
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = ox + i * CELL, y = oy + j * CELL, th = bayer(i, j), px = x - pull.x, py = y - pull.y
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
