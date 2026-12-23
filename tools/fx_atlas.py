"""Frames from fire_sim.py -> flipbook atlases in public/assets/fx. python3 tools/fx_atlas.py <frames_dir> <kind> [cell] [cols]"""
import sys, os, glob
from PIL import Image
src, kind = sys.argv[1], sys.argv[2]; cell = int(sys.argv[3]) if len(sys.argv) > 3 else 256; cols = int(sys.argv[4]) if len(sys.argv) > 4 else 8
os.makedirs('public/assets/fx', exist_ok=True)
for tag in ('fire', 'smoke'):
    fs = sorted(glob.glob(os.path.join(src, kind, f'{tag}_*.png')))
    if not fs: continue
    rows = (len(fs) + cols - 1) // cols; mode = 'RGBA' if tag == 'smoke' else 'RGB'
    A = Image.new(mode, (cols * cell, rows * cell))
    for i, f in enumerate(fs): A.paste(Image.open(f).convert(mode).resize((cell, cell), Image.LANCZOS), ((i % cols) * cell, (i // cols) * cell))
    A.save(f'public/assets/fx/{kind}_{tag}.webp', quality=92, method=6); A.convert('RGB').resize((cols * 96, rows * 96)).save(os.path.join(src, f'{kind}_{tag}_preview.jpg'), quality=85)
    print(kind, tag, len(fs), 'frames', A.size)
