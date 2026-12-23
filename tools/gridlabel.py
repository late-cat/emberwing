"""Draw a labelled grid on the ortho views. python3 tools/gridlabel.py <dir> <name> [step]"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont
d, name = sys.argv[1], sys.argv[2]; step = float(sys.argv[3]) if len(sys.argv) > 3 else 0.05
try: font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 20)
except Exception: font = ImageFont.load_default()
for tag in ['front', 'side', 'back', 'top']:
    im = Image.open(os.path.join(d, f'{name}_{tag}.png')).convert('RGB'); meta = json.load(open(os.path.join(d, f'{name}_{tag}.json')))
    W, H = im.size; S = meta['scale']; c = meta['ctr']; r = meta['right']; u = meta['up']; dr = ImageDraw.Draw(im)
    ha = max(range(3), key=lambda i: abs(r[i])); va = max(range(3), key=lambda i: abs(u[i])); hs = 1 if r[ha] > 0 else -1; vs = 1 if u[va] > 0 else -1
    px = lambda v: W / 2 + (v - c[ha]) * hs / S * W; py = lambda v: H / 2 - (v - c[va]) * vs / S * H
    n = int(1 / step) + 2
    for k in range(-n, n + 1):
        v = round(k * step, 4); major = k % 2 == 0
        x = px(v); y = py(v)
        if 0 <= x < W: dr.line([(x, 0), (x, H)], fill=(255, 60, 60) if major else (255, 170, 170), width=1); 
        if 0 <= x < W and major: dr.text((x + 3, 4), f'{"xyz"[ha]}{v:+.2f}', fill=(200, 0, 0), font=font); dr.text((x + 3, H - 26), f'{v:+.2f}', fill=(200, 0, 0), font=font)
        if 0 <= y < H: dr.line([(0, y), (W, y)], fill=(40, 90, 255) if major else (170, 190, 255), width=1)
        if 0 <= y < H and major: dr.text((4, y + 2), f'{"xyz"[va]}{v:+.2f}', fill=(0, 40, 200), font=font); dr.text((W - 78, y + 2), f'{v:+.2f}', fill=(0, 40, 200), font=font)
    im.save(os.path.join(d, f'{name}_{tag}_grid.jpg'), quality=88)
print('grids', name)
