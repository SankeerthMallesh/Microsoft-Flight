# tds2ac.py: minimal Autodesk 3DS -> AC3D converter for FlightGear models that still ship a few .3ds parts
# (FlightGear loads them through OpenSceneGraph; our Blender pipeline only reads AC3D).
# Handles meshes (vertices, faces, per-face materials, UVs) and material diffuse colour / texture name.
# 3DS is Z-up with vertices stored in world space; AC3D (as FlightGear reads it) is Y-up: ac = (x, z, -y).
# Usage as a module: convert(path_3ds, out_ac) -> out_ac;  CLI: python3 tds2ac.py in.3ds out.ac
import struct, sys, os


def _chunks(buf, start, end):
    p = start
    while p + 6 <= end:
        cid, ln = struct.unpack_from('<HI', buf, p)
        if ln < 6 or p + ln > end: break
        yield cid, p + 6, p + ln
        p += ln


def _cstr(buf, p):
    e = buf.index(b'\0', p)
    return buf[p:e].decode('latin-1'), e + 1


def _colour(buf, s, e):
    for cid, cs, ce in _chunks(buf, s, e):
        if cid in (0x0010, 0x0013): return list(struct.unpack_from('<3f', buf, cs))
        if cid in (0x0011, 0x0012): return [c / 255 for c in buf[cs:cs + 3]]
    return [0.8, 0.8, 0.8]


def parse(path):
    buf = open(path, 'rb').read()
    mats, objs = {}, []
    def walk(s, e):
        for cid, cs, ce in _chunks(buf, s, e):
            if cid in (0x4D4D, 0x3D3D): walk(cs, ce)
            elif cid == 0xAFFF:  # material
                m = {'name': 'm', 'rgb': [0.8, 0.8, 0.8], 'tex': None, 'trans': 0.0}
                for c2, s2, e2 in _chunks(buf, cs, ce):
                    if c2 == 0xA000: m['name'] = _cstr(buf, s2)[0]
                    elif c2 == 0xA020: m['rgb'] = _colour(buf, s2, e2)
                    elif c2 == 0xA050:  # transparency percentage
                        for c3, s3, e3 in _chunks(buf, s2, e2):
                            if c3 == 0x0030: m['trans'] = struct.unpack_from('<H', buf, s3)[0] / 100
                    elif c2 == 0xA200:
                        for c3, s3, e3 in _chunks(buf, s2, e2):
                            if c3 == 0xA300: m['tex'] = _cstr(buf, s3)[0]
                mats[m['name']] = m
            elif cid == 0x4000:  # named object
                name, p = _cstr(buf, cs)
                for c2, s2, e2 in _chunks(buf, p, ce):
                    if c2 != 0x4100: continue
                    o = {'name': name, 'v': [], 'f': [], 'fm': [], 'uv': []}
                    for c3, s3, e3 in _chunks(buf, s2, e2):
                        if c3 == 0x4110:
                            n = struct.unpack_from('<H', buf, s3)[0]
                            o['v'] = [struct.unpack_from('<3f', buf, s3 + 2 + 12 * k) for k in range(n)]
                        elif c3 == 0x4140:
                            n = struct.unpack_from('<H', buf, s3)[0]
                            o['uv'] = [struct.unpack_from('<2f', buf, s3 + 2 + 8 * k) for k in range(n)]
                        elif c3 == 0x4120:
                            n = struct.unpack_from('<H', buf, s3)[0]
                            o['f'] = [struct.unpack_from('<3H', buf, s3 + 2 + 8 * k) for k in range(n)]
                            o['fm'] = [None] * n
                            for c4, s4, e4 in _chunks(buf, s3 + 2 + 8 * n, e3):
                                if c4 == 0x4130:
                                    mn, q = _cstr(buf, s4)
                                    k = struct.unpack_from('<H', buf, q)[0]
                                    for j in range(k): o['fm'][struct.unpack_from('<H', buf, q + 2 + 2 * j)[0]] = mn
                    if o['v'] and o['f']: objs.append(o)
    walk(0, len(buf))
    return mats, objs


def convert(src, out):
    mats, objs = parse(src)
    names = list(mats) or ['default']
    if not mats: mats = {'default': {'name': 'default', 'rgb': [0.8, 0.8, 0.8], 'tex': None, 'trans': 0.0}}
    L = ['AC3Db']
    for n in names:
        m = mats[n]; r, g, b = m['rgb']
        L.append(f'MATERIAL "{n}" rgb {r:.4f} {g:.4f} {b:.4f}  amb 0.2 0.2 0.2  emis 0 0 0  spec 0.3 0.3 0.3  shi 16  trans {m["trans"]:.3f}')
    L += ['OBJECT world', f'kids {len(objs)}']
    for o in objs:
        L += ['OBJECT poly', f'name "{o["name"]}"']
        texm = next((mats[m]['tex'] for m in o['fm'] if m and mats.get(m, {}).get('tex')), None)
        if texm: L.append(f'texture "{texm}"')
        L.append(f'numvert {len(o["v"])}')
        L += [f'{x:.5f} {z:.5f} {-y:.5f}' for x, y, z in o['v']]
        L.append(f'numsurf {len(o["f"])}')
        for f, fm in zip(o['f'], o['fm']):
            mi = names.index(fm) if fm in names else 0
            L += ['SURF 0x10', f'mat {mi}', 'refs 3']
            for k in f:
                u, v = o['uv'][k] if k < len(o['uv']) else (0.0, 0.0)
                L.append(f'{k} {u:.5f} {v:.5f}')
        L.append('kids 0')
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    open(out, 'w').write('\n'.join(L) + '\n')
    return out


if __name__ == '__main__':
    print(convert(sys.argv[1], sys.argv[2]))
