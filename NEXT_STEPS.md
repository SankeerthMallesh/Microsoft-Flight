# OpenSkies: next work (instructions for the next Claude session)

**Read this whole file first, then start working. Don't ask questions you can answer from the code.**

Repo: `SankeerthMallesh/Microsoft-Flight` on GitHub, branch `main`.
Deploy target: Cloudflare Pages project `openskies-flight` (https://openskies-flight.pages.dev).
If the user hands you a zip of the game, it should match the GitHub `main` branch. Work in the git repo and push to it, not in the zip.

## Before you start (local machine)

- Run the game locally: `python3 -m http.server 8765` in the repo, then open `http://127.0.0.1:8765/`. It needs internet for Cesium (cdn.jsdelivr.net).
- In-game check with Playwright (headless Chromium + SwiftShader, 1280×720). Menu flow: `#tileFly` → "Open hangar" → `.ac-item[data-ac="<id>"]` → `#hSelect` → type `KDAL` in `#airportSearch` and press Enter → `#startSel` = `runway` → `#flyBtn`. Wait ~25 s, then press `1` for the cockpit.
  Launch flags: `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`.
- Model tools (see `tools/fg-cockpit/README.md`): Python 3.11 venv with `bpy==5.0.1 numpy`, `npm i gltfpack@1.3.0`, `pip install pillow`.
- Physics gate: `node tools/fdm-harness.mjs` must end with `all checks within tolerance`.
- Work item checklist for each change: build → in-game screenshot → harness (physics) → commit → `git push origin main`.

## Goal

1. Give **every** aircraft a detailed exterior model (`detailed:`) and a 3D cockpit (`cockpit:`).
2. Make the **landing gear physics** and **wing aerodynamics** realistic.

## Ground rules (must follow)

- **Licences:** use only GPL (FlightGear), CC0 (Poly Haven, ambientCG) or CC BY assets, and credit every one in `models/CREDITS.md` and the README.
  - **Never** use MSFS, FSX, X-Plane payware or flightsim.to models.
  - If no open-licence model exists for a type, keep its current model and say so.
- **Never commit `config.js`.** It holds the user's Cesium token and is gitignored.
- **Commit and push to `main` after every single aircraft or physics change.** The user's usage limits run out mid-task, so nothing may be left unpushed.
  - Push with `git push -u origin main` and retry on network errors.
- **Physics changes:** `node tools/fdm-harness.mjs` must end with `all checks within tolerance` before you push.
  - Fighters: hold altitude at full afterburner (supersonic) without diving.
- **Model checks:** check every new cockpit or exterior in game with Playwright + SwiftShader screenshots before committing. Press key `1` for the cockpit view.
  - Chromium is pre-installed; don't run `playwright install`.
- **Size budget:** keep each `.glb` small (cockpits under about 7 MB, exteriors under about 10 MB) so the site stays fast. Never lower the render resolution floor (RPR 1.0); that made the game look pixelated before.

## Pipelines (already in the repo)

- **Cockpits:** `tools/fg-cockpit/README.md`, the step-by-step FlightGear → Blender → glb guide.
  - Sister types can reuse a deck with `offset` and `screenScale` (see `b737-max8` in `js/data/aircraft.js`).
- **Exteriors:**
  - `tools/livery-prep/` (`bl_prepare.py`, `bl_fg_airliner.py`)
  - `tools/fg-cockpit/bl_fg_exterior.py`
  - Copy how the `b777-300er` was done: a livery-mappable fuselage and fin, windows and doors decal, and gear groups.
- **FlightGear zips:** `https://mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/<Name>.zip`. Unzip each into its own empty directory.

## Status at handoff (59 aircraft types)

**3D cockpits: DONE for all 59 types** (session of 2026-11-28, every one checked in game with key `1`).
New FlightGear decks: 757-200 (also 767-300ER), 717, MD-11, A300-600, Dash 8 Q400, C182S (used for C172), PA-28, SR22T,
King Air, PC-12, ERJ-145 (used for the four E-Jets), PC-24 (used for G650/Global 7500/CJ4).
Shared decks for types with no open deck: A380 deck → A220, C919, A350-900/1000; A320 deck → SSJ100, A330s, A340-600; 777 deck → 767-400ER.
Steam-gauge decks get live round gauges: map `asi`, `ai`, `alt`, `tc`, `hi`, `vsi` in the cockpit config `screens` (see `ckc182.json`);
`js/main.js` crops each gauge from the live six-pack onto the face.
Cross-size deck offsets: `scratchpad xofs` rule = put the eye ~2.6 m (narrow-body) / 3.3 m (wide-body) behind the nose at (procedural eye height − 0.3 m).

**Detailed exteriors: DONE for 53 of 59 types** (2026-11-28/29). All FlightGear-based exteriors are built by
`tools/livery-prep/bl_fg_airliner.py` from `tools/livery-prep/fg/<id>.json` (FGMEMBERS GPL models: A220 (CS300), A330-200/-300
(also on the A330-900neo as a stand-in), A340-600, A350, A380 (its .3ds parts go through `tools/fg-cockpit/tds2ac.py`), 747-400,
E-Jets, plus the FlightGear zips used earlier). The 737 family uses Sketchfab CC BY models (`bl_stretch.py` variants).
**No open model exists** (keep the procedural model, say so): C919, SSJ100, G650, Global 7500, CJ4 (also not in the FlightGear
2020 package mirror, checked 2026-11-30). The 777-9 uses the 777-300ER stretched by +2.8 m as a stand-in (`fg/b777-9.json`).
Generated models: `geo.cabinWindows { w, h, n, oval }` sets a type's real window size/count (used for the G650's ovals).
The Global 7500 window size and the CJ4 tail (cruciform on the real aircraft?) were left unchanged: check reference photos first. Nearby GPL models that are
*different types* and were deliberately not used: Gulfstream G550, Challenger 650, Citation Bravo.

