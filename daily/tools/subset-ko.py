#!/usr/bin/env python3
"""앱 문구에 쓰인 한글만 담은 작은 Noto Sans KR 서브셋을 만든다.

사용: python3 daily/tools/subset-ko.py daily/<id>   (fonttools, brotli 필요: pip install fonttools brotli)

- daily/<id>/index.html 안의 한글(완성형·자모)을 모아 routine/fonts의 korean 글꼴에서 잘라
  daily/<id>/fonts/ko-<굵기>.woff2 로 저장한다.
- index.html의 /* ko-subset:start */ ~ /* ko-subset:end */ 사이 @font-face를 새로 쓴다.
  서브셋 글꼴은 그 글자들만 unicode-range로 맡고, 나머지 한글(사용자가 입력한 과목 이름 등)은
  원래 전체 글꼴이 맡는다. 겹치는 범위는 뒤에 선언한 서브셋이 먼저 쓰이므로,
  앱 문구만 있는 화면에서는 전체 글꼴(굵기당 약 550KB)을 내려받지 않는다.
- 문구를 바꾸면 이 스크립트를 다시 돌린다. 안 돌려도 빠진 글자는 전체 글꼴로 보인다.
"""
import re, sys, pathlib
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parents[2]
WEIGHTS = (400, 500, 700)
KO = re.compile(r'[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3]')

def ranges(cps):
    cps = sorted(cps); out = []; i = 0
    while i < len(cps):
        j = i
        while j + 1 < len(cps) and cps[j + 1] == cps[j] + 1: j += 1
        out.append('U+%X' % cps[i] if i == j else 'U+%X-%X' % (cps[i], cps[j])); i = j + 1
    return ','.join(out)

def main(app):
    app = pathlib.Path(app).resolve(); html = app / 'index.html'
    src = html.read_text(encoding='utf-8')
    chars = {ord(c) for c in KO.findall(src)}
    (app / 'fonts').mkdir(exist_ok=True)
    rel = '../../routine/fonts'
    faces = []
    for w in WEIGHTS:
        full = ROOT / 'routine' / 'fonts' / f'noto-sans-kr-korean-{w}-normal.woff2'
        cmap = set(TTFont(full).getBestCmap())
        use = sorted(chars & cmap)
        opts = subset.Options(); opts.flavor = 'woff2'; opts.layout_features = ['*']; opts.name_IDs = ['*']; opts.notdef_outline = True
        f = TTFont(full); s = subset.Subsetter(opts); s.populate(unicodes=use); s.subset(f)
        out = app / 'fonts' / f'ko-{w}.woff2'; f.flavor = 'woff2'; f.save(out)
        print(f'{w}: {len(use)}자 → {out.relative_to(ROOT)} ({out.stat().st_size // 1024}KB)')
        faces.append(f'@font-face{{font-family:"Noto Sans KR";font-weight:{w};font-display:swap;src:url({rel}/noto-sans-kr-korean-{w}-normal.woff2) format("woff2");unicode-range:U+AC00-D7A3,U+1100-11FF,U+3130-318F}}')
        faces.append(f'@font-face{{font-family:"Noto Sans KR";font-weight:{w};font-display:swap;src:url(fonts/ko-{w}.woff2) format("woff2");unicode-range:{ranges(use)}}}')
    block = '/* ko-subset:start */\n' + '\n'.join(faces) + '\n/* ko-subset:end */'
    pat = re.compile(r'/\* ko-subset:start \*/.*?/\* ko-subset:end \*/', re.S)
    if not pat.search(src): sys.exit('index.html에 /* ko-subset:start */ ~ /* ko-subset:end */ 표시가 없어요')
    html.write_text(pat.sub(lambda m: block, src), encoding='utf-8')
    print(f'index.html @font-face 갱신 ({len(chars)}자)')

if __name__ == '__main__':
    if len(sys.argv) != 2: sys.exit(__doc__)
    main(sys.argv[1])
