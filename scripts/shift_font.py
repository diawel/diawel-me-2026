# 欧文の書体を、BIZ UDPゴシックの欧文と同じ位置・大きさに合わせる。
# 大文字の高さはBIZの欧文と同じ81%。位置は、BIZの和文の下端（中央値でベースラインの4.5%下）にそろえる。
# （BIZ自身の欧文は2.5%下で、和文より少し浮いて見えるため、それより下げる）
# 大きさは CSS の size-adjust で、位置はここで輪郭を下げて合わせる（CSSには字形だけを上下させる指定がない）。
# ponytail: GPOS のマーク位置（結合する符号）は動かしていない。合成済みの é などは土台ごと動くので問題ない
import sys
from fontTools.ttLib import TTFont
src, dst, cap = sys.argv[1], sys.argv[2], float(sys.argv[3])  # cap: 元の書体の大文字の高さ（emの%）
s = 81 / cap                      # size-adjust の倍率
t = TTFont(src)
dy = round(-0.045 * t['head'].unitsPerEm / s)
g = t['glyf']
for name in t.getGlyphOrder():
    gl = g[name]
    if gl.numberOfContours > 0:   # 単純な字形だけ動かす。合成字形は部品が動くのでそのまま
        gl.coordinates.translate((0, dy))
        gl.recalcBounds(g)
# 手を加えた版は、予約名「Source」を名乗れない（OFL 1.1 の条件3）。著作権表示（0）と商標（7）はそのまま残し、ライセンスの文（13）を入れる
nm = t['name']
for r in nm.names:
    if r.nameID not in (0, 7):
        r.string = str(r).replace('Source Sans 3', 'Diawel Sans').replace('SourceSans3', 'DiawelSans')
nm.setName('This Font Software is licensed under the SIL Open Font License, Version 1.1. This license is available with a FAQ at: https://openfontlicense.org', 13, 3, 1, 0x409)
assert not [r for r in nm.names if r.nameID not in (0, 7) and 'Source' in str(r)]
t.flavor = 'woff2'
t.save(dst)
print(dst, f'size-adjust {s*100:.1f}%', 'dy', dy)