Re-check both lists with this command:

```bash
node -e "import('./js/data/aircraft.js').then(m=>{const L=Object.values(m).find(Array.isArray);console.log(L.filter(x=>!x.cockpit).map(x=>x.id).join(' '));console.log(L.filter(x=>!x.detailed).map(x=>x.id).join(' '))})"
```

## Order of work

1. ~~Quick cockpit wins~~ DONE and screenshot-checked.
   Offset rule for a shared deck: `offset = [xcg(type) − xcg(base), 0, groundZ(type) − groundZ(base)]` from `buildAircraft(ac).physics`.
2. ~~New cockpits~~ DONE (see status above). Known gaps: the C172 uses the 182S cabin; the PC-12 deck is the older analog panel (not NGX).
3. **Exteriors, family by family:** 787 → 747 → A320 family → A350 → A330/A340 → 757/767 → E-Jets/CRJ/ATR/Dash 8 → bizjets → GA.
4. ~~**Landing gear physics**~~ **DONE 2026-11-28** (`setupGear`/`strutForce`/`groundContact` in `js/sim/flightmodel.js`, visual strut travel in `animateParts`). Not yet done from the list below: bogie tilt, per-type real wheel/bogie positions, wheel spin. Design as implemented:
   - Contact points in `phys.gear` are the *static* wheel bottoms. Fully extended gear hangs `ext = dt0 + xs` lower.
   - Deflection `d = pen + ext`. Tyre only below `dt0` (0.03 m, GA 0.02): `F = Fpre·d/dt0`. Strut beyond: `x = d − dt0`, air spring `F = Fpre·(L/(L−x))^1.3`, `Fpre = 0.3·Fst`, `xs = 0.603·L`, stroke `S = 0.9·L` then bump stop `+20·Fst·(x−S)`.
   - `Fst` = gear's geometric static share (from nose/main x about the CG, model x = 0) × design weight `(oew + mtow)/2` × g, so the aircraft sits exactly at the builder pose.
   - Stroke: GA 0.15, mains `clamp(0.3 + mtow/1e6·0.4, 0.3, 0.55)`, nose 0.75 × main, fighters 0.3 (F/A-18 0.45). Static stiffness ≈ today's (~7–8 Fst/m), so the harness should stay close.
   - Damping: linear ζ 0.5 compression / 1.2 rebound on local stiffness and `share·mass`, plus orifice `0.6·Fst/9 · v|v|` in compression.
   - Tyres: lateral Pacejka `sin(1.4·atan(B·α))`, `B = 2.08/αpeak` (6° airliner, 8° GA); below 2 m/s keep today's linear velocity clamp; friction circle `√(1 − (Fl/μpFn)²)` (min 0.3).
   - Brakes: airliners/fighters anti-skid `μ = min(0.5·br, 0.9·μp)`; GA no anti-skid, capacity `0.36·br`, locks if > μp → sliding `0.75·μp`, lateral × 0.25. μp dry 0.6, wet 0.3 × (1 − 0.25·clamp((gs−40)/100)) × hydroplane `1 − 0.55·smoothstep((gs − 0.85Vp)/(0.3Vp))`, `Vp = 9√psi` (200 airliner, 35 GA, 300 fighter).
   - Steering: pedals ±7° (A320 6°, GA 10°), tiller 70° tapering with speed (GA castering 30° below 15 kt, fighters 45°). `main.js` already feeds yaw+roll into the tiller below 40 kt.
   - Visual compression: translate each leg node in `animateParts` (`js/world.js`) by `ext − d`, clamped to [−0.15, +0.12] m (nose→'nose', mainL→'left', mainR→'right', body gear → average of mains). Fixed-gear legs are part of the body: no visual.
   - Oleo struts: a spring-damper with preload and stroke, separate compression and rebound damping, and a bump stop.
   - Tyres: side grip that falls off as the tyre slides (a slip-angle curve), plus rolling resistance.
   - Wheels can lock under braking or hydroplane on wet runways (wet only).
   - Nosewheel steering: tiller and rudder-pedal angle limits.
   - Each type gets its real wheel and bogie positions, and bogies tilt on lift-off and touchdown.
   - Make the visible gear compress to match the physics.
