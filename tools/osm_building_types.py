"""Census of OpenStreetMap building types inside the playable area -> design/osm_building_types.html (local page, data embedded as JS).
Usage: tools/.venv/bin/python -I tools/osm_building_types.py
Types: the value of the `building=*` tag; a second list combines it with the main use tag (amenity / shop / office / tourism / ...).
"""
import os, sys, json, math, statistics, pickle
from collections import Counter, defaultdict
from shapely.geometry import Polygon, Point
from shapely.prepared import prep
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
LAT0, LON0 = 41.31115, 69.27970
KX, KZ = 111320.0 * math.cos(math.radians(LAT0)), 110540.0
d = pickle.load(open(os.path.join(ROOT, 'tools', 'cache', 'features.pkl'), 'rb'))
meta = json.load(open(os.path.join(ROOT, 'data', 'meta.json')))
b = meta['boundary']; BP = prep(Polygon([(b[i], b[i + 1]) for i in range(0, len(b), 2)]))
USE = ['amenity', 'shop', 'office', 'tourism', 'leisure', 'healthcare', 'craft', 'man_made', 'historic', 'religion', 'military', 'public_transport', 'power', 'emergency', 'sport', 'aeroway']

def proj(lon, lat): return ((lon - LON0) * KX, -(lat - LAT0) * KZ)
def fnum(s):
    try: return float(str(s).replace(',', '.').split()[0].split(';')[0])
    except Exception: return None

types = defaultdict(lambda: {'n': 0, 'area': [], 'lv': [], 'names': Counter(), 'use': Counter(), 'nodes': 0})
combo = defaultdict(lambda: {'n': 0, 'area': []})
total = 0
for oid, fw, rings, t in d['areas']:
    bt = t.get('building')
    if not bt: continue
    P = [proj(a, c) for a, c in rings[0][0]]
    cx = sum(p[0] for p in P) / len(P); cz = sum(p[1] for p in P) / len(P)
    if not BP.contains(Point(cx, cz)): continue
    try: a = abs(Polygon(P).area)
    except Exception: a = 0
    total += 1
    r = types[bt]; r['n'] += 1; r['area'].append(a)
    lv = fnum(t.get('building:levels'))
    if lv is not None: r['lv'].append(lv)
    nm = t.get('name') or t.get('name:uz') or t.get('name:ru') or t.get('name:en')
    if nm: r['names'][nm[:50]] += 1
    use = next((f'{k}={t[k]}' for k in USE if k in t), '')
    if use: r['use'][use] += 1
    c = combo[(bt, use or '—')]; c['n'] += 1; c['area'].append(a)
nodes = 0
for nid, lon, lat, t in d['nodes']:
    bt = t.get('building')
    if bt and BP.contains(Point(*proj(lon, lat))): types[bt]['nodes'] += 1; nodes += 1

def row(k, r):
    ar = r['area']; lv = r['lv']
    return {'type': k, 'count': r['n'], 'share': round(100 * r['n'] / total, 4), 'areaTotal': round(sum(ar)), 'areaMedian': round(statistics.median(ar), 1) if ar else 0,
            'levelsTagged': len(lv), 'levelsMedian': statistics.median(lv) if lv else None, 'levelsMax': max(lv) if lv else None,
            'uses': [f'{u} ({n})' for u, n in r['use'].most_common(4)], 'names': [f'{u} ({n})' if n > 1 else u for u, n in r['names'].most_common(3)], 'points': r['nodes']}
TYPES = sorted((row(k, r) for k, r in types.items() if r['n']), key=lambda x: (-x['count'], x['type']))
COMBOS = sorted(({'type': f'{bt}  +  {u}', 'count': c['n'], 'share': round(100 * c['n'] / total, 4), 'areaTotal': round(sum(c['area'])), 'areaMedian': round(statistics.median(c['area']), 1)}
                 for (bt, u), c in combo.items()), key=lambda x: (-x['count'], x['type']))
