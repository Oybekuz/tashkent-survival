"""Roads steeper than a limit, after stage 3 (world/build/roads.pkl): height steps at bridge ends, ramps that do not meet,
tunnel mouths. Prints the worst places with map links so they can be looked at.
Usage: tools/.venv/bin/python -I tools/world/check_grades.py [limit=0.12] [count=40]
"""
import os, sys, pickle
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from common import BUILD, unproj

LIMIT = float(sys.argv[1]) if len(sys.argv) > 1 else 0.12
COUNT = int(sys.argv[2]) if len(sys.argv) > 2 else 40
C_STEPS = 12
R = pickle.load(open(os.path.join(BUILD, 'roads.pkl'), 'rb'))
bad = []
for w in R['ways']:
    if w['cls'] == C_STEPS or len(w['D']) < 2:
        continue
    D, y = w['D'], np.asarray(w['y'], float)
    L = np.hypot(*(D[1:] - D[:-1]).T)
    g = np.abs(np.diff(y)) / np.maximum(L, 0.5)
    i = int(np.argmax(g))
    if g[i] > LIMIT:
        x, z = (D[i] + D[i + 1]) / 2
        bad.append((float(g[i]), w['id'], w['cls'], bool(w['bridge']), bool(w['under']), float(x), float(z), float(y[i]), float(y[i + 1])))
bad.sort(reverse=True)
print(f'{len(bad)} ways steeper than {LIMIT:.0%} (stairs excluded)')
for g, oid, cls, br, un, x, z, y0, y1 in bad[:COUNT]:
    lon, lat = unproj(x, z)
    kind = 'bridge' if br else 'tunnel' if un else 'road'
    print(f'  {g:5.0%}  w{oid:<11} cls {cls:<2} {kind:<6} x {x:8.0f} z {z:8.0f}  y {y0:7.2f} -> {y1:7.2f}   {lat:.6f},{lon:.6f}')
