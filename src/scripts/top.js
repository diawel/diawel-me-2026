// トップのドットマトリクス：KV（灰色の点の面にホロの光が流れる）と、プロジェクトのアイコン、カードに触れたときの字の点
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

// 引っぱる：触れたところが先に引きのばされ、遅れて全体がそこへ追いつき、伸びた形は揺れながら元に戻る。
// 全体のずれ（g）は、動いた分の合計（gx・gyの目標）へ1コマ3%ずつ追いつく（約3秒でほぼ追いつく）。
// 触れたところの先行分はマスごとの「ずれ」で持ち、バネで0へ戻りながら、となりのマスへ少しずつ伝わる（波の式）。
// 全体が追いつくのと先行分が戻るのがほぼ同じ速さなので、触れたところは引いた位置に留まり、ほかが後からついてくる。
// 位置はどちらも画面の上の座標で見る。スマホではスクロールを止めず（passiveで見るだけ）、スクロールで指が画面の上を動いた分も効く。
// マウスはホイールでスクロールしただけでは動かない
const R = 84 // 触れたところから効く半径（px）
const flow = { cols: 0, rows: 0, dx: null, dy: null, vx: null, vy: null, last: null, lamp: null, moves: [], gx: 0, gy: 0, tx: 0, ty: 0 }
const grab = (x, y) => { flow.last = [x, y]; flow.lamp = [x, y] }
function drag(x, y) {
  if (!flow.last) return
  flow.moves.push([x, y, x - flow.last[0], y - flow.last[1]])
  flow.last = [x, y]
  flow.lamp = [x, y]
}
const release = () => { flow.last = null }
function stepFlow() {
  const cols = Math.floor(kv.clientWidth / CELL), rows = Math.floor(kv.clientHeight / CELL), N = cols * rows
  if (cols !== flow.cols || rows !== flow.rows) {
    Object.assign(flow, { cols, rows, dx: new Float32Array(N), dy: new Float32Array(N), vx: new Float32Array(N), vy: new Float32Array(N) })
  }
  const { dx, dy, vx, vy } = flow
  // ポインタが動いた分を、近いマスほど強く足す
  if (flow.moves.length) {
    const rect = kv.getBoundingClientRect(), rc = Math.ceil(R / CELL)
    for (const [x, y, mx, my] of flow.moves) {
      flow.tx += mx; flow.ty += my
      const ci = Math.round((x - rect.left) / CELL), cj = Math.round((y - rect.top) / CELL)
      for (let j = Math.max(0, cj - rc); j <= Math.min(rows - 1, cj + rc); j++) for (let i = Math.max(0, ci - rc); i <= Math.min(cols - 1, ci + rc); i++) {
        const d2 = ((i - ci) ** 2 + (j - cj) ** 2) * CELL * CELL / (R * R)
        if (d2 >= 1) continue
        const f = (1 - d2) ** 2, q = j * cols + i
        dx[q] += mx * f; dy[q] += my * f
        vx[q] += mx * f * 0.15; vy[q] += my * f * 0.15
      }
    }
    flow.moves.length = 0
  }
  // つかめるのは歪みの半径まで。素早く動かして先行分が半径を超えたら、超えた分は滑って、つかむ場所がそこで替わる
  const lx = flow.tx - flow.gx, ly = flow.ty - flow.gy, L = Math.hypot(lx, ly)
  if (L > R) { flow.tx = flow.gx + (lx * R) / L; flow.ty = flow.gy + (ly * R) / L }
  flow.gx += (flow.tx - flow.gx) * 0.03
  flow.gy += (flow.ty - flow.gy) * 0.03
  // バネで戻す・となりへ伝える・減衰させる
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const q = j * cols + i
    const l = i ? q - 1 : q, r = i < cols - 1 ? q + 1 : q, u = j ? q - cols : q, d = j < rows - 1 ? q + cols : q
    vx[q] = (vx[q] + 0.12 * (dx[l] + dx[r] + dx[u] + dx[d] - 4 * dx[q]) - 0.012 * dx[q]) * 0.85
    vy[q] = (vy[q] + 0.12 * (dy[l] + dy[r] + dy[u] + dy[d] - 4 * dy[q]) - 0.012 * dy[q]) * 0.85
  }
  for (let q = 0; q < N; q++) {
    dx[q] = Math.max(-90, Math.min(90, dx[q] + vx[q]))
    dy[q] = Math.max(-90, Math.min(90, dy[q] + vy[q]))
  }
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