info = {'total': total, 'distinct': len(TYPES), 'combos': len(COMBOS), 'points': nodes, 'source': 'Geofabrik uzbekistan-261112 (12 Nov 2026), inside the playable area (ring road hull + 1.5 km), 389 km²'}

html = r'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>OSM building types — Tashkent</title>
<style>
:root{--bg:#f6f5f2;--fg:#1d1d1b;--mut:#6b6a66;--line:#dddbd4;--card:#fff;--acc:#1f6f8b;--bar:#bcd8e2}
@media (prefers-color-scheme:dark){:root{--bg:#151617;--fg:#e9e8e4;--mut:#9a9893;--line:#2e3032;--card:#1d1f21;--acc:#6fb7d0;--bar:#24485a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:1180px;margin:0 auto;padding:20px 16px 60px}h1{font-size:22px;margin:0 0 4px}.mut{color:var(--mut)}
.stats{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}.stat{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:8px 12px}.stat b{display:block;font-size:18px}
.bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:14px 0}
button,select,input{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:6px 10px}
button.on{background:var(--acc);border-color:var(--acc);color:#fff}button:disabled{opacity:.4}input{min-width:220px}
.wrap{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:8px}
table{border-collapse:collapse;width:100%;min-width:760px}th,td{padding:6px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{position:sticky;top:0;background:var(--card);font-weight:600;cursor:pointer;white-space:nowrap}td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
td.t{font-family:ui-monospace,Menlo,Consolas,monospace;white-space:nowrap}.sh{position:relative}.sh i{position:absolute;left:0;top:3px;bottom:3px;background:var(--bar);border-radius:2px;z-index:0}.sh span{position:relative}
.small{font-size:12px;color:var(--mut)}.pager{display:flex;gap:6px;align-items:center;margin-top:10px;flex-wrap:wrap}
</style></head><body><main>
<h1>OpenStreetMap building types — Tashkent</h1>
<div class="mut" id="src"></div>
<div class="stats" id="stats"></div>
<div class="bar">
  <button data-view="common" class="on">Top 100 most common</button><button data-view="rare">Top 100 rarest</button><button data-view="all">All types</button>
  <select id="list"><option value="types">building=* value</option><option value="combos">building=* + use tag</option></select>
  <input id="q" type="search" placeholder="Filter, e.g. house, mosque, shop=">
  <select id="per"><option>25</option><option selected>50</option><option>100</option><option>250</option></select><span class="small">per page</span>
</div>
<div class="small" id="note"></div>
<div class="wrap"><table><thead id="head"></thead><tbody id="body"></tbody></table></div>
<div class="pager"><button id="first">«</button><button id="prev">‹ Prev</button><span id="pg"></span><button id="next">Next ›</button><button id="last">»</button></div>
</main>
<script>
const INFO = __INFO__;
const TYPES = __TYPES__;
const COMBOS = __COMBOS__;
const $ = (s) => document.querySelector(s); const fmt = (v) => v == null ? '–' : typeof v === 'number' ? v.toLocaleString('en-US') : v;
$('#src').textContent = 'Source: ' + INFO.source + '. Ways and relations with a building tag; "points" = building tags placed on single nodes.';
$('#stats').innerHTML = [['Buildings', INFO.total], ['Distinct building=* values', INFO.distinct], ['building + use combinations', INFO.combos], ['Building points (nodes)', INFO.points]].map(([k, v]) => `<div class="stat"><b>${fmt(v)}</b>${k}</div>`).join('');
let view = 'common', page = 0, sortKey = null, sortDir = -1;
const COLS = { types: [['#', 'rank', 'n'], ['Type', 'type', 't'], ['Count', 'count', 'n'], ['Share %', 'share', 'bar'], ['Total area m²', 'areaTotal', 'n'], ['Median area m²', 'areaMedian', 'n'], ['Levels tagged', 'levelsTagged', 'n'], ['Median levels', 'levelsMedian', 'n'], ['Max levels', 'levelsMax', 'n'], ['Points', 'points', 'n'], ['Main uses', 'uses', 'l'], ['Example names', 'names', 'l']],
  combos: [['#', 'rank', 'n'], ['Type + use', 'type', 't'], ['Count', 'count', 'n'], ['Share %', 'share', 'bar'], ['Total area m²', 'areaTotal', 'n'], ['Median area m²', 'areaMedian', 'n']] };
function rows() {
  const src = $('#list').value === 'types' ? TYPES : COMBOS; const ranked = src.map((r, i) => ({ ...r, rank: i + 1 }));
  let out = view === 'common' ? ranked.slice(0, 100) : view === 'rare' ? ranked.slice().sort((a, b) => a.count - b.count || a.type.localeCompare(b.type)).slice(0, 100) : ranked;
  const q = $('#q').value.trim().toLowerCase(); if (q) out = out.filter((r) => (r.type + ' ' + (r.uses || []).join(' ') + ' ' + (r.names || []).join(' ')).toLowerCase().includes(q));
  if (sortKey) out = out.slice().sort((a, b) => { const x = a[sortKey], y = b[sortKey]; return (x == null) - (y == null) || (typeof x === 'string' ? x.localeCompare(y) : x - y) * sortDir; });
  return out;
}
function render() {
  const list = $('#list').value; const cols = COLS[list]; const all = rows(); const per = +$('#per').value; const pages = Math.max(1, Math.ceil(all.length / per)); page = Math.min(page, pages - 1);
  const max = Math.max(...all.map((r) => r.share), 1e-9);
  $('#head').innerHTML = '<tr>' + cols.map(([t, k]) => `<th data-k="${k}">${t}${sortKey === k ? (sortDir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('') + '</tr>';
  $('#body').innerHTML = all.slice(page * per, page * per + per).map((r) => '<tr>' + cols.map(([, k, c]) => c === 'bar' ? `<td class="n sh"><i style="width:${(r[k] / max * 100).toFixed(1)}%"></i><span>${r[k]}</span></td>` : c === 'l' ? `<td class="small">${(r[k] || []).map((x) => x.replace(/</g, '&lt;')).join('<br>')}</td>` : `<td class="${c}">${String(fmt(r[k])).replace(/</g, '&lt;')}</td>`).join('') + '</tr>').join('');
  $('#pg').textContent = `Page ${page + 1} / ${pages} · ${all.length.toLocaleString('en-US')} rows`;
  $('#first').disabled = $('#prev').disabled = page === 0; $('#next').disabled = $('#last').disabled = page >= pages - 1;
  $('#note').textContent = view === 'rare' ? 'Rarest first; ties are broken alphabetically (many types occur only once). "#" is the rank in the full list.' : view === 'common' ? 'Most common first. Click a column header to sort.' : 'Every value in the data. Click a column header to sort.';
  document.querySelectorAll('th').forEach((th) => th.onclick = () => { const k = th.dataset.k; if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = typeof all[0]?.[k] === 'string' ? 1 : -1; } render(); });
}
document.querySelectorAll('[data-view]').forEach((b) => b.onclick = () => { view = b.dataset.view; page = 0; sortKey = null; document.querySelectorAll('[data-view]').forEach((x) => x.classList.toggle('on', x === b)); render(); });
$('#list').onchange = () => { page = 0; sortKey = null; render(); }; $('#q').oninput = () => { page = 0; render(); }; $('#per').onchange = () => { page = 0; render(); };
$('#first').onclick = () => { page = 0; render(); }; $('#prev').onclick = () => { page--; render(); }; $('#next').onclick = () => { page++; render(); }; $('#last').onclick = () => { page = 1e9; render(); };
render();
</script></body></html>
'''
j = lambda o: json.dumps(o, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
html = html.replace('__INFO__', j(info)).replace('__TYPES__', j(TYPES)).replace('__COMBOS__', j(COMBOS))
out = os.path.join(ROOT, 'design', 'osm_building_types.html'); open(out, 'w', encoding='utf-8').write(html)
print(out, f'{len(html)/1e6:.2f} MB', info)
print('top 12:', [(r['type'], r['count']) for r in TYPES[:12]])
print('count==1:', sum(1 for r in TYPES if r['count'] == 1))
