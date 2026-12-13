// 点の描画で共通に使うもの（ビルド時の favicon とブラウザの両方で使う）
const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)
export const bayer = (i, j) => B[(((j % 4) + 4) % 4) * 4 + (((i % 4) + 4) % 4)]

// ホログラム箔：色相を30°刻みにして、大きな色のまとまりが3〜4つ並ぶようにする。銀は彩度を落とした帯
export function holo(a, t, L) {
  let hue = 250 + 150 * Math.sin(a + t)
  hue = ((Math.round(hue / 30) * 30) % 360 + 360) % 360
  const sat = Math.sin(a * 0.5 + t * 0.7) > 0.75 ? 15 : 65
  return `hsl(${hue} ${sat}% ${L}%)`
}

// ライトとダークで変わる点の色
export const LIGHT = { holoL: 74, base: '#cdcdcd', glint: '#ffffff' }
export const DARK = { holoL: 34, base: '#303030', glint: 'hsl(0 0% 0%)' }

// OGPの右上の5×5の印。ph は縞の位相（faviconでは1コマ0.035ずつ進む）
export function markCells(ph, L) {
  const out = []
  for (let j = 0; j < 5; j++)
    for (let i = 0; i < 5; i++) {
      const p = 0.5 + 0.5 * Math.sin(i * 0.9 + j * 0.6 - 1.2 - ph)
      if (p > bayer(i, j) * 0.9) out.push({ i, j, color: holo((i + j) / 6, 0, L) })
    }
  return out
}
