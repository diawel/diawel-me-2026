// トップのドットマトリクス：KV（灰色の点の面にホロの光が流れる）と、プロジェクトのアイコン（触れると模様が液になってカードへ広がる）
// どちらも12fps。動きを減らす設定では、最初の1枚だけ描いて止める（カードの波も出さない）
import { bayer, holo, LIGHT, DARK } from '../lib/dots.js'

const FPS = 12, CELL = 6, SPREAD = 16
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
function drawKV() {
  if (!kv) return
  const { ctx, w, h } = fit(kv), c = theme(), tone = t / 480
  const cols = Math.floor(w / CELL), rows = Math.floor(h / CELL)
  const ox = Math.floor((w - cols * CELL) / 2), oy = Math.floor((h - rows * CELL) / 2)
  ctx.clearRect(0, 0, w, h)
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = ox + i * CELL, y = oy + j * CELL, th = bayer(i, j)
    const n = 0.65 * noise((x - t * 1.1) / 520, y / 520) + 0.35 * noise((x - t * 1.8) / 230 + 5.2, y / 230 + 1.3)
    const s = Math.max(0, Math.min(1, (n - 0.42) / 0.3)), I = s * s * (3 - 2 * s)
    if (0.2 + I * 0.95 <= th) continue
    ctx.fillStyle = I > 0.6 && th > 1.45 - I ? c.glint : I > 0.18 ? holo(n * 4 + x / 900 + (1 - I) * 1.6, tone, c.holoL) : c.base
    ctx.fillRect(x, y, CELL - 1, CELL - 1)
  }
}

// ---- カード：アイコンは小さなホロ箔。触れると、アイコンの模様が液になってカード全体へ一度だけ染み広がる ----
const tiles = [...document.querySelectorAll('.card')].map((li, k) => ({
  li, canvas: li.querySelector('canvas'), iconEl: li.querySelector('.tile-box'),
  waves: [], geo: null, kind: k % 3, tone: k * 2.1, seed: k * 1.7 + 0.3, phase: k * 2,
}))

// 模様はプロジェクトごとに違う（斜めの縞・中心から広がる輪・うねる波）。座標はアイコン1辺＝20の単位
function pattern(tile, u, v) {
  const ph = tile.phase
  let s
  if (tile.kind === 0) s = Math.sin(u * 0.25 + v * 0.17 - ph)
  else if (tile.kind === 1) s = Math.sin(Math.hypot(u + 14, v - 10) * 0.34 - ph * 1.3)
  else s = Math.sin(u * 0.18 + 1.8 * Math.sin(v * 0.18 + ph * 0.3) - ph * 0.8)
  return 0.5 + 0.5 * s
}

function geometry(tile, w, h) {
  const cols = Math.ceil(w / CELL), rows = Math.ceil(h / CELL), N = cols * rows
  const cr = tile.canvas.getBoundingClientRect(), br = tile.iconEl.getBoundingClientRect()
  // 格子の原点をアイコンの左上に合わせる
  const ox = (((br.left - cr.left) % CELL) + CELL) % CELL, oy = (((br.top - cr.top) % CELL) + CELL) % CELL
  const ix = Math.round((br.left - cr.left - ox) / CELL), iy = Math.round((br.top - cr.top - oy) / CELL), n = Math.round(br.width / CELL)
  // カードの縁（角丸24pxの輪郭から2マス以内）。液は縁沿いに少し先に回り込み、いちばん外の1列だけが長く残る
  const sticky = new Uint8Array(N), Rr = 24
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = i * CELL + CELL / 2, y = j * CELL + CELL / 2
    const qx = Math.max(Rr - x, x - (w - Rr), 0), qy = Math.max(Rr - y, y - (h - Rr), 0)
    const inset = qx > 0 && qy > 0 ? Rr - Math.hypot(qx, qy) : Math.min(x, y, w - x, h - y)
    if (inset < CELL * 2) sticky[j * cols + i] = inset < CELL ? 2 : 1
  }
  const cost = new Float32Array(N)
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const nz = 0.5 + 0.5 * Math.sin(i * 0.31 + j * 0.9 + tile.seed) * Math.sin(i * 0.12 - j * 0.47 + tile.seed * 2)
    cost[j * cols + i] = 1 + nz * 2.4 + (sticky[j * cols + i] ? -0.6 : 0)
  }
  tile.geo = { w, h, cols, rows, ix, iy, n, ox, oy, sticky, cost, scale: 0 }
  // 速さはアイコンの中心から広がるときに揃える
  arrival(tile, (iy + (n >> 1)) * cols + ix + (n >> 1), new Float32Array(N))
}

