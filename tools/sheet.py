"""Contact sheet of a model's stills. python3 tools/sheet.py <dir> <name> [tags...] -> <dir>/<name>_sheet.jpg"""
import sys, os
from PIL import Image
d, name = sys.argv[1], sys.argv[2]
tags = sys.argv[3:] or ['persp', 'persp2', 'top', 'side', 'front', 'back']
ims = [Image.open(os.path.join(d, f'{name}_{t}.png')).convert('RGB') for t in tags if os.path.exists(os.path.join(d, f'{name}_{t}.png'))]
cols = 3 if len(ims) > 4 else 2; w, h = ims[0].size; s = 640 / w; w2, h2 = int(w * s), int(h * s)
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (w2 * cols, h2 * rows), (0, 0, 0))
for i, im in enumerate(ims): sheet.paste(im.resize((w2, h2), Image.LANCZOS), ((i % cols) * w2, (i // cols) * h2))
sheet.save(os.path.join(d, f'{name}_sheet.jpg'), quality=85); print('sheet', name)
