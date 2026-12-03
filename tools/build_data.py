#!/usr/bin/env python3
"""スプレッドシート(CSV)から js/data.js を生成し、立ち絵を img/ にコピーする。

使い方:
  python3 tools/build_data.py            # data/*.csv から生成
  python3 tools/build_data.py --fetch    # Googleスプレッドシートから最新CSVを取り直してから生成
  python3 tools/build_data.py --img-src "/path/to/illust" --img-src "/path/to/イラスト"
"""
import argparse
import csv
import json
import os
import re
import shutil
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')
SHEET_ID = '1v2nMhZftw4EIEVcpOMluSK8nlz62roy7OMkh23AyvE4'
TABS = {  # ファイル名: gid
    'characters.csv': '0',
    'moves.csv': '1597249880',
    'typechart.csv': '1535860723',
    'story.csv': '1564436044',
}
DEFAULT_IMG_SRC = [
    '/Volumes/レンシェーのSSD/ALL/図鑑/illust',
    '/Volumes/レンシェーのSSD/ALL/イラスト',
]

# ---- 世界線分岐(名前が同じ／似ている)の手動指定 ----------------------------
# 自動判定(他キャラの名前を含む＝分岐後)に加えて追加するもの。キー=元キャラ名, 値=分岐後キャラ名
MANUAL_BRANCH = {
    'もちのー': ['モチノナイト', '超餅獣モチノウ'],
    'くるみ': ['鉄塊クルルミ'],
    'レンシェー': ['レシェ姫'],
}
# 名前が偶然含まれているだけで分岐ではない組み合わせ（分岐後キャラ名: 元キャラ名）
NOT_BRANCH = {
    'アクアマリンはかせ': 'マリン',
    'くっしょん': 'くっし',
    'さくらえなが': 'さくら',
    'ひよーん': 'よーん',
    'ヒョティー': 'ティー',
}
# 自動判定では、族が両方入っていて違うキャラ同士は別キャラ扱い（分岐ではない）
# 名前を含むかの判定に使う元キャラ名の最小文字数（短すぎる名前の誤判定防止）
MIN_BASE_LEN = 3


def fetch():
    for fn, gid in TABS.items():
        url = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=csv&gid={gid}'
        print('fetch', url)
        with urllib.request.urlopen(url) as r:
            open(os.path.join(DATA, fn), 'wb').write(r.read())


def read(fn):
    return list(csv.DictReader(open(os.path.join(DATA, fn), encoding='utf-8')))


def num(v, d=0):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return d


def norm(n):
    n = re.sub(r'\[.*?\]|（.*?）|\(.*?\)', '', n)
    return n.replace(' ', '').replace('　', '')


def core(n):
    return PREFIX_RE.sub('', norm(n))


def split_types(t):
    return [x for x in re.split('[／/]', t or '') if x]


