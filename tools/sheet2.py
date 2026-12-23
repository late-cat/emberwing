"""Sheet of all jpgs in a dir. python3 tools/sheet2.py <dir> [cols] [scale]"""
import sys, glob
from PIL import Image
d = sys.argv[1]; cols = int(sys.argv[2]) if len(sys.argv) > 2 else 3; s = float(sys.argv[3]) if len(sys.argv) > 3 else 0.5
fs = sorted(f for f in glob.glob(d + '/*.jpg') if not f.endswith('sheet.jpg')); ims = [Image.open(f) for f in fs]; w, h = ims[0].size; w2, h2 = int(w * s), int(h * s)
S = Image.new('RGB', (w2 * cols, h2 * ((len(ims) + cols - 1) // cols)))
for i, im in enumerate(ims): S.paste(im.resize((w2, h2), Image.LANCZOS), ((i % cols) * w2, (i // cols) * h2))
S.save(d + '/sheet.jpg', quality=86)
