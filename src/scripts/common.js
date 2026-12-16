// すべてのページで動くもの：コピー、ページの遷移、faviconの動き
import { markCells, LIGHT, DARK } from '../lib/dots.js'

const reduce = matchMedia('(prefers-reduced-motion: reduce)')
const dark = matchMedia('(prefers-color-scheme: dark)')
const FPS = 12
const canHover = matchMedia('(hover: hover)')

// iOS Safariは、どこかにtouchstartがないと:activeが付かない
document.addEventListener('touchstart', () => {}, { passive: true })

// ---- コピー ----
// 塗り：今の値から目標までの残りの段だけを、1段1コマのアニメーションとして一度かける。
// CSSのtransitionだと、途中で戻すときに戻りの時間が詰められて滑らかに見えるので使わない
function fillTo(t, on) {
  const now = parseFloat(getComputedStyle(t).backgroundSize) / 100 || 0
  t.getAnimations().forEach((a) => a.cancel())
  // 左から伸びて、右へ抜ける。途中で折り返したときは跳ばないよう、空か満タンのときだけ向きを替える
  if (now === 0) t.style.backgroundPosition = '0 0'
  else if (now === 1 && !on) t.style.backgroundPosition = '100% 0'
  t.style.backgroundSize = `${on * 100}% 100%`
  const steps = on ? [0.4375, 0.75, 0.9375, 1].filter((v) => v > now) : [0.5625, 0.25, 0.0625, 0].filter((v) => v < now)
  // 抜けきったら手で付けた値を消す（メールアドレスのように、帯の付く字がリンクも兼ねるとき、リンクのホバーの帯を邪魔しない）
  const clear = () => { if (!on) t.style.removeProperty('background-size'), t.style.removeProperty('background-position') }
  if (!steps.length || reduce.matches) return clear()
  t.animate([now, ...steps].map((v) => ({ backgroundSize: `${v * 100}% 100%`, easing: 'step-end' })), (steps.length * 1000) / FPS).onfinish = clear
}
const target = (b) => b.closest('p, li, dd')?.querySelector('.copy-target')
const hit = (e, on) => {
  const b = e.target.closest?.('.copy')
  if (!b || (e.relatedTarget && b.contains(e.relatedTarget))) return
  if (e.type.startsWith('focus') && on && !b.matches(':focus-visible')) return
  // 「コピーしました」の間は、離れても帯を残す（スマホでは押した後も帯が見える）
  if (!on && b.classList.contains('on')) return
  const t = target(b)
  if (t) fillTo(t, on)
}
document.addEventListener('pointerover', (e) => hit(e, 1))
document.addEventListener('pointerout', (e) => hit(e, 0))
document.addEventListener('focusin', (e) => hit(e, 1))
document.addEventListener('focusout', (e) => hit(e, 0))

// 押すと「しました」を足し、少し置いてから戻す。文字の動きはCSS（.on / .off）
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('.copy')
  if (!b) return
  navigator.clipboard?.writeText(b.dataset.copy).catch(() => {})
  clearTimeout(b._t)
  b.classList.remove('off')
  b.classList.add('on')
  b.setAttribute('aria-label', 'コピーしました')
  const t = target(b)
  if (t) fillTo(t, 1)
  b._t = setTimeout(() => {
    b.classList.replace('on', 'off')
    // 帯の戻りは文字の戻りと同じコマから（触れたまま・選んだままなら残す）
    if (t) fillTo(t, (canHover.matches && b.matches(':hover')) || b.matches(':focus-visible') ? 1 : 0)
    b.setAttribute('aria-label', 'コピー')
    b._t = setTimeout(() => b.classList.remove('off'), 600)
  }, 2200)
})