5. **Wing physics:** (2026-11-30: spanwise high-lift devices in the strip stall - inboard flaps stall earlier, outboard slats later,
   zero-mean so CLmax is unchanged. Roll spoilers deliberately not split out of `Clda`: it is tuned on real roll rates and the FBW
   inverts it.) PARTLY DONE 2026-11-28: spanwise strip stall (6 strips/wing, washout, roll-rate + sideslip local alpha, root-first stall, autorotating wing drop) and Mach tuck above MMO, in `setupStrips` and the lift section of `js/sim/flightmodel.js`. Flaps/slats/spoilers/lift dump and ground effect already existed. Still to do: per-strip flap/slat spans, spoiler roll assist, take-off/landing distance references for more types in the harness.
   - Strip theory (lift computed in slices along the span) with wing twist (washout), so stalls start at the root and wings can drop.
   - Effects of each flap and slat setting, plus spoilers and speedbrakes (lift dump on landing).
   - Ground effect that grows as the wing nears the ground, so the plane floats in the flare.
   - Mach effects: buffet and tuck.
   - Validate against real takeoff and landing distances in `tools/fdm-harness.mjs` (add references there if missing).
6. **Graphics + FPS:** DONE 2026-11-29 (`js/world.js`): the 60 fps cap made Cesium skip vsyncs on 60 Hz screens (it renders only when
   MORE than 1000/target ms passed), so there is no cap on 60 Hz screens and a 62 fps cap on high-refresh screens (`detectRefreshRate`).
   `adaptQuality` is now a 10-rung ladder (MSAA → bloom → resolution to ~1.25x → shadows → distant tile detail → resolution to 1.0x),
   stepping down under ~50 fps and back up with back-off. Traffic model builds run in idle time. Never lower the 1.0x floor.
   2026-11-30: night city lights (NASA VIIRS Black Marble via GIBS, `World.addNightLights`, nightAlpha only) on Standard/Lite
   scenery, checked at 22:00 vs 13:00 near Waco. Photoreal mode hides the globe, so it has no city lights yet.
   Controls changed 2026-11-30: WASD fly, Q/E rudder, 1-9 thrust, Shift+1-4 cameras (`js/input.js`), tested in the browser.
   2026-12-01 main-thread work: parked aircraft use 1024x512 liveries built in idle time (`airportgates.js`); apron
   point-in-polygon has a bounding-box pre-check (`airportdetail.js`). Steady flight JS cost measured at ~2-3 ms/frame.
   Still to do: realism (lighting, water, photoreal night) and a real-GPU profile with photoreal tiles.