// ダークでは、ポインタのまわりを光らせる。描いた点をぼかして、まわりだけ切り抜き、スクリーンで重ねる（ホバーの光と同じ作り方。色は点の色のまま）。強さは4コマで付けて、離れると4コマで消す
const LAMP = 180 // 光の半径（px）
const BLUR = 10 // ぼかし（px）
const GAIN = 1.5 // 重ねる強さ（1を超える分は、もう1回重ねる）
let lampA = 0
const glow = document.createElement('canvas')
function drawKV() {
  if (!kv) return
  const { ctx, w, h } = fit(kv), c = theme(), tone = t / 480, k = scale()
  lampA = dark.matches && flow.last ? Math.min(1, lampA + 0.25) : Math.max(0, lampA - 0.25)
  const rect = kv.getBoundingClientRect(), lx = flow.lamp ? flow.lamp[0] - rect.left : 0, ly = flow.lamp ? flow.lamp[1] - rect.top : 0
  const cols = Math.floor(w / CELL), rows = Math.floor(h / CELL)
  const ox = Math.floor((w - cols * CELL) / 2), oy = Math.floor((h - rows * CELL) / 2)
  ctx.clearRect(0, 0, w, h)
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const q = j * cols + i, sx = flow.dx && flow.cols === cols ? flow.dx[q] : 0, sy = flow.dy && flow.cols === cols ? flow.dy[q] : 0
    const x = ox + i * CELL, y = oy + j * CELL, th = bayer(i, j), px = (x - flow.gx - sx) / k, py = (y - flow.gy - sy) / k
    const n = field(px, py, t), I = lit(n)
    if (0.2 + I * 0.95 <= th) continue
    ctx.fillStyle = I > 0.6 && th > 1.45 - I ? c.glint : I > 0.18 ? holo(n * 4 + px / 900 + (1 - I) * 1.6, tone, c.holoL) : c.base
    ctx.fillRect(x, y, CELL - 1, CELL - 1)
  }
  if (!lampA) return
  glow.width = kv.width
  glow.height = kv.height
  const g = glow.getContext('2d'), dpr = kv.width / w
  g.filter = `blur(${BLUR * dpr}px)`
  g.drawImage(kv, 0, 0)
  g.filter = 'none'
  g.globalCompositeOperation = 'destination-in'
  const m = g.createRadialGradient(lx * dpr, ly * dpr, 0, lx * dpr, ly * dpr, LAMP * dpr)
  m.addColorStop(0, `rgba(0,0,0,${lampA})`)
  m.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = m
  g.fillRect(0, 0, glow.width, glow.height)
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalCompositeOperation = 'screen'
  for (let a = GAIN; a > 0; a--) {
    ctx.globalAlpha = Math.min(1, a)
    ctx.drawImage(glow, 0, 0)
  }
  ctx.restore()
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

