"""Benchmark-only N03 sampling. No geometry is copied to the runtime."""
import sys, json, random, math, zipfile, hashlib, platform
from pathlib import Path
from collections import defaultdict
from bisect import bisect
from itertools import accumulate

out = Path("data/phase-f")
out.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(out / "lib"))
import shapely as g
import numpy as np

seed = 20261212
rng = random.Random(seed)
archive = Path("../traffic-accident/data/raw/n03/N03-20250101_GML.zip")
popfile = Path("../japan-abandoned-railway-map/public/data/municipalities_pop.geojson")
audit = Path("reports/phase-c-audit.json")
def read(p):
    return json.loads(p.read_bytes())

def digest(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

info = dict(seed=seed, python=platform.python_version(), shapely=g.__version__,
            numpy=np.__version__, geos=g.geos_version_string,
            hashes={str(p):digest(p) for p in [archive,popfile,audit,Path(__file__)]})
target = out / "samples.json"
if target.exists() and read(target)["info"] == info:
    print("Using verified input cache")
    sys.exit()

pop = {f["properties"]["c"]:f["properties"]["p2020"] or 0 for f in read(popfile)["features"]}
polys, codes, areas, edges = [], [], [], []
by = defaultdict(list)
# Sample every ~64th exterior edge with a randomized starting index per ring.
with zipfile.ZipFile(archive) as z, z.open("N03-20250101.geojson") as stream:
    for line in stream:
        if not line.startswith(b'{ "type": "Feature",'):
            continue
        f = json.loads(line.rstrip(b", \r\n"))
        code = f["properties"]["N03_007"]
        shape = f["geometry"]
        for rings in ([shape["coordinates"]] if shape["type"] == "Polygon" else shape["coordinates"]):
            p = g.Polygon(rings[0], rings[1:])
            if not p.area:
                continue
            by[code].append(len(polys))
            polys.append(p)
            codes.append(code)
            areas.append(p.area * 111.32 * 110.95 * math.cos(math.radians(p.centroid.y)))
            ring = np.asarray(rings[0])
            start = rng.randrange(64)
            if start < len(ring)-1:
                edges.append(np.column_stack((ring[:-1][start::64], ring[1:][start::64])))
edges = np.vstack(edges)
assert len(polys)>100000
tree = g.STRtree(polys)
print("N03 polygons",len(polys),"sampled edges",len(edges),flush=True)
def locate(x,y):
    pt = g.Point(x,y)
    found = set()
    for i in tree.query(pt):
        p = polys[i]
        if not g.is_prepared(p):
            g.prepare(p)
        if g.contains_xy(p,x,y):
            found.add(codes[i] or "?")
    return next(iter(found)) if len(found)==1 else ("?" if found else "")
def picker(items,weights):
    cumul = list(accumulate(weights))
    assert cumul[-1]>0
    return lambda: items[bisect(cumul,rng.random()*cumul[-1])]

def inside(code):
    ids = by[code]
    i = picker(ids,[areas[j] for j in ids])()
    a,b,c,d = polys[i].bounds
    for _ in range(10000):
        x,y = round(rng.uniform(a,c),6), round(rng.uniform(b,d),6)
        if locate(x,y)==code and g.contains_xy(polys[i],x,y):
            return [y,x,code]
    raise ValueError(code)

density = {k:v/sum(areas[i] for i in by[k]) for k,v in pop.items() if by[k] and v>0}
def draw(n, eligible):
    keys = sorted(k for k in density if eligible(k))
    choose = picker(keys,[pop[k] for k in keys])
    return [inside(choose()) for _ in range(n)]

urban = lambda k: density[k]>=4000
suburb = lambda k: 300<=density[k]<4000
# Interior mountain municipalities including large amalgamated cities.
mountain = lambda k:k in "01229 03214 06213 07208 09206 10206 11207 15226 19205 20214 20209 21203 21217 21220 22214 24212 26213 29207 30206 31203 32209 33214 34210 36208 38214 39210 43214 44208 45203".split() and density[k]<150
samples = {"urban":draw(8000,lambda k:13101<=int(k)<=13123 or k[:4] in ["2610","2611","2710","2711","2712"]),
           "suburb":draw(6000,suburb),"mountain":draw(6000,mountain)}
for key in ["missing","syntheticOnly"]:
    samples[key] = [inside(m["lg"][:5]) for m in read(audit)[key] for _ in range(20)]
print("land",flush=True)
mix = [draw(n,fn) for n,fn in [(70000,urban),(20000,suburb),(5000,mountain)]]
# Upper bounds: a known point on a shared edge / open coast is within R.
# Require the water side to have an uninterrupted 10 km ray outside N03.
for role,radii in [("border",[50,200,500]),("sea",[50,500,5000])]:
    for radius in radii:
        rows = samples[role+str(radius)] = []
        for tries in range(500000):
            x,y,u,v = edges[rng.randrange(len(edges))]
            t = rng.uniform(.15,.85)
            a,b = x+(u-x)*t,y+(v-y)*t
            sx,sy = 111320*math.cos(math.radians(b)),111000
            dx,dy = (u-x)*sx,(v-y)*sy
            length = math.hypot(dx,dy)
            if length<3:
                continue
            sign = rng.choice([-1,1])
            def step(r):
                return (round(a-sign*r*dy/length/sx,6),round(b+sign*r*dx/length/sy,6))
            other = locate(*step(-1))
            if other not in pop:
                continue
            side = locate(*step(1))
            if role=="border":
                if side not in pop or side==other:
                    continue
            elif side or len(tree.query(g.LineString([step(1),step(10000)]),predicate="intersects")):
                continue
            xq,yq = step(rng.uniform(2,.99*radius))
            if locate(xq,yq)!=side:
                continue
            rows.append([yq,xq,side])
            if len(rows)==5000:
                break
        assert len(rows)==5000
        print(role,radius,len(rows),flush=True)
payload = dict(info=info, polygons=len(polys),samples=samples,mix=mix)
tmp = target.with_suffix(".tmp")
tmp.write_text(json.dumps(payload,separators=(',',':')), encoding="utf8")
tmp.replace(target)