7. When finished, update the README credits and give the user the deploy script below.

## Moving parts: wings, tail, gear must not look frozen (user request)

Status (2026-11-29):
- **Done from FlightGear's own animations** for every FlightGear-based exterior: `tools/fg-cockpit/bl_fg.py` records each object's
  `<animation>` rotate/translate/spin (hinge in world FG coords, interpolation table, named groups, AC3D group names) as `o['fg_anim']`;
  `tools/livery-prep/fg_anim.py` turns them into separate nodes:
  - `meta.surfaces`: ailerons, elevators, rudder, flaps (with the FlightGear Fowler `slide`), slats, spoilers, with `maxDeg` from the tables.
  - `meta.gearAnim`: gear legs, bogies and doors with their full retraction chain baked at 21 gear positions relative to gear-down
    (identity when down, contacts unchanged), and thrust reversers (`driver: 'reverser'`, relative to stowed).
  - Runtime: `animateParts` in `js/world.js` interpolates the baked matrices (gear position / max engine `reverse`) and adds oleo travel.
  - Rebuild script used: `scratchpad/rebuild_anim.py` (source dir, root XML and keep regex for every exterior; copy it into tools/ if needed).
- Procedural models animate everything as before. Still frozen: the 737 family (Sketchfab, no animation data) and the fighters
  except the F-22/F-35 (hand-made `surfaces`).

- Also from FlightGear data (2026-11-29): wheels roll with ground speed (`gearAnim[].spin`: axle + measured radius), nose wheels
  steer with `fm.steerAngle` (`gearAnim[].steer`), engine fans spin with N1 (`meta.fans`, matched to the nearest engine by y).
- Livery mapping fixes (2026-11-29): UVs inset 6 texels inside their atlas strip (fin red bled under Delta noses); fuselage
  angle from height *and* width (`atan2`) so the chin no longer clamps to the keel. Older GLBs: `tools/livery-prep/uv_inset.py`.
  747s: `builderProfile` maps on the builder's own section, so the belly stays below the lower-deck windows (fixed 2026-11-30).

- Wing flex (2026-11-29) on the A330s, A350s, 777s and 787s: FlightGear flex chains (`aircraft/wingflex`, `wingflexer/z-m`) baked
  in `meta.flexSets` at lift fractions -0.5..2.5 (calibrated: tip rises 4 % / 787 5.5 % of its span station at 1 g); `world.updateFlex`
  drives them from CL·q·S / weight through a light spring; surfaces, fans and gear on a flexing section carry `flex: <set>`.
  Wingtip nav/strobe lights follow the flex (`flexTip`).
- Multiplayer pilots are drawn with their detailed models (`Traffic.variantFor`, `tg.mp`).

Still to do:
- DONE (2026-11-29): F-14 swing wings (Mach schedule 20-68 deg, driver 'sweep'), nozzles (driver 'nozzle', afterburner), surfaces
  and gear; F-15 surfaces, dorsal speedbrake (type 'speedbrake', no roll assist) and gear. `bl_fg_exterior.py` runs `fg_anim.build`;
  `propAlias` in `ext-f14d.json` maps generic MP channels; `jpeg: true` keeps textures small. Sources: FGMEMBERS f-14b / F-15,
  imported with `bl_fg.py -- f-14b Models/f-14b.xml ... '/Models/(f-14b\.ac|Cockpit/)'` and `-- F-15 Models/F-15C.xml ...
  '/Models/(f15c\.ac|nozzle[LR]\.ac|Cockpit/)'`.
