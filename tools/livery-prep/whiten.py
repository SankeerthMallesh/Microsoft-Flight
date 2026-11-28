# whiten.py in.png out.png [chromaThresh] [maxRowFrac]: remove coloured / dark-painted livery areas (rows < maxRowFrac),
# filling them with the surrounding base paint (normalised blur), keeping thin dark details (windows, door lines)
import sys
from PIL import Image, ImageFilter
import numpy as np
src, dst = sys.argv[1], sys.argv[2]; ct = float(sys.argv[3]) if len(sys.argv) > 3 else 22; rf = float(sys.argv[4]) if len(sys.argv) > 4 else 1.0
im = Image.open(src).convert('RGB'); a = np.asarray(im).astype(np.float32); H, W = a.shape[:2]
ch = a.max(2) - a.min(2); lum = a.mean(2)
col = ch > ct
dark = Image.fromarray(((lum < 110) * 255).astype(np.uint8))
big = np.asarray(dark.filter(ImageFilter.MinFilter(9)).filter(ImageFilter.MaxFilter(13))) > 0
m = np.asarray(Image.fromarray(((col | big) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(7))) > 0
keepdark = (lum < 95) & (ch < 45) & ~big  # windows, door lines, small placards
m &= ~keepdark
m[int(H * rf):] = False
keep = (~m) & (lum > 150)  # base paint samples
out = a.copy()
w = keep.astype(np.float32)
for rad in (8, 24, 64, 160):
    k = Image.fromarray((w * 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(rad)); kw = np.asarray(k).astype(np.float32) / 255
    fill = np.zeros_like(a)
    for c in range(3):
        fc = Image.fromarray(np.clip(a[..., c] * w, 0, 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(rad))
        fill[..., c] = np.asarray(fc).astype(np.float32)
    ok = m & (kw > 0.05)
    fill = fill / np.maximum(kw, 1e-3)[..., None]
    out[ok] = fill[ok]; m = m & ~ok
    if not m.any(): break
out[m] = [240, 240, 240]
o = np.clip(out, 0, 255).astype(np.uint8)
Image.fromarray(o).save(dst); Image.fromarray(o).resize((600, 600)).save(dst.replace('.png', '_small.png'))
