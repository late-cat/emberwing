# Which sounds carry a steady pitch (a hum or moo) and for how long. Usage: python3 tools/tonal.py name [name...]
import subprocess, sys, itertools, numpy as np
def load(f):
    raw = subprocess.run(["ffmpeg", "-v", "quiet", "-i", f, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32)
sr, W, H = 16000, 2048, 1024
for n in sys.argv[1:]:
    x = load(f"public/assets/audio/{n}.ogg"); out = []
    for i in range(0, len(x) - W, H):
        w = x[i:i + W] * np.hanning(W); rms = float(np.sqrt((w ** 2).mean()))
        if rms < 0.01: out.append((rms, 0, 0)); continue
        ac = np.correlate(w, w, "full")[W - 1:]; ac = ac / (ac[0] + 1e-9)
        lo, hi = sr // 400, sr // 60; k = lo + int(np.argmax(ac[lo:hi])); out.append((rms, sr / k, float(ac[k])))
    v = [o for o in out if o[0] >= 0.01]; ton = [o for o in v if o[2] > 0.6]; f = [o[1] for o in ton] or [0]
    run = max((sum(1 for _ in g) for k, g in itertools.groupby([o[2] > 0.6 for o in out]) if k), default=0) * H / sr
    line = "".join("T" if o[2] > 0.6 else ("n" if o[0] >= 0.01 else ".") for o in out[::2])
    print(f"{n:12s} {len(x)/sr:5.1f}s tonal {len(ton)/max(1,len(v))*100:3.0f}% pitch {np.median(f):4.0f} Hz ({min(f):.0f}-{max(f):.0f}) longest hum {run:4.1f}s  {line[:70]}")