- DONE (2026-11-30): F-16 surfaces, speedbrakes, nozzles and gear from the FlightGear 2020 package
  (https://mirrors.ibiblio.org/flightgear/ftp/Aircraft-2020/f16.zip, `Models/F-16.xml`; contacts and bbox unchanged).
- Bogie tilt (only the A330-300 has FlightGear data); A220 / A340 control surfaces (no FlightGear animation data). Checked: the
  CS100's animations cannot be reused on the CS300 - in the CS300 mesh the ailerons, elevators and flaps are not separate objects.
- Draw calls: moving parts raised the median detailed airliner from ~21 to ~74 draw calls (~105-120 for 747/A380/787/777).
  Retracted gear is now skipped; merging each node's materials would cut more.

Original to-do list (kept for reference):
To do, for every detailed model (and every new exterior from the list above):
1. In Blender, split each control surface into its own node: ailerons, elevators, rudder, flaps, slats, spoilers and speedbrakes.
   Write node names plus hinge lines (`p0`, `p1` in model coordinates, x forward, y left, z up) into the meta `surfaces` array, the same format as `models/f22a.meta.json`.
   `js/world.js` must read `meta.surfaces` for detailed models the way it does for the F-22.
2. **Gear:**
   - Separate nodes for each leg, door and bogie.
   - Retract and extend in sequence: doors open, then the leg swings, then the doors close.
   - Oleo compression driven by the physics strut length; wheels spin with ground speed; bogies tilt; the nosewheel steers.
3. **F-14D:** wing sweep animation (20° to 68°, driven by Mach).
   **F-15C:** the large dorsal speedbrake.
   **Fighters:** nozzle area that opens in afterburner.
4. **Wing flex:** the tips bend up with load factor (g) and bounce on touchdown and in turbulence.
   Use a vertex shader or a bend-bone setup; around 2–3 % of the span at 1 g for airliners (787 more), and none for fighters.
5. **Engines and props:**
   - Fan and prop spin speed follows N1 or RPM (blur disc at high RPM).
   - Reversers open on landing.
6. **Surface deflections:** driven by `fm.surf` (de, da, dr), `fm.flap`, `fm.spoiler` and `fm.gearPos`.
   Add rate limits, realistic maximum angles per type, and ground spoilers that deploy at touchdown.
   They should also move during the pre-flight control check on the ground.

## Bugs found by playtesting (headless Chromium, KDAL runway 13R; 737-800, C172, F-22A, A350-900)

All four loaded, spawned on the runway and switched to the cockpit view with **no JavaScript crashes**.
The test had no Cesium token, so the Google 3D scenery was not tested. Fix these:

1. **FIXED:** default livery (earlier) and the A350 wingtips (2026-11-28: smooth curved tips instead of 737-style winglets). Original report:
   **Wrong default livery:** starting the A350-900 with no livery chosen gave it **Southwest colours**.
   It should fall back to the type's own first livery (or the house livery), never another airline's 737 scheme.
   Also check the A350 exterior: from the chase camera it looked short, with vertical blended winglets like a 737.
2. **FIXED 2026-11-28:** GA types now get a KAP140-style autopilot bar (HDG/NAV/ALT/VS/APR/AP, no A/T) and the GA fuel bars no longer overlap. Original report:
   **The C172 has airliner systems:**
   - It shows an airliner autopilot bar (A/T, FLCH, VNAV, LNAV, APP, CMD) and a **GEAR** panel with gear lights, though the 172 has fixed gear.
   - Show a GA autopilot instead (KAP140-style HDG/NAV/APR/ALT/VS, no autothrottle) and hide the gear panel on fixed-gear types: C172, PA-28, SR22, and check the PC-12.
   - In the C172 engine panel the two "FUEL x gal" labels overlap.
3. **FIXED 2026-11-30:** the quick-keys bar sits between the mini map and the master warning/caution buttons and wraps; toasts
   moved to top 128px (checked at 1280x720 and 1920x1080). Original report:
   **Overlapping banners:** the "Parking brake set" toast sits on top of the key-help bar, and the help bar runs under the mini map at 1280×720.
   Move toasts below the help bar and let the help bar start right of the mini map (or wrap).
4. **The C172 has no 3D cockpit:** cockpit view shows a window frame plus a 2D panel. It is covered by the cockpit list above.
5. **Checked 2026-11-28:** on Pages every ADS-B call goes through `/api/feed` (`main.js` sets the proxy unless on localhost); Overpass sends CORS headers itself and failures are caught silently; local CORS errors back off (60 s × failures, max 15 min); the local `config.js` 404 is expected (gitignored, but the deploy script uploads it). Original report: locally, the browser blocks Overpass (OSM buildings) and the direct ADS-B calls (airplanes.live, adsb.lol, adsb.fi, OpenSky) because those sites don't allow other origins (CORS).
   Make sure the game always goes through the `/api/feed` relay on Pages, and that buildings fail quietly.
   Add the Overpass host to the relay allow-list if needed.
   One request returns 404 (probably the missing `config.js` locally); confirm and silence it.
6. ~~**Speed reads about 7 kt while parked.**~~ Confirmed 2026-11-28: ground speed is 0 with the parking brake set; the IAS is the wind. This is probably wind on the airspeed indicator; confirm it isn't the aircraft creeping with the parking brake set.
7. **Takeoffs tested 2026-11-30** with  (scripted pilot in the browser): A320neo rotates 133 kt / lifts off
   140 kt, 777-300ER 157 / 166, ATR 72 86 / 93, C172 47 / 49, F-16 147 / 202; all climb and retract the gear, no errors or crashes
   (an undamped bang-bang test pilot caused a pilot-induced oscillation on the F-16 at 10 Hz sim steps - not a game bug).
   Autoland tested with `tools/landing-test.cjs` (6 NM final, AP + A/T, then idle, reversers, brakes): A320neo 279 fpm / 495 m past
   the threshold / 1128 m rollout, 777-300ER 197 fpm / 630 m / 1661 m, ATR 72 343 fpm / 355 m / 1513 m; all on the centreline.
   Test harnesses must drive pitch/brakes through `Input.prototype.poll` (the game re-reads the keyboard every frame).
   Also all 59 types load and animate without errors (every-aircraft browser check). Night + storm (22:00, turbulence) checked
   2026-11-30 on A330-300, C172, F-14D: no errors; the ATC subtitle now places itself below the quick-keys bar (it overlapped it).
   Original note: a full takeoff, cruise and landing in the browser, and night, rain and live traffic.
   Run a scripted flight per category (airliner, GA, fighter) with Playwright and check for stalls, gear and ground bugs and console errors.

## Added on user request (2026-11-29)
- **Multiplayer** (`multiplayer/` Cloudflare Worker + Durable Objects, `js/multiplayer.js`): server list (6 official + player-made,
  each with a map = start airport), other pilots drawn through the traffic system, chat (Enter). Tested with two browsers locally.
  Other pilots use the same detailed livery-painted model as the player (`Traffic.variantFor`, `tg.mp`); a joining pilot
  lines up further down the runway if the spot is taken (server keeps each pilot's last position). Gap: no collisions.
- **Place / address search in flight** (map search box, Enter = OpenStreetMap Nominatim): pin + line, directions card, autopilot steering.
- **`deploy.sh`** deploys the Worker, writes its URL into the local `config.js` and deploys Pages straight from the folder (no copy:
  the user's Mac was out of disk space).

## Deploy script for the user
```bash
cd ~/Microsoft-Flight && git fetch --depth 1 origin main && git reset --hard FETCH_HEAD && git reflog expire --expire=now --all && git gc --prune=now --quiet && bash deploy.sh
```
(Shallow fetch + gc: the user's Mac is nearly full and every model rebuild adds ~10-80 MB of git history. The old one-liner below is superseded.)



```bash
cd ~/Microsoft-Flight && git fetch origin && git reset --hard origin/main && rm -rf /tmp/openskies-deploy && mkdir /tmp/openskies-deploy && rsync -a --exclude .git ./ /tmp/openskies-deploy/ && npx wrangler pages deploy /tmp/openskies-deploy --project-name openskies-flight --branch main --commit-dirty=true && open https://openskies-flight.pages.dev
```
