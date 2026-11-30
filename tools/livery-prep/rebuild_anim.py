# Rebuild every FlightGear-based detailed exterior (control surfaces + gear/reverser animation from FlightGear's XML).
# python3 tools/livery-prep/rebuild_anim.py [id ...]   (no ids = all)
# Needs: OPENSKIES_SCRATCH = work folder holding bl/ (Blender 5 'bpy' venv), node_modules/.bin/gltfpack, fg/<zip name>/ (unzipped
# FlightGear aircraft) (the A340 post-import step is gearname_a340.py next to this script); FGMEMBERS = folder of git clones from
# github.com/FGMEMBERS (A330-200, A330-300, A340-600, A350XWB, A380, CSeries, 747-400, e-jet-family).
# Each model's wheel contacts are compared with the installed one; a change > 5 cm is not installed.
import json, os, re, subprocess, sys, shutil, glob, time
S = os.environ.get('OPENSKIES_SCRATCH', '/tmp/claude-0/-home-user-Microsoft-Flight/f6973abe-636d-50c9-ae1f-049b1d95449c/scratchpad')
R = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
L = R + '/tools/livery-prep'; T = R + '/tools/fg-cockpit'
PY = S + '/bl/bin/python'; GP = S + '/node_modules/.bin/gltfpack'
FGM = os.environ.get('FGMEMBERS', '/home/user/fgmembers')
W = S + '/anim'; os.makedirs(W, exist_ok=True); os.makedirs(S + '/static', exist_ok=True)

