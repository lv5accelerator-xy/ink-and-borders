# 从分片网页字体（OFL）里取出标题用字，合成一个 WOFF2 子集
# 用法：
#   python3 scripts/build_font.py . <霞鹜文楷包目录> src/title.woff2                         标题字（文楷）
#   python3 scripts/build_font.py . <朱雀仿宋包目录> src/title-song.woff2 zhuque-fangsong.css names   势力名与剧本标题（仿宋）
import re, sys, glob, os
from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.merge import Merger

repo, pkg, out = sys.argv[1], sys.argv[2], sys.argv[3]
cssname = sys.argv[4] if len(sys.argv) > 4 else 'lxgwwenkai-bold.css'
names_only = len(sys.argv) > 5 and sys.argv[5] == 'names'
text = ''
# 只取会用标题字体显示的字段：势力名、全名、朝代、剧本名、国策名、目标标题，外加界面用字
for f in glob.glob(os.path.join(repo, 'src/scenarios/*.ts')):
    src = open(f, encoding='utf-8').read()
    text += ''.join(re.findall(r"(?:name|full|era):\s*'([^']*)'", src))
if not names_only:
    text += ''.join(re.findall(r"g\('([^']*)'", open(os.path.join(repo, 'src/goals.ts'), encoding='utf-8').read()))
    text += open(os.path.join(repo, 'src/font-chars.txt'), encoding='utf-8').read()
chars = sorted(set(c for c in text if '\u3000' <= c <= '\u9fff' or '\uff00' <= c <= '\uffef' or c in '0123456789·—'))
print('chars', len(chars))
css = open(os.path.join(pkg, cssname), encoding='utf-8').read()
faces = []
for block in re.findall(r"@font-face\s*\{([^}]*)\}", css):
    fn = re.search(r"url\(['\"]?([^'\")]+\.woff2)", block); ur = re.search(r"unicode-range:\s*([^;]+)", block)
    if fn and ur: faces.append((fn.group(1), ur.group(1)))
def ranges(spec):
    for part in spec.split(','):
        part = part.strip().replace('U+', '').replace('u+', '')
        if '?' in part: a, b = part.replace('?', '0'), part.replace('?', 'f'); yield int(a, 16), int(b, 16); continue
        if '-' in part: a, b = part.split('-')[:2]; yield int(a, 16), int(b, 16)
        else: yield int(part, 16), int(part, 16)
need = {}
for fn, spec in faces:
    rs = list(ranges(spec))
    hit = [c for c in chars if any(a <= ord(c) <= b for a, b in rs)]
    if hit: need[fn] = hit
print('chunks', len(need))
parts = []
for i, (fn, hit) in enumerate(sorted(need.items())):
    f = TTFont(os.path.join(pkg, fn))
    opts = subset.Options(); opts.flavor = None; opts.layout_features = ['*']; opts.name_IDs = ['*']; opts.notdef_outline = True
    s = subset.Subsetter(opts); s.populate(text=''.join(hit)); s.subset(f)
    p = f'/tmp/fontwork/part{i}.ttf'; f.flavor = None; f.save(p); parts.append(p)
merged = Merger().merge(parts)
merged.flavor = 'woff2'
merged.save(out)
print('size', os.path.getsize(out))
