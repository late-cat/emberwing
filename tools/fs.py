"""Freesound CC0 helper (public search pages and preview files only; generic User-Agent, no account).
   python3 -I tools/fs.py search "<query>" [n]      -> id | name | seconds | preview url
   python3 -I tools/fs.py get <preview url> <name>   -> assets-src/audio/fs/<name>.mp3 (+ entry in fs.json with the page url)"""
import sys, re, os, json, html, urllib.request, urllib.parse
UA = {'User-Agent': 'game-asset-fetch/1.0'}
def fetch(u):
    with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60) as r: return r.read()
if sys.argv[1] == 'search':
    q = sys.argv[2]; n = int(sys.argv[3]) if len(sys.argv) > 3 else 12
    u = 'https://freesound.org/search/?' + urllib.parse.urlencode({'q': q, 'f': 'license:"Creative Commons 0"', 's': 'Downloads (most first)'})
    page = fetch(u).decode('utf8', 'ignore')
    seen = 0
    for m in re.finditer(r'data-sound-id="(\d+)"(.*?)(?=data-sound-id="|\Z)', page, re.S):
        sid, blk = m.group(1), m.group(2)
        mp3 = re.search(r'data-mp3="([^"]+)"', blk); title = re.search(r'data-title="([^"]*)"', blk) or re.search(r'title="([^"]*)"', blk); dur = re.search(r'data-duration="([\d.]+)"', blk)
        if not mp3: continue
        print(f"{sid} | {html.unescape(title.group(1))[:60] if title else '?'} | {float(dur.group(1)) if dur else 0:.1f}s | {mp3.group(1)}"); seen += 1
        if seen >= n: break
    if not seen: print('no results parsed; page length', len(page))
elif sys.argv[1] == 'get':
    url, name = sys.argv[2], sys.argv[3]; d = 'assets-src/audio/fs'; os.makedirs(d, exist_ok=True)
    open(f'{d}/{name}.mp3', 'wb').write(fetch(url)); sid = re.search(r'/(\d+)_(\d+)', url)
    p = f'{d}/fs.json'; j = json.load(open(p)) if os.path.exists(p) else {}
    j[name] = {'preview': url, 'page': f'https://freesound.org/s/{sid.group(1)}/' if sid else '', 'licence': 'CC0'}; json.dump(j, open(p, 'w'), indent=1); print(name, os.path.getsize(f'{d}/{name}.mp3'))