SRC = {  # key: (aircraft dir, root xml, keep regex, post-import step)
    'b757': (S + '/fg/757-200/757-200', 'Models/757-200.xml', r'/Models/(757-200\.ac|757-200RB211engines\.ac|winglets\.ac)', None),
    'b772': (S + '/fg/777/777', 'Models/777-200ER.xml', r'/Models/777-200ER\.ac', None),
    'b77f': (S + '/fg/777/777', 'Models/777-200F.xml', r'/Models/777-200LR\.ac', None),
    'b77w': (S + '/fg/777/777', 'Models/777-300ER.xml', r'/Models/777-300ER\.ac$', None),
    'b787': (S + '/fg/787-8/787-8', 'Models/787-8.xml', r'/Models/787-8\.ac', None),
    'b748i': (S + '/fg/747-8i/747-8i', 'Models/747-8i.xml', r'/Models/(747-8i\.ac|747-8i_gear\.ac)', None),
    'b748f': (S + '/fg/747-8i/747-8i', 'Models/747-8F.xml', r'/Models/(747-8F\.ac|747-8i_gear\.ac)', None),
    'a320': (S + '/fg/A320-family/A320-family', 'Models/A320neo-CFM.xml', r'/Models/(Fuselages/A320neo|Engines|Wings|LandingGears)/', None),
    'md11': (S + '/fg/MD-11/MD-11', 'Models/_md11f.xml', r'/Models/(MD-11F-GE\.ac|Cockpit/|Instruments/)', None),
    'a300': (S + '/fg/A300-600/A300-600', 'Models/A300-600F.xml', r'/Models/[A-Za-z0-9-]+\.ac$', None),
    'b717': (S + '/fg/717/717', 'Models/717-200.xml', r'/Models/(717-200\.ac|Flightdeck/|Instruments/)', None),
    'q400': (S + '/fg/QSeries/QSeries', 'Models/DH8D.xml', r'/Models/(q400\.ac|[^/]*\.ac$)', None),
    'atr': (S + '/fg/ATR-72-500/ATR-72-500', 'Models/ATR-72-500.xml', r'/Models/ATR-72-500(-engine)?\.ac$', None),
    'crj700': (S + '/fg/CRJ700-family/CRJ700-family', 'Models/CRJ700.xml', r'/Models/CRJ(700|900)(-engine|-maingear|-nosegear)?\.ac$', None),
    'crj900': (S + '/fg/CRJ700-family/CRJ700-family', 'Models/CRJ900.xml', r'/Models/CRJ(700|900)(-engine|-maingear|-nosegear)?\.ac$', None),
    'b767': (S + '/fg/767-300/767-300', 'Models/767-300.xml', r'/Models/(767-300|passengerdoor|cargodoor)\.ac$', None),
    'ka': (S + '/fg/Beechcraft-King-Air/Beechcraft-King-Air', 'Models/kingair.xml', r'/Models/(kingair\.ac|Interior/)', None),
    'pc12': (S + '/fg/Pilatus-PC-12/Pilatus-PC-12', 'Models/pc12.xml', r'/Models/(pc12\.ac|Interior/)', None),
    'pa28': (S + '/fg/Piper-PA-28/Piper-PA-28', 'Models/pa28.xml', r'/Models/(pa28\.ac|Interior/)', None),
    'sr22': (S + '/fg/SR22T/SR22T', 'Models/SR22T.xml', r'/Models/(SR22T\.ac|Interior/)', None),
    'c182': (S + '/fg/c182s/c182s', 'Models/c182s.xml', r'/Models/(c182s\.ac|interior-model\.ac|Instruments/)', None),
    'e175': (FGM + '/e-jet-family', 'XMLs/ERJ-175-Model.xml', r'/Models/erj175\.ac$', None),
    'e190': (FGM + '/e-jet-family', 'XMLs/ERJ-190-Model.xml', r'/Models/erj190\.ac$', None),
    'e195': (FGM + '/e-jet-family', 'XMLs/ERJ-195-Model.xml', r'/Models/erj195\.ac$', None),
    'a220': (FGM + '/CSeries', 'Models/CS300.xml', r'/Models/CS300\.ac$', None),
    'a350': (FGM + '/A350XWB', 'Models/A350XWB-900.xml', r'/Models/(A350XWB-900\.ac|LandingGears/.*\.ac)$', None),
    'a333': (FGM + '/A330-300', 'Models/A330-303-main.xml', r'/Models/(a330-300-main|cf6-80e1)\.ac$', None),
    'a332': (FGM + '/A330-200', 'Models/A330-203-main.xml', r'/Models/(a330-200-main|cf6-80e1)\.ac$', None),
    'a346': (FGM + '/A340-600', 'Models/A340-600.xml', r'/Models/A340\.ac$', 'gearname'),
    'b744': (FGM + '/747-400', 'Models/747-400.xml', r'/Models/747-400_(fuselage|gear|wings)\.ac$|GE_CF6-80C2B1F\.ac$', None),
    'a380': (FGM + '/A380', 'XML/_a380.xml', r'/Models/(a380|htp\.3ds|windshield\.3ds|Wings/(wings|cowling|cascade|pylon[1-4]\.3ds|bathtub\.3ds))(\.ac)?$', None),
}
IDS = {
    'b757-200': 'b757', 'b777-200er': 'b772', 'b777f': 'b77f', 'b777-300er': 'b77w', 'b777-9': 'b77w', 'b787-8': 'b787', 'b787-9': 'b787', 'b787-10': 'b787',
    'b747-8i': 'b748i', 'b747-8f': 'b748f', 'a319neo': 'a320', 'a321neo': 'a320', 'md-11f': 'md11', 'a300-600f': 'a300', 'b717-200': 'b717',
    'dash8-400': 'q400', 'atr72-600': 'atr', 'atr42-600': 'atr', 'crj700': 'crj700', 'crj900': 'crj900', 'b767-300er': 'b767', 'b767-400er': 'b767',
    'kingair350': 'ka', 'pc12': 'pc12', 'pa28': 'pa28', 'sr22': 'sr22', 'c172': 'c182', 'e175': 'e175', 'e190': 'e190', 'e190-e2': 'e190',
    'e195-e2': 'e195', 'a220-300': 'a220', 'a350-900': 'a350', 'a350-1000': 'a350', 'a330-300': 'a333', 'a330-900': 'a333', 'a330-200': 'a332',
    'a340-600': 'a346', 'b747-400': 'b744', 'a380-800': 'a380',
}

def resolve(p):
    if not isinstance(p, str): return p
    p = p.replace('<FGMEMBERS>', FGM)
    p = re.sub(r'<FGMEMBERS ([^>]+)>', lambda m: FGM + '/' + m.group(1), p)
    p = re.sub(r'<FlightGear ([^>]+)\.zip>', lambda m: S + '/fg/' + m.group(1), p)
    p = p.replace('/tmp/claude-0/-home-user-Microsoft-Flight/7889757d-bdc1-5f55-ad08-c795ee014965/scratchpad/work/src', S + '/fg')
    if p and not os.path.isabs(p) and re.search(r'\.(png|jpg)$', p): p = L + '/fg/' + p
    return p