// ---- カード：触れると、字のかたちの点（KVと同じ6pxの格子）を灰色で敷く。ライトだけ（ダークはCSSの光） ----
// 左上から字の並びの順に、字をなぞるように4コマで出す。離すと、同じく左上から4コマで消す。
// 出ている間（出る途中と消える途中も）は、KVと同じ値ノイズの流れ（KVと同じ時刻 t）で字を1文字ずつずらしてから点に写し直す。ずれは場所でなめらかにつながるので、隣り合う字は同じ向きにずれる
const inks = new Map()
const AMP = 2 // 字をずらす幅（px、±）
const WARP = 70 // ずれの模様の大きさ（px）。小さいほど隣の字とばらばらになる
const DRIFT = 0.06 // 1コマで模様が流れる量
function inkPrep(row, canvas) {
  const cr = canvas.getBoundingClientRect(), cols = Math.ceil(cr.width / CELL), rows = Math.ceil(cr.height / CELL), S = 2
  const c = document.createElement('canvas')
  c.width = cols * CELL * S
  c.height = rows * CELL * S
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.scale(S, S)
  const walk = document.createTreeWalker(row.querySelector('.card-text'), NodeFilter.SHOW_TEXT), range = document.createRange(), chars = []
  for (let n; (n = walk.nextNode()); ) {
    const box = n.parentElement.getBoundingClientRect(), cs = getComputedStyle(n.parentElement)
    // canvasは375・540のような中間の太さを受け付けないので100刻みに丸める
    ctx.font = `${Math.round(cs.fontWeight / 100) * 100} ${cs.fontSize} ${cs.fontFamily}`
    const asc = ctx.measureText('Hg').fontBoundingBoxAscent
    for (let k = 0; k < n.length; k++) {
      range.setStart(n, k)
      range.setEnd(n, k + 1)
      const q = range.getBoundingClientRect()
      // 「…」で省いて見えていない字は入れない
      if (!q.width || q.left + q.width / 2 > box.right || q.top + q.height / 2 > box.bottom) continue
      const x0 = q.left - cr.left, y0 = q.top - cr.top
      chars.push({ ch: n.data[k], font: ctx.font, x: x0, y: y0 + asc, box: [x0, y0, x0 + q.width, y0 + q.height] })
    }
  }
  return { c, ctx, cols, rows, chars }
}
function inkRaster({ c, ctx, cols, rows, chars }, time) {
  ctx.clearRect(0, 0, c.width, c.height)
  for (const g of chars) {
    const [x0, y0, x1, y1] = g.box, mx = (x0 + x1) / 2 / WARP, my = (y0 + y1) / 2 / WARP
    const dx = Math.round(AMP * (2 * noise(mx + 3.1 + time * DRIFT, my) - 1))
    const dy = Math.round(AMP * (2 * noise(mx + 17.3, my + 9.2 - time * DRIFT) - 1))
    ctx.font = g.font
    ctx.fillText(g.ch, g.x + dx, g.y + dy)
  }
  const S = 2, px = ctx.getImageData(0, 0, c.width, c.height).data, W = c.width, CS = CELL * S, cells = []
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    let n = 0
    for (let y = j * CS; y < (j + 1) * CS && n < 3; y++) for (let x = i * CS; x < (i + 1) * CS; x++) if (px[(y * W + x) * 4 + 3] > 128 && ++n >= 3) break
    if (n < 3) continue
    // 出る順：マスの中心にいちばん近い字が、何文字目か。Bayerで少し混ぜて、段の境目をばらす
    const cx = (i + 0.5) * CELL, cy = (j + 0.5) * CELL
    let best = 0, bd = Infinity
    chars.forEach(({ box: [x0, y0, x1, y1] }, k) => {
      const d = Math.max(x0 - cx, 0, cx - x1) + Math.max(y0 - cy, 0, cy - y1)
      if (d < bd) { bd = d; best = k }
    })
    cells.push([i, j, 0.9 * (best / chars.length) + 0.08 * bayer(i, j)])
  }
  return cells
}
function inkGo(row, on) {
  let it = inks.get(row)
  if (!it) inks.set(row, (it = { canvas: row.querySelector('.ink'), L: 0, q: [] }))
  if (on || !it.prep) it.prep = inkPrep(row, it.canvas)
  // 出すときは 44%→75%→94%→100%、消すときは 56%→25%→6%→0%。途中で向きが変わったら残りの段だけ
  if (on && dark.matches) return
  it.out = !on
  it.q = reduce ? [on] : on ? [0.4375, 0.75, 0.9375, 1].filter((v) => v > it.L) : [0.5625, 0.25, 0.0625, 0].filter((v) => v < it.L)
  if (reduce) inkStep()
}
function inkStep() {
  for (const [row, it] of inks) {
    if (it.q.length) it.L = it.q.shift()
    const { ctx, w, h } = fit(it.canvas)
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--fill')
    if (it.L > 0) for (const [i, j, r] of inkRaster(it.prep, t)) if (it.out ? r >= 1 - it.L : r < it.L) ctx.fillRect(i * CELL, j * CELL, CELL - 1, CELL - 1)
    if (!it.L && !it.q.length) inks.delete(row)
  }
}
const inkHit = (e, on) => {
  const row = e.target.closest?.('a.row')
  if (!row || (e.relatedTarget && row.contains(e.relatedTarget))) return
  if (e.type.startsWith('focus') && on && !row.matches(':focus-visible')) return
  inkGo(row, on)
}
for (const [type, on] of [['pointerover', 1], ['pointerout', 0], ['focusin', 1], ['focusout', 0]]) document.addEventListener(type, (e) => inkHit(e, on))

t = startTime()
function tick() {
  if (kv && !reduce) stepFlow()
  drawKV()
  tiles.forEach(drawTile)
  inkStep()
  t += 1
}
tick()
// 動きを減らす設定では、最初の1枚のまま。色の設定が変わったときと画面の幅が変わったときだけ描き直す
if (!reduce) setInterval(tick, 1000 / FPS)
else {
  dark.addEventListener('change', tick)
  addEventListener('resize', tick)
}