// 到達時間：起点のマスから、場所ごとにむらのある「進みにくさ」で広がる（fast sweeping で解く）
function arrival(tile, c0, A) {
  const { cols, rows, cost } = tile.geo, N = cols * rows
  A.fill(1e9)
  if (c0 >= 0 && c0 < N) A[c0] = 0
  const relax = (i, j) => {
    const k = j * cols + i, c = cost[k]
    let best = A[k]
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue
      const ni = i + di, nj = j + dj
      if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) continue
      const v = A[nj * cols + ni] + c * (di && dj ? 1.414 : 1)
      if (v < best) best = v
    }
    A[k] = best
  }
  for (let s = 0; s < 3; s++) {
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) relax(i, j)
    for (let j = rows - 1; j >= 0; j--) for (let i = cols - 1; i >= 0; i--) relax(i, j)
    for (let j = 0; j < rows; j++) for (let i = cols - 1; i >= 0; i--) relax(i, j)
    for (let j = rows - 1; j >= 0; j--) for (let i = 0; i < cols; i++) relax(i, j)
  }
  let maxA = 1
  for (let k = 0; k < N; k++) if (A[k] < 1e9 && A[k] > maxA) maxA = A[k]
  if (!tile.geo.scale) tile.geo.scale = maxA
  for (let k = 0; k < N; k++) A[k] = (A[k] / tile.geo.scale) * SPREAD
  return A
}

function drawTile(tile) {
  const { ctx, w, h } = fit(tile.canvas), c = theme()
  if (!tile.geo || tile.geo.w !== w || tile.geo.h !== h) geometry(tile, w, h)
  const g = tile.geo
  for (const wv of tile.waves) if (!wv.A) {
    let c0 = (g.iy + (g.n >> 1)) * g.cols + g.ix + (g.n >> 1)
    if (wv.origin) {
      const cr = tile.canvas.getBoundingClientRect()
      const i = Math.max(0, Math.min(g.cols - 1, Math.floor((wv.origin[0] - cr.left - g.ox) / CELL)))
      const j = Math.max(0, Math.min(g.rows - 1, Math.floor((wv.origin[1] - cr.top - g.oy) / CELL)))
      c0 = j * g.cols + i
    }
    wv.A = arrival(tile, c0, new Float32Array(g.cols * g.rows))
  }
  ctx.clearRect(0, 0, w, h)
  if (!reduce) tile.phase += 0.035
  const unit = 20 / g.n
  for (let j = 0; j < g.rows; j++) for (let i = 0; i < g.cols; i++) {
    const k = j * g.cols + i, th = bayer(i, j)
    const inIcon = i >= g.ix && j >= g.iy && i < g.ix + g.n && j < g.iy + g.n
    const u = (i - g.ix) * unit, v = (j - g.iy) * unit, p = pattern(tile, u, v)
    // 重なった波のうち、いちばん濃く残っているものを使う
    let L = 0, dt = -1
    for (const wv of tile.waves) {
      const d = wv.f - wv.A[k]
      if (d < 0) continue
      const l = g.sticky[k] === 2 ? Math.max(1 - d / 6, 0.5 * (1 - d / 11)) : 1 - d / (g.sticky[k] ? 7 : 6)
      if (l > L) { L = l; dt = d }
    }
    const on = inIcon ? p > th * 0.9 : g.sticky[k] === 2 && dt > 3 ? L > th : p * Math.min(1, L * 1.8) > th * 0.9
    if (!on) continue
    // 波の先端の光はアイコンの外だけ
    ctx.fillStyle = !inIcon && L > 0 && dt < 1 && th > 0.55 ? c.glint : holo(tile.tone + Math.max(-0.3, Math.min(0.9, (u + v) / 45)), 0, c.holoL)
    ctx.fillRect(g.ox + i * CELL, g.oy + j * CELL, CELL - 1, CELL - 1)
  }
  for (const wv of tile.waves) wv.f += 1
  tile.waves = tile.waves.filter((wv) => wv.f <= SPREAD + 12)
}

// 液はポインタが入った場所から広がる（キーボードで選んだときはアイコンから）。触れるたびに新しい波を重ねる
if (!reduce) for (const tile of tiles) {
  const a = tile.li.querySelector('a')
  a.addEventListener('pointerenter', (e) => tile.waves.push({ f: 0, A: null, origin: [e.clientX, e.clientY] }))
  a.addEventListener('focus', () => tile.waves.push({ f: 0, A: null, origin: null }))
}

function tick() {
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