def run(cmd, cwd=None):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    return r.returncode, r.stdout + r.stderr

ids = sys.argv[1:] or list(IDS)
done_src = {}
log = open(W + '/rebuild.log', 'a')
def say(*a):
    s = ' '.join(str(x) for x in a); print(s, flush=True); log.write(s + '\n'); log.flush()

for id_ in ids:
    key = IDS[id_]; d, xml, keep, post = SRC[key]
    bdir = W + '/src-' + key; os.makedirs(bdir, exist_ok=True)
    blend = bdir + '/ext.blend'
    if key not in done_src:
        t0 = time.time()
        rc, out = run([PY, '-I', T + '/bl_fg.py', '--', d, xml, blend, keep], cwd=bdir)
        if rc or not os.path.exists(blend): say('IMPORT FAILED', id_, key, out[-600:]); continue
        if post == 'gearname':
            rc, out = run([PY, '-I', os.path.dirname(os.path.abspath(__file__)) + '/gearname_a340.py', '--', blend, bdir + '/ext2.blend'], cwd=bdir)
            blend = bdir + '/ext2.blend'
        done_src[key] = blend
        say('import', key, '%.0fs' % (time.time() - t0))
    blend = done_src[key]
    cfg = json.load(open(L + '/fg/' + id_ + '.json'))
    if cfg.get('decal'): cfg['decal']['tex'] = resolve(cfg['decal']['tex'])
    if cfg.get('baseTex'): cfg['baseTex'] = {k: resolve(v) for k, v in cfg['baseTex'].items()}
    for k in list(cfg):
        if isinstance(cfg[k], str) and cfg[k].endswith('.png'): cfg[k] = resolve(cfg[k])
    odir = W + '/' + id_; os.makedirs(odir, exist_ok=True)
    cpath = odir + '/cfg.json'; json.dump(cfg, open(cpath, 'w'), indent=1)
    lay = S + '/lay-' + id_ + '.json'
    if not os.path.exists(lay):
        rc, out = run(['node', L + '/dump_layout.mjs', id_], cwd=R); open(lay, 'w').write(out)
    t0 = time.time()
    rc, out = run([PY, '-I', L + '/bl_fg_airliner.py', '--', blend, odir + '/ext.glb', cpath, lay], cwd=odir)
    mp = re.search(r'moving parts: .*', out)
    if rc or not os.path.exists(odir + '/ext.meta.json'): say('BUILD FAILED', id_, out[-800:]); continue
    new = json.load(open(odir + '/ext.meta.json')); mp_ = R + '/models/' + id_ + '.meta.json'
    old = json.load(open(mp_)) if os.path.exists(mp_) else {}  # new model: nothing to compare
    dmax = max([abs(a - b) for k in old.get('contacts', {}) for a, b in zip(old['contacts'][k], new['contacts'].get(k, [9e9] * 3))] or [0.0])
    if dmax > 0.05: say('CONTACTS MOVED', id_, round(dmax, 3), 'not installed'); continue
    if old and not os.path.exists(S + '/static/' + id_ + '.glb'):  # back up the original (pre-animation) model once
        shutil.copy(R + '/models/' + id_ + '.glb', S + '/static/' + id_ + '.glb'); shutil.copy(R + '/models/' + id_ + '.meta.json', S + '/static/' + id_ + '.meta.json')
    rc, gout = run([GP, '-i', odir + '/ext.glb', '-o', R + '/models/' + id_ + '.glb', '-cc', '-kn', '-km', '-vt', '14', '-vp', '16'])
    if rc: say('GLTFPACK FAILED', id_, gout[-300:]); continue
    # keep any meta keys the old file had that this exporter does not write (e.g. hand-made props)
    for k, v in old.items():
        if k not in new: new[k] = v
    json.dump(new, open(R + '/models/' + id_ + '.meta.json', 'w'), indent=1)
    say('OK', id_, '%.0fs' % (time.time() - t0), (mp.group(0) if mp else 'no moving parts'), 'size %.1f MB' % (os.path.getsize(R + '/models/' + id_ + '.glb') / 1e6), 'contacts Δ%.3f' % dmax)
