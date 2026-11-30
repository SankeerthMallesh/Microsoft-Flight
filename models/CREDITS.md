# Third-party 3D models

These detailed aircraft models come from Sketchfab under Creative Commons licenses.
OpenSkies modified them: rescaled them to real-world dimensions, re-aligned them to the
flight-model axes, remapped the fuselage and tail UVs for the livery painter, regrouped
the landing gear and simplified some parts.

| File | Original model | Author | License |
| --- | --- | --- | --- |
| `b737-800.glb` | [B737-800 Model](https://sketchfab.com/3d-models/b737-800-model-6cbe380405794ea69d6b0a3d144dd1af) | [hakai315](https://sketchfab.com/hakai315) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| `b737-max8.glb` | [Boeing 737 MAX 8](https://sketchfab.com/3d-models/boeing-737-max-8-380d0315b8774117a3b1820f4857e00e) | [Dlourine](https://sketchfab.com/fDlruosne) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |
| `a320neo.glb` | [Airbus A320-200 V2](https://sketchfab.com/3d-models/airbus-a320-200-v2-c078f9af15884a6b820c7e778831b110) (shown as A320neo; landing gear added) | [Dlourine](https://sketchfab.com/fDlruosne) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |

### FlightGear exteriors (GPL)

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `b757-200.glb` | Boeing 757-200 for [FlightGear](https://www.flightgear.org/) (exterior, RB211 engines, winglets, landing gear), from the official FlightGear aircraft download mirror | Liam Gathercole, Skyop, Isaias Prestes (original model); Juuso Tapaninen (exterior rework); John Williams (tikibar); evaair214 (winglets) and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted with `tools/livery-prep/bl_fg_airliner.py` (config `tools/livery-prep/fg/b757-200.json`): aligned to the sim axes and real
length, fuselage and fin remapped to the livery atlas so every OpenSkies livery paints on, the Finnair titles removed from the base
texture so doors, windows and markings come through as a decal over any livery, engine cowls painted in the livery's engine colour,
and the gear grouped into nose/left/right nodes with measured wheel contacts.

| `b777-200er.glb`, `b777f.glb` | Boeing 777 Series for [FlightGear](https://www.flightgear.org/) (777-200ER and 777-200LR/777F exteriors), from the official FlightGear aircraft download mirror | Syd Adams (3D models) and the 777 contributors listed for the flight deck below | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |
| `b777-9.glb` | The FlightGear Boeing 777-300ER exterior (same source as above) stretched with two fuselage plugs to the 777-9 length; a stand-in until an open 777-9 model exists (it keeps the -300ER wings, without folding tips, and its engines) | Syd Adams and the 777 contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (configs `tools/livery-prep/fg/b777-200er.json`, `b777f.json`); the base textures had their airline paint
painted out so only windows, doors and markings remain as the decal (the freighter has no window decal).

| `b787-8.glb`, `b787-9.glb`, `b787-10.glb` | Boeing 787-8 Dreamliner for [FlightGear](https://www.flightgear.org/) (exterior), from the official FlightGear aircraft download mirror | Joshua W (original model), Omega95, Redneck, Jentron, Hooray, Thomas Albrecht and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (configs `tools/livery-prep/fg/b787-*.json`); the Boeing house colours were painted out of the base texture
(windows and doors kept as the decal). The 787-9 and 787-10 are the 787-8 model with fuselage plugs ahead of and behind the wing
(+6.1 m and +11.6 m), matching their real lengths.

| `b747-8i.glb`, `b747-8f.glb` | Boeing 747-8i / 747-8F for [FlightGear](https://www.flightgear.org/) (exteriors and landing gear), from the official FlightGear aircraft download mirror | John Williams; Gijs de Rooy (original 747-8), Grupo FGBr and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (configs `tools/livery-prep/fg/b747-8i.json`, `b747-8f.json`; the decal base is the package's own plain
`fuselage.png` / `freighter.png`, given here as a path inside the FlightGear zip). The four main gear legs are grouped into left/right.

| `a319neo.glb`, `a321neo.glb` | Airbus A320-family for [FlightGear](https://www.flightgear.org/) (A320neo CFM LEAP exterior, sharklets, landing gear), from the official FlightGear aircraft download mirror | Josh Davidson (Octal450), Jonathan Redpath, merspieler, Matthew Maring, Thorsten Herrmann, Semir Gebran and contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (configs `tools/livery-prep/fg/a319neo.json`, `a321neo.json`): the A320neo fuselage is shortened (−1.6 m ahead of
and −2.13 m behind the wing) for the A319neo and stretched (+4.27 m / +2.67 m, the real A321 plugs) for the A321neo. The model's own
window geometry is kept, so no window decal is used.

| `md-11f.glb` | McDonnell Douglas MD-11F (GE) for [FlightGear](https://www.flightgear.org/) (exterior, landing gear incl. centre gear), from the official FlightGear aircraft download mirror | Josh Davidson (Octal450), Semir Gebran (CaptB), John Williams (tikibar), Jormapaappa1235 (3D, textures) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (config `tools/livery-prep/fg/md-11f.json`); the fin is part of the FlightGear fuselage mesh, so faces above
the tail-engine fairing are mapped as fin (`finSplit`, new in `bl_fg_airliner.py`).

| `a300-600f.glb` | Airbus A300-600F for [FlightGear](https://www.flightgear.org/) (exterior, CF6 engines, landing gear), from the official FlightGear aircraft download mirror | Toryx, Airbus330, Pierre Duval and FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (config `tools/livery-prep/fg/a300-600f.json`; no window decal on the freighter).

| `b717-200.glb` | Boeing 717-200 for [FlightGear](https://www.flightgear.org/) (exterior, BR715 engines, landing gear), from the official FlightGear aircraft download mirror | Gary Neely (3D) and Ryan "Skyop" Miller (3D, FDM, systems) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (config `tools/livery-prep/fg/b717-200.json`; the model's own window geometry is kept).

| `dash8-400.glb` | Bombardier QSeries (Dash 8 Q400) for [FlightGear](https://www.flightgear.org/) (exterior, nacelles, landing gear), from the official FlightGear aircraft download mirror | MaverickAlex, Florian K (3D), Benedikt Wolf (D-ECHO), Joshua Davidson (Octal450) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) or later |

Converted the same way (config `tools/livery-prep/fg/dash8-400.json`); the FlightGear propeller blades are replaced by OpenSkies'
spinning propellers at the measured hubs (`props`, new in `bl_fg_airliner.py`).

| `atr72-600.glb`, `atr42-600.glb` | ATR 72-500 for [FlightGear](https://www.flightgear.org/) (exterior, nacelles, landing gear), from the official FlightGear aircraft download mirror | Ryan Miller (3D and FDM) and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (configs `tools/livery-prep/fg/atr72-600.json`, `atr42-600.json`), with OpenSkies' spinning propellers at the
measured hubs. The ATR 42 is the ATR 72 fuselage shortened by 4.5 m (it keeps the ATR 72's 27 m wing; the real ATR 42 spans 24.6 m).

| `crj700.glb`, `crj900.glb` | CRJ700 family for [FlightGear](https://www.flightgear.org/) (CRJ700 and CRJ900 exteriors, engines, landing gear), from the official FlightGear aircraft download mirror | Ryan "Skyop" Miller, Henning S., D-JSB, Daniel M. and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (configs `tools/livery-prep/fg/crj700.json`, `crj900.json`; decal from the package's blank paint texture).

`b737-700.glb` and `b737-900er.glb` are the CC BY 4.0 "B737-800 Model" by [hakai315](https://sketchfab.com/hakai315) above, and
`b737-max7.glb`, `b737-max9.glb`, `b737-max10.glb` the CC BY 4.0 "Boeing 737 MAX 8" by [Dlourine](https://sketchfab.com/fDlruosne),
shortened or stretched with fuselage plugs ahead of and behind the wing to each type's real length (`tools/livery-prep/bl_stretch.py`,
which also re-derives the livery mapping along the new length).

| `b767-300er.glb`, `b767-400er.glb` | Boeing 767-300 for [FlightGear](https://www.flightgear.org/) (exterior, engines, landing gear), from the official FlightGear aircraft download mirror | Liam Gathercole and Isaias V. Prestes (model, animations), John Williams and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (configs `tools/livery-prep/fg/b767-300er.json`, `b767-400er.json`; airline paint removed from the base
texture for the window/door decal). The 767-400ER is the 767-300 with plugs fore (+3.35 m) and aft (+3.08 m) of the wing.

| `kingair350.glb` | Beechcraft King Air for [FlightGear](https://www.flightgear.org/) (exterior, nacelles, landing gear), from the official FlightGear aircraft download mirror | Emmanuel Baranger (3D, FDM) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (config `tools/livery-prep/fg/kingair350.json`; fin split from the fuselage mesh, spinning props at the measured hubs,
model set 1 m aft of the procedural nose so the main wheels sit behind the centre of gravity).

| `pc12.glb` | Pilatus PC-12 for [FlightGear](https://www.flightgear.org/) (exterior, landing gear), from the official FlightGear aircraft download mirror | Emmanuel Baranger (3D, FDM) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (config `tools/livery-prep/fg/pc12.json`; fin split from the fuselage mesh, spinning prop at the measured hub,
model set 1 m aft of the procedural nose so the main wheels sit behind the centre of gravity).

| `pa28.glb` | Piper PA-28 "Cherokee" for [FlightGear](https://www.flightgear.org/) (exterior, fixed gear), from the official FlightGear aircraft download mirror | Emmanuel Baranger (3D, FDM), 5H1N0B1, VonS | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (config `tools/livery-prep/fg/pa28.json`; fin split from the fuselage mesh, spinning prop at the measured hub,
main wheels set behind the centre of gravity).

| `sr22.glb` | Cirrus SR22T for [FlightGear](https://www.flightgear.org/) (exterior, fixed gear), from the official FlightGear aircraft download mirror | Benedikt Wolf (D-ECHO) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (config `tools/livery-prep/fg/sr22.json`; fin split from the fuselage mesh, spinning prop at the measured hub,
main wheels set behind the centre of gravity).

| `c172.glb` | Cessna 182S for [FlightGear](https://www.flightgear.org/) (exterior, fixed gear), from the official FlightGear aircraft download mirror, shown as the 172S | Heiko Schulz (HHS81; 3D model, textures), Gilberto Agostinho, Benedikt Hallinger and contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (config `tools/livery-prep/fg/c172.json`). No open-licence 172 model is on the FlightGear aircraft mirror; the 182S
shares the Cessna high-wing airframe. Its wings are part of the fuselage mesh, so faces beyond the cabin (`fusMaxY`, new in
`bl_fg_airliner.py`) take the livery's wing colour instead of the fuselage livery.

| `e175.glb`, `e190.glb`, `e190-e2.glb`, `e195-e2.glb` | Embraer E-Jet family for [FlightGear](https://www.flightgear.org/) (E175, E190, E195 exteriors), from the FGMEMBERS collection of GPL FlightGear aircraft (github.com/FGMEMBERS/e-jet-family) | Narendran Muraleedharan (Omega95), with Skyop, HanselVB, AndersG, Brandano, Geir and the E-Jet livery team (see its Thanks.txt) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (configs `tools/livery-prep/fg/e175.json`, `e190.json`, `e190-e2.json`, `e195-e2.json`; scaled 1–2 % to the real
lengths, decal from the package's blank paint textures). The E190-E2 uses the E190 airframe and the E195-E2 is the E195 with
fuselage plugs (+2.85 m); their newer wings and engines are not modelled.

| `a220-300.glb` | Bombardier CSeries CS300 (now Airbus A220-300) for [FlightGear](https://www.flightgear.org/), from the FGMEMBERS collection of GPL FlightGear aircraft (github.com/FGMEMBERS/CSeries) | ACJZA, Joshua Davidson (it0uchpods/411), Jonathan Redpath, D-ECHO, Pakistan-1, Gabriel Hernandez | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (config `tools/livery-prep/fg/a220-300.json`; scaled 1.4 % to the real length, its own cabin-window glass kept).

| `a350-900.glb`, `a350-1000.glb` | Airbus A350 XWB-900 for [FlightGear](https://www.flightgear.org/), from the FGMEMBERS collection of GPL FlightGear aircraft (github.com/FGMEMBERS/A350XWB) | vezza and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |
| `a330-300.glb`, `a330-900.glb` | Airbus A330-300 for [FlightGear](https://www.flightgear.org/), from the FGMEMBERS collection (github.com/FGMEMBERS/A330-300); also used as a stand-in for the A330-900neo (CF6 nacelles and original wingtips) | Ampere K Hardraade (3D, FDM), Skyop (systems, instruments) and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |
| `a330-200.glb` | Airbus A330-200 for [FlightGear](https://www.flightgear.org/), from the FGMEMBERS collection (github.com/FGMEMBERS/A330-200) | Ampere K Hardraade (3D, FDM), Skyop (systems, instruments) and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |
| `a340-600.glb` | Airbus A340-600 for [FlightGear](https://www.flightgear.org/), from the FGMEMBERS collection (github.com/FGMEMBERS/A340-600); base livery made by painting the titles out of the bundled Air Canada livery | Liam Gathercole, with Michael Gilliat, Isaías V. Prestes, Patrick Quaedackers, Julio Coello, XSaint, Malikrocks, Heiko Schulz and other FlightGear contributors | [GNU GPL v3](https://www.gnu.org/licenses/gpl-3.0.html) |
| `b747-400.glb` | Boeing 747-400 for [FlightGear](https://www.flightgear.org/), from the FGMEMBERS collection (github.com/FGMEMBERS/747-400); base livery from its bundled blank livery | Gijs de Rooy (main developer), with Jonathan Redpath, Ivan Ngeow, Ron Jensen, Markus Bulik, Syd Adams, Torsten Dreyer and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |
| `a380-800.glb` | Airbus A380 for [FlightGear](https://www.flightgear.org/), from the FGMEMBERS collection (github.com/FGMEMBERS/A380); its .3ds parts (tailplane, pylons, wing fairing) converted to AC3D; base livery made by painting the titles out of the bundled Airbus house livery | Ampere K. Hardraade, I. Cunningham, F. Dalvi, S. Hamilton and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (configs `tools/livery-prep/fg/a350-900.json`, `a350-1000.json`; the -1000 is the -900 with fuselage plugs,
+3.6 m ahead of and +3.4 m behind the wing). New converter options used here: `maxEdge` (finer skin subdivision), `profSmooth` and
`robustProfile` (keep the livery lines straight across gaps in the fuselage mesh).

## 3D cockpit (FlightGear, GPL)

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `b737-800-cockpit.glb` | Boeing 737-800 for [FlightGear](https://www.flightgear.org/) (flight deck, panels, pedestal, overhead and instruments), from the official FlightGear aircraft download mirror | Innis Cunningham (3D and panel), Syd Adams (glass instruments), David Culp, Michael Soitanen and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) or later |

OpenSkies converted the cockpit from AC3D to glTF, aligned it with the sim's model axes,
darkened untextured placeholder faces, baked ambient-occlusion contact shadows (Blender Cycles), switched cut-out textures to alpha masks and
compressed it with meshoptimizer. The live PFD, ND and EICAS are drawn by OpenSkies
and projected onto the model's display screens. The 737 MAX 8 reuses this flight deck,
repositioned to the MAX fuselage and with larger display units.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `a320neo-cockpit.glb` | Airbus A320-family for [FlightGear](https://www.flightgear.org/) (flight deck, overhead, pedestal, MCDUs, radios and display units), from the official FlightGear aircraft download mirror | Josh Davidson (Octal450), Jonathan Redpath, merspieler, Matthew Maring, Thorsten Herrmann, Semir Gebran (3D and textures) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way as the 737 flight deck (glTF, aligned to the A320neo model, baked ambient occlusion,
web-optimised textures). OpenSkies draws the live PFD, ND, ECAM and standby displays onto its screens.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `b777-300er-cockpit.glb` | Boeing 777 Series for [FlightGear](https://www.flightgear.org/) (flight deck, overhead, glareshield, pedestal, CDUs, radios, standby instruments), from the official FlightGear aircraft download mirror | Syd Adams (3D models), Justin Smithies, Karla, Thorsten Brehm, Joshua Davidson, Isaak Dieleman, Sidi Liang, Yongfan Li, Valkmjolnir, Lars Van Hattum and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (glTF, aligned to the 777 model with FlightGear's real eye height above the wheels, over-dense knobs and screws
decimated, baked ambient occlusion, web-optimised). The 777-200ER, 777F and 777-9 reuse this flight deck, repositioned to their noses.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `b787-9-cockpit.glb` | Boeing 787-8 Dreamliner for [FlightGear](https://www.flightgear.org/) (flight deck, overhead, glareshield, pedestal), from the official FlightGear aircraft download mirror | Omega95 (cockpit), Joshua W (original model), Redneck, Jentron, Hooray, Thomas Albrecht (radi) and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way; the FlightGear display pages were removed and the display units turned into dark glass for OpenSkies' live
PFD, ND, EICAS and standby displays. The 787-8 and 787-10 reuse this flight deck, repositioned to their noses.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `a380-800-cockpit.glb` | Airbus A380 for [FlightGear](https://www.flightgear.org/) (flight deck, front panel, glareshield, overhead, pedestal), from the official FlightGear aircraft download mirror | K. Ampere, I. Cunningham, F. Dalvi, S. Hamilton and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way; FlightGear's own PFD/EWD needle objects were removed so OpenSkies' live displays sit on the portrait
display units, and a missing lower-display face was capped.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `b747-8i-cockpit.glb` | Boeing 747-8i for [FlightGear](https://www.flightgear.org/) (flight deck, overhead, glareshield, pedestal, cockpit shell), from the official FlightGear aircraft download mirror | John Williams; original cockpit by Gijs de Rooy (with Ivan Ngeow, Jentron, Syd Adams, Torsten Dreyer, Markus Bulik); Grupo FGBr (Aurino das Neves, Isaias Prestes, Rick Britto, Wagner Silva) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way. The 747-8F and 747-400 reuse this flight deck, repositioned to their noses.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `crj700-cockpit.glb` | CRJ700 family for [FlightGear](https://www.flightgear.org/) (flight deck, overhead, glareshield, pedestal, CDUs, standby), from the official FlightGear aircraft download mirror | Ryan "Skyop" Miller, Henning S., D-JSB, Daniel M. and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way; OpenSkies draws its live PFD, ND, EICAS and standby onto the six display units. The CRJ900 reuses it.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `atr72-600-cockpit.glb` | ATR 72-500 for [FlightGear](https://www.flightgear.org/) (flight deck, overhead, glareshield, pedestal, standby gauges), from the official FlightGear aircraft download mirror | Ryan Miller (3D and FDM) and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way. The -500's analog engine gauges were replaced by a centre display unit (as on the -600) carrying OpenSkies'
live engine display; the live PFD and ND sit on the EADI/EHSI tubes. The ATR 42-600 reuses this flight deck.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `b757-200-cockpit.glb` | Boeing 757-200 for [FlightGear](https://www.flightgear.org/) (flight deck, overhead, glareshield, MCP, pedestal, yokes, CDUs and standby instruments), from the official FlightGear aircraft download mirror | Liam Gathercole, Skyop, Isaias Prestes (original model); Juuso Tapaninen (exterior and cockpit rework); John Williams (tikibar); Jaap Keuter and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way; FlightGear's EADI/EHSI/EICAS page objects were removed so OpenSkies' live PFD, ND and EICAS sit on the
display tubes. The 767-300ER reuses this flight deck (the 757 and 767 share a common flight deck and type rating).

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `b717-200-cockpit.glb` | Boeing 717-200 for [FlightGear](https://www.flightgear.org/) (flight deck shell, overhead, glareshield, pedestal, seats and display units), from the official FlightGear aircraft download mirror | Gary Neely (3D, cockpit shell) and Ryan "Skyop" Miller (3D, FDM, systems) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way; FlightGear's six display pages were removed so OpenSkies' live PFD, ND and EICAS sit on the display units.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `md-11f-cockpit.glb` | McDonnell Douglas MD-11 for [FlightGear](https://www.flightgear.org/) (flight deck, overheads, glareshield FCP, pedestal, MCDUs, standby instruments), from the official FlightGear aircraft download mirror | Josh Davidson (Octal450; systems, instruments), Semir Gebran (CaptB), John Williams (tikibar) and Jormapaappa1235 (3D, textures) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way (dense parts decimated); OpenSkies draws its live PFD, ND, engine and standby displays on the six display units.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `a300-600f-cockpit.glb` | Airbus A300-600 for [FlightGear](https://www.flightgear.org/) (flight deck, panels, overhead, pedestal, yokes, gauges and EFIS/ECAM units), from the official FlightGear aircraft download mirror | Pierre Duval (flight deck), Toryx and Airbus330 (models) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way; FlightGear's EADI/EHSI page objects were removed so OpenSkies' live PFD and ND sit on the EFIS tubes and its
engine display on the ECAM screen. The eye was raised above FlightGear's freighter view to clear the glareshield.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `dash8-400-cockpit.glb` | Bombardier QSeries (Dash 8 Q400) for [FlightGear](https://www.flightgear.org/) (flight deck, overhead, glareshield, pedestal, side and circuit-breaker panels, display units), from the official FlightGear aircraft download mirror | MaverickAlex (original Dash 8), Florian K (cockpit and exterior 3D), Benedikt Wolf (D-ECHO; systems, instruments, 3D), Joshua Davidson (Octal450; FDM) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) or later |

Converted the same way; the Q100–Q300 instruments and variant panels were left out, so the five Q400 display units carry
OpenSkies' live PFD, ND and engine display (top square of each portrait display) and the standby display.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `c182s-cockpit.glb` | Cessna 182S for [FlightGear](https://www.flightgear.org/) (cabin interior, panel, avionics stack, gauges, yokes, seats, plus the cabin shell, wings and struts seen from the seat), from the official FlightGear aircraft download mirror | Heiko Schulz (HHS81; 3D model, textures), Gilberto Agostinho, Benedikt Hallinger, onox, Wayne Bragg, Ron Jensen, Daniel Dubreuil, Stuart Buchanan, David Megginson and contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way. OpenSkies draws its live six-pack (airspeed, attitude, altimeter, turn coordinator, heading, vertical speed)
onto the six gauge faces. Used for the Cessna 172S (no open-licence 172 cockpit is on the FlightGear aircraft mirror; the 182S has
the same Cessna single-engine panel layout), moved 0.37 m forward and 0.12 m down for the 172's shorter nose and lower cabin.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `pa28-cockpit.glb` | Piper PA-28 "Cherokee" for [FlightGear](https://www.flightgear.org/) (cabin interior, panel, gauges, radios, plus the cabin shell and wings seen from the seat), from the official FlightGear aircraft download mirror | Emmanuel Baranger (3D, FDM), 5H1N0B1 (systems), VonS (FDM) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way; OpenSkies draws its live six-pack onto the six flight-instrument faces.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `sr22-cockpit.glb` | Cirrus SR22T for [FlightGear](https://www.flightgear.org/) (cabin interior, Perspective panel, standby, plus the cabin shell, doors and wings), from the official FlightGear aircraft download mirror | Benedikt Wolf (D-ECHO) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way; OpenSkies draws its live PFD and moving map onto the two Perspective displays and the standby on the MD302.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `kingair350-cockpit.glb` | Beechcraft King Air for [FlightGear](https://www.flightgear.org/) (cockpit interior, panels, EFIS, engine gauges, pedestal, plus the cabin shell, wings and nacelles), from the official FlightGear aircraft download mirror | Emmanuel Baranger (3D, FDM) and FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way; OpenSkies draws its live PFD and ND on the EADI/EHSI and live airspeed and turn coordinator gauges.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `pc12-cockpit.glb` | Pilatus PC-12 for [FlightGear](https://www.flightgear.org/) (cockpit interior, panel, gauges, radios, plus the cabin shell and wings), from the official FlightGear aircraft download mirror | Emmanuel Baranger (3D, FDM) and FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way; OpenSkies draws live airspeed, attitude, altimeter, HSI and vertical-speed gauges on the pilot's panel.
The open model has the earlier analog PC-12 panel, not the NGX's glass deck (no open-licence NGX deck exists).

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `erj145-cockpit.glb` | Embraer ERJ-145 for [FlightGear](https://www.flightgear.org/) (flight deck, overhead, glareshield, pedestal, yokes, display units), from the official FlightGear aircraft download mirror | Emmanuel Baranger (3D, FDM) and FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way; OpenSkies draws its live PFD, ND and EICAS on the five portrait display units. No open-licence E-Jet deck
exists, so the E175, E190, E190-E2 and E195-E2 use this Embraer deck, repositioned to their noses.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `pc24-cockpit.glb` | Pilatus PC-24 for [FlightGear](https://www.flightgear.org/) (flight deck, panel, display units, pedestal, yokes), from the official FlightGear aircraft download mirror | Emmanuel Baranger (3D, FDM) and FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way; OpenSkies draws its live PFD, map and engine display on the display units. No open-licence deck exists for
the G650ER, Global 7500 or Citation CJ4, so they use this modern business-jet deck, repositioned to their noses and eye heights.

### Shared flight decks for types with no open-licence deck of their own

No GPL/CC deck exists for these types, so each reuses the closest open deck above, repositioned to its own nose and eye height:
A220-300, C919 and A350-900/1000 use the A380 deck (sidestick glass decks; the A350 deck is derived from the A380's); SSJ100,
A330-200/300/900 and A340-600 use the A320-family deck (the FlightGear A340-600 deck is only a 39-object placeholder, and the
A330/A340 share the A320's layout); the 767-400ER uses the 777 deck (it has 777-style LCDs).

## Military jets

| File | Original model | Author | License |
| --- | --- | --- | --- |
| `fa18ef.glb`, `fa18ef-cockpit.glb` | [Boeing F/A-18E "Super Hornet"](https://sketchfab.com/3d-models/boeing-fa-18e-super-hornet-9e852037bf2141dcb3fda17013958131) | [ioai25312](https://sketchfab.com/ioai25312) | [CC BY 4.0](http://creativecommons.org/licenses/by/4.0/) |

OpenSkies rescaled the Super Hornet to real dimensions (18.3 m), re-aligned it to the flight-model axes, grouped the landing gear
for retraction, made the canopy clear glass, split out the cockpit (baked ambient occlusion) and added display/HUD quads so its
DDIs, UFCD, MPCD and HUD show OpenSkies' live displays.

### FlightGear (GPL)

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `f22a.glb` | Lockheed-Martin FA-22A Raptor for [FlightGear](https://www.flightgear.org/) (exterior, landing gear, control surfaces, thrust-vectoring nozzles, cockpit interior), from the official FlightGear aircraft download mirror | Fabrizio Fracaroli (AeroFab, 2010) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |
| `f22a-cockpit.glb` | Lockheed-Martin FA-22A Raptor for FlightGear (cockpit tub, instrument panel, ICP, HUD, side consoles, seat, stick and throttle, with the airframe seen from the cockpit) | Fabrizio Fracaroli (AeroFab, 2010) | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted from AC3D to glTF and aligned to the sim's model axes; landing gear grouped per leg (hidden when retracted),
flaperons, ailerons, all-moving stabilators, twin rudders and the 2D thrust-vectoring nozzle flaps exported as hinged parts
animated by the flight controls (hinge lines in `f22a.meta.json`). Uses the model's own grey USAF scheme; meshoptimizer-compressed.

| `f15c.glb`, `f15c-cockpit.glb` | F-15 Eagle for [FlightGear](https://www.flightgear.org/) (exterior, canopy, landing gear, nozzles; front cockpit with HUD, VSD, MPCD and TEWS), from the official FlightGear aircraft download mirror | Enrique Laso "Flying toaster" (3D model), Richard Harrison (zaretto; systems, cockpit, FDM) and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |
| `f16c.glb`, `f16c-cockpit.glb` | F-16 Fighting Falcon for [FlightGear](https://www.flightgear.org/) (exterior, gold-tinted canopy, gear, P&W nozzle; MLU cockpit with HUD, MFDs, ICP, consoles), from the official FlightGear aircraft download mirror | Erik Hofman (main author), Martin "Pegasus" Schmitt and Prohm "Rama" Snitwong (cockpit textures and layout), Nikolai V. Chr. "Leto"/"Necolatis", J Maverick 16, Pensacola (liveries) and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |
| `f14d.glb`, `f14d-cockpit.glb` | F-14B Tomcat for [FlightGear](https://www.flightgear.org/) (exterior, gear, variable nozzles; pilot cockpit with VDI, HSD and HUD combiner), shown in the pack's VF-2 "Bounty Hunters" (F-14D squadron) livery, from the official FlightGear aircraft download mirror | Richard Harrison (zaretto; model, cockpit, FDM), Enrique Laso, xiii (liveries) and other FlightGear contributors | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

OpenSkies assembled the AC3D parts with `tools/fg-cockpit/bl_fg_exterior.py` (F-15C variant only: D-model canopy, stores, tanks
and conformal tanks removed, canopy fasteners decimated, landing gear grouped for retraction, wheels levelled on one contact plane),
converted the cockpit like the airliner flight decks (baked ambient occlusion, web-optimised) and projects its live HUD symbology
onto the HUD combiner and live displays onto the VSD, MPCD and TEWS. The afterburner plumes are drawn by OpenSkies.

| File | Original | Authors | License |
| --- | --- | --- | --- |
| `f35a.glb` | F-35B Lightning II for [FlightGear](https://www.flightgear.org/) (exterior, landing gear, control surfaces, nozzle, cockpit interior), from the official FlightGear aircraft download mirror | Petar Jedvaj, Detlef Faber, F-GTUX, Stuart Cassie and Gary Brown | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |
| `f35a-cockpit.glb` | F-35B Lightning II for FlightGear (cockpit tub, panoramic display panel, glareshield, ejection seat, side-stick, throttle, canopy, with the airframe seen from the cockpit) | Petar Jedvaj, Detlef Faber, F-GTUX, Stuart Cassie and Gary Brown | [GNU GPL v2](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) |

Converted the same way and presented as the conventional-take-off F-35A: the lift fan and external pylons were removed and the
flight-test nose boom clipped; uses the model's low-visibility grey (VM-11) texture. Flaperons, split all-moving stabilators and
twin rudders are hinged parts animated by the flight controls.