def ability(text):
    if not text:
        return None
    m = re.match(r'「(.*?)」(.*)', text)
    if m:
        return {'name': m.group(1), 'text': m.group(2)}
    return {'name': text[:12], 'text': text}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--fetch', action='store_true')
    ap.add_argument('--img-src', action='append')
    a = ap.parse_args()
    if a.fetch:
        fetch()
    img_src = a.img_src or DEFAULT_IMG_SRC

    rows = read('characters.csv')
    chars = {}
    for r in rows:
        cid = r['全界番号'].strip()
        if not cid or '[CC]' in cid:
            continue  # [CC]はカラーチェンジ(スキン)扱いなので今は除外
        m = re.match(r'(\d+)', cid)
        chars[cid] = {
            'id': cid,
            'no': int(m.group(1)) if m and not cid.startswith('EV') else None,
            'name': r['キャラ名'].strip(),
            'kana': r['キャラ名読み'],
            'rank': num(r['最大ランク(並び替え用)'], 1),
            'types': split_types(r['タイプ']) or ['無'],
            'H': num(r['H'], 50), 'A': num(r['A'], 50), 'B': num(r['B'], 50),
            'C': num(r['C'], 50), 'D': num(r['D'], 50), 'S': num(r['S'], 50),
            'colors': [c for c in (r['カラー1'], r['カラー2'], r['カラー3']) if c],
            'kanji': r['漢字'],
            'tribe': r['族'] if r['族'] not in ('', '-') else '',
            'faction': r['勢力'],
            'world': r['世界線1'],
            'birthday': r['誕生日'],
            'abilities': [x for x in (ability(r['通常特性1']), ability(r['通常特性2'])) if x],
            'dream': ability(r['夢特性']),
            'dreamUnlock': r['夢特性解禁方法'],
            'moves': [x for x in (r['専用技1'], r['専用技2'], r['専用技3']) if x],
            'song': r['モーチーフ曲'] if 'モーチーフ曲' in r else r.get('モチーフ曲', ''),
            'img': None,
        }

    # ---- 世界線分岐：元キャラ(root)の判定
    # 他のキャラの名前を含む(例: 超古獣レンシェー ⊃ レンシェー)キャラは「分岐後」。
    # 季節違い（〜（水着）など）も分岐後扱い。分岐後キャラは単体では使えず、分岐カードで変身する。
    def variant(cid, name):
        return cid.startswith('EV') or '[' in cid or bool(re.search(r'（.*?）|\(.*?\)', name))
    by_name = {c['name']: cid for cid, c in chars.items()}
    manual_parent = {}
    for base, extra in MANUAL_BRANCH.items():
        for x in extra:
            if x in by_name and base in by_name:
                manual_parent[by_name[x]] = by_name[base]
    parent = {}
    for cid, c in chars.items():
        if cid in manual_parent:
            parent[cid] = manual_parent[cid]
            continue
        nx = norm(c['name'])
        cands = []
        for oid, o in chars.items():
            if oid == cid:
                continue
            no = norm(o['name'])
            if len(no) < MIN_BASE_LEN or no not in nx:
                continue
            if no == nx and not (variant(cid, c['name']) and not variant(oid, o['name'])):
                continue
            if NOT_BRANCH.get(c['name']) == o['name']:
                continue
            if c['tribe'] and o['tribe'] and c['tribe'] != o['tribe']:
                continue
            cands.append(oid)
        if cands:
            cands.sort(key=lambda o: (len(norm(chars[o]['name'])), variant(o, chars[o]['name']), chars[o]['no'] or 99999))
            parent[cid] = cands[0]

    def root(cid):
        seen = set()
        while cid in parent and cid not in seen:
            seen.add(cid)
            cid = parent[cid]
        return cid

    # 能力値が空欄のキャラ：分岐後なら元キャラ×1.2で補完、それ以外は使用不可
    stat_rows = {r['全界番号'].strip(): r for r in rows}
    no_stats = set()
    for cid, c in chars.items():
        r = stat_rows.get(cid)
        if r and not r['H'].strip():
            rt = root(cid)
            if rt != cid:
                for k in 'HABCDS':
                    c[k] = int(chars[rt][k] * 1.2)
                c['estimated'] = True
            else:
                no_stats.add(cid)
                c['noStats'] = True

    family = {}
    for cid in chars:
        rt = root(cid)
        if rt != cid:
            family.setdefault(rt, []).append(cid)
            chars[cid]['branchOf'] = rt
    for rt in family:
        family[rt].sort(key=lambda x: (chars[x]['rank'], chars[x]['no'] or 99999))

    playable = [cid for cid in chars if cid not in parent and cid not in no_stats]
    playable.sort(key=lambda x: (chars[x]['no'] is None, chars[x]['no'] or 0, x))

    # ---- 技
    moves = []
    for r in read('moves.csv'):
        if not r['技名']:
            continue
        moves.append({
            'name': r['技名'], 'type': split_types(r['タイプ'])[0] if split_types(r['タイプ']) else '無',
            'types': split_types(r['タイプ']), 'cat': r['分類'], 'contact': r['接触'] == 'YES',
            'power': num(r['威力'], 0), 'acc': num(r['命中'], 100), 'pp': num(r['PP'], 5),
            'range': r['範囲'], 'prio': num(r['優先度'].replace('+', ''), 0),
            'effect': r['追加効果'], 'desc': r['説明'], 'unique': r['誰かの専用技'] == 'YES',
        })

    # ---- 相性表
    tc = list(csv.reader(open(os.path.join(DATA, 'typechart.csv'), encoding='utf-8')))
    types = tc[0][1:]
    chart = [[float(x or 1) for x in row[1:1 + len(types)]] for row in tc[1:1 + len(types)]]

    # ---- ストーリー
    story = []
    cur = {}
    for r in read('story.csv'):
        if r['シーズン']:
            cur['season'] = num(r['シーズン'])
        if r['章']:
            cur['chapter'] = num(r['章'])
            cur['chapterName'] = r['章名']
            cur['hero'] = r['主人公']
        story.append({
            'season': cur.get('season'), 'chapter': cur.get('chapter'), 'section': num(r['節']),
            'chapterName': cur.get('chapterName'), 'sectionName': r['節名'], 'range': r['全界番号'],
            'hero': r['主人公'] or cur.get('hero'),
        })

    # ---- 画像コピー
    imgdir = os.path.join(ROOT, 'img')
    os.makedirs(imgdir, exist_ok=True)
    prio = {'.png': 0, '.jpg': 1, '.jpeg': 1, '.svg': 2}
    found = {}
    # ファイル名が番号(0001.png)でもキャラ名(はにょ.png)でも拾う。番号を優先
    def name_key(s):
        return s.replace('（', '(').replace('）', ')').replace(' ', '').replace('　', '')
    name_to_id = {name_key(c['name']): cid for cid, c in chars.items()}
    for by_number in (True, False):
        for src in img_src:
            if not os.path.isdir(src):
                print('skip (not found):', src)
                continue
            for fn in sorted(os.listdir(src)):
                base, ext = os.path.splitext(fn)
                ext = ext.lower()
                if ext not in prio:
                    continue
                if by_number:
                    cid = base if base in chars else None
                else:
                    cid = name_to_id.get(name_key(base))
                    if cid in found and found[cid][2]:
                        continue  # 番号ファイルが既にある
                if not cid:
                    continue
                if cid not in found or (found[cid][2] == by_number and prio[ext] < prio[found[cid][1]]):
                    found[cid] = (os.path.join(src, fn), ext, by_number)
    for cid, (path, ext, _) in found.items():
        out = re.sub(r'[\[\]]', '_', cid) + ext
        shutil.copyfile(path, os.path.join(imgdir, out))
        chars[cid]['img'] = out
    # 既に img/ にあるものも拾う(手で置いた画像)
    for fn in os.listdir(imgdir):
        base, ext = os.path.splitext(fn)
        if base in chars and not chars[base]['img'] and ext.lower() in prio:
            chars[base]['img'] = fn

    out = {
        'types': types, 'chart': chart, 'chars': chars, 'playable': playable,
        'family': family, 'moves': moves, 'story': story,
    }
    js = '// 自動生成ファイル: tools/build_data.py で作り直してください\nexport const DATA = ' + \
        json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';\n'
    open(os.path.join(ROOT, 'js', 'data.js'), 'w', encoding='utf-8').write(js)
    print(f'chars={len(chars)} playable={len(playable)} family={len(family)} branchForms={sum(map(len, family.values()))} noStats={len(no_stats)} moves={len(moves)} images={len(found)}')
    for pid, t in family.items():
        print(' ', chars[pid]['name'], '->', ', '.join(chars[x]['name'] for x in t))


if __name__ == '__main__':
    main()