// ---- ページの遷移 ----
// ぼかした境目（画面の高さの55%）を上から下へ通して今のページを消し、同じく上から下へ新しいページを出す。片側4コマ・12fps・減速
const page = () => document.querySelector('.page')
function paint(el, v, entering) {
  const vh = innerHeight, band = vh * 0.55
  const top = -el.getBoundingClientRect().top
  const edge = top + (entering ? v : 1 - v) * (vh + band) - band
  const m = entering
    ? `linear-gradient(to bottom, #000 ${edge}px, transparent ${edge + band}px)`
    : `linear-gradient(to bottom, transparent ${edge}px, #000 ${edge + band}px)`
  el.style.opacity = '1'
  el.style.webkitMaskImage = m
  el.style.maskImage = m
}
function tween(el, from, to, done) {
  const frames = 4, D = (frames * 1000) / FPS, t0 = performance.now()
  const step = () => {
    const raw = (performance.now() - t0) / D
    const t = Math.min(1, Math.floor(raw * frames + 1) / frames)
    const e = 1 - (1 - t) * (1 - t)
    paint(el, from + (to - from) * e, to > from)
    if (raw < 1) setTimeout(step, 16)
    else {
      el.style.webkitMaskImage = el.style.maskImage = ''
      el.style.opacity = to ? '' : '0'
      done?.()
    }
  }
  step()
}
function enter() {
  const el = page()
  document.documentElement.classList.remove('entering')
  if (!el || sessionStorage.getItem('fade') !== '1') return
  sessionStorage.removeItem('fade')
  if (reduce.matches) return
  el.style.opacity = '0'
  tween(el, 0, 1)
}
let leaving = false
function leave(go) {
  const el = page()
  if (leaving) return
  if (!el || reduce.matches) return go()
  leaving = true
  sessionStorage.setItem('fade', '1')
  tween(el, 1, 0, () => {
    leaving = false
    go()
  })
}
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href]')
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target || a.hasAttribute('download')) return
  const url = new URL(a.href, location.href)
  if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return
  e.preventDefault()
  // 一覧から来たときの「すべてのプロジェクト」は、戻る（絞り込みとスクロール位置が残る）
  const ref = document.referrer && new URL(document.referrer)
  if (a.hasAttribute('data-back') && ref && ref.origin === location.origin && ref.pathname === url.pathname) leave(() => history.back())
  else leave(() => (location.href = url.href))
})
enter()
// 戻る・進むでキャッシュから出てきたときは、消えたままの状態を直し、遷移で来たなら出す
addEventListener('pageshow', (e) => {
  if (!e.persisted) return
  const el = page()
  if (el) el.style.opacity = ''
  enter()
})

// ---- favicon ----
// タブが前にある間だけ、縞の模様を右下へ流す（1コマで位相0.035、12fps）。裏にある・動きを減らす設定のときは、その場で止める。
// 色はページと同じ判定（dark）で選んでcanvasに描く。HTMLの静止画のSVGは、JavaScriptが動かないとき用（faviconのSVGの中の色の判定は、ページと食い違うことがある）
const icon = document.querySelector('link[rel=icon]')
const cv = Object.assign(document.createElement('canvas'), { width: 32, height: 32 })
let ph = 0, timer = 0, drawnDark
function drawIcon() {
  drawnDark = dark.matches
  const ctx = cv.getContext('2d')
  ctx.clearRect(0, 0, 32, 32)
  for (const c of markCells(ph, (dark.matches ? DARK : LIGHT).holoL)) {
    ctx.fillStyle = c.color
    ctx.fillRect(1 + c.i * 6, 1 + c.j * 6, 5, 5)
  }
  icon.href = cv.toDataURL()
}
function iconLoop() {
  clearInterval(timer)
  if (!icon) return
  drawIcon()
  // 裏のタブには、色の設定が変わった知らせ（change）がタブが前に戻るまで届かない。止まっている間は1秒ごとに確かめて描き直す
  // （裏のタブのタイマーはブラウザに間引かれ、長く裏にあると1分ごとほどになる）
  if (document.hidden || reduce.matches) return (timer = setInterval(() => dark.matches !== drawnDark && drawIcon(), 1000))
  timer = setInterval(() => ((ph += 0.035), drawIcon()), 1000 / FPS)
}
document.addEventListener('visibilitychange', iconLoop)
reduce.addEventListener('change', iconLoop)
dark.addEventListener('change', iconLoop)
iconLoop()
