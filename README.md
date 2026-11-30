# OpenSkies Flight Simulator

A free flight simulator that runs in your web browser. You fly real airliners over the real world.

- **Whole-planet scenery** comes from [CesiumJS](https://cesium.com/platform/cesiumjs/). There are three modes:
  - photorealistic 3D cities (Google Photorealistic 3D Tiles via Cesium ion)
  - world terrain with aerial imagery and 3D buildings
  - a "Lite" mode that needs no account.
- **2,853 real airports** with real runway coordinates, headings, lengths and elevations, from [OurAirports](https://ourairports.com/) (public domain).
- **53 real aircraft types**, built from published dimensions, weights, engine thrust and performance:
  - Airbus A220, A300-600F, A320neo family, A330-200/-300/-900, A340-600, A350-900/-1000, A380
  - Boeing 717, 737 NG/MAX 7–10, 747-400/-8/-8F, 757, 767-300ER/-400ER, 777/777F/777X, 787-8/-9/-10
  - MD-11F, Embraer E175/E190/E2, CRJ700/900, ATR 42/72, Dash 8-400, C919, Superjet 100
  - Gulfstream G650, Global 7500, Citation CJ4, King Air 350, Pilatus PC-12, Cessna 172, Cirrus SR22, Piper Archer
- **30+ airline liveries**, each listed for the aircraft types that airline actually flies. They include Southwest, Delta, Emirates, United, American, British Airways, Lufthansa, Air France, KLM, Qatar, Singapore, Ryanair, easyJet, Air Canada, Qantas, ANA, JAL, Turkish, Alaska, JetBlue, Cathay, Etihad, FedEx, UPS, Virgin Atlantic, China Eastern, Aeroflot and house colors.
- **3D hangar** with studio lighting, a turntable and a spec sheet for every aircraft.
- **Flight model with six degrees of freedom:**
  - ISA atmosphere and Mach drag rise
  - stall and post-stall behavior, ground effect
  - flaps, slats, spoilers and gear drag
  - spooling turbofan, turboprop and piston engines with fuel burn
  - landing gear contact with brakes, nosewheel steering and reversers
  - wind and turbulence
- **Fly-by-wire "assisted" mode** with attitude hold and stall/bank/pitch protections, or **realistic** direct control with manual trim.
- **Glass cockpit:**
  - PFD: speed and altitude tapes, flight director, ILS deviation
  - navigation display showing real nearby runways
  - EICAS engine and systems display
  - Boeing-style autopilot panel (MCP) with A/T, FLCH, HDG SEL, ALT HLD, V/S, APP (ILS) and CMD
- **Autopilot** with localizer and glideslope capture and an autoland flare. Runway edge lights, approach lights and a working PAPI on your runway.
- **Weather and time of day:** cloud layers, wind, turbulence, sun position and night lighting.
- **Air traffic control:** clearance delivery, ground, tower, departure, centre, approach and back to ground, with ICAO/FAA phraseology and airline callsigns ("Southwest 1234", "Speedbird 412 heavy"). ATC follows what you and the autopilot are doing, the controller and your pilot (readbacks) speak in different voices over a radio squelch, and the ATC window (`` ` `` or **L**) has a log and a request menu like MSFS.
- **Sound, all synthesized live:** turbofan fan tone, buzz-saw, core whine and jet roar that track N1, separate from the cockpit and outside; distance, directivity and Doppler in the fly-by view; turboprop and piston engines, APU, wind, gear and flap motors, runway rumble and wheel thumps, touchdown squeal, spoilers, reverse thrust, avionics fans, stick shaker, overspeed clacker, master caution chime and the autopilot-disconnect warning (cavalry charge on Airbus). Also GPWS and radio-altimeter callouts ("Five hundred", "Minimums", "Fifty, forty, thirty, twenty, ten", "Retard", "Sink rate", "Too low, gear", "Bank angle", "Glideslope").
- **Controls:** keyboard, mouse, gamepad and joystick/HOTAS.

Everything is free. There is no build step and nothing to buy.

## Play it

### Option 1: run it on your computer

You need any static web server. With Python installed:

```bash
git clone https://github.com/SankeerthMallesh/Microsoft-Flight.git
```

```bash
cd Microsoft-Flight
```

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000> in Chrome, Edge or Firefox.

Opening `index.html` directly as a file won't work, because browsers block ES modules on `file://` pages.

### Option 2: GitHub Pages

In the repository, go to **Settings → Pages**. Choose **Deploy from a branch**, then **main** and **/ (root)**, and save. After a minute the game is live at `https://<your-username>.github.io/Microsoft-Flight/`.

## Find a place while flying

Type an airport, a landmark, a city or a street address into the search box on the in-flight map. Airports show up as you type. Press **Enter** to search places and addresses (OpenStreetMap). Pick a result and the map drops a pin with a dotted line to it. A directions card shows which way to turn, the heading, the distance and the time to get there. **Autopilot: fly there** keeps the autopilot heading pointed at the place. **Land nearby** sets the closest airport as your destination.

## Multiplayer

Pick **Multiplayer** on the main menu to see the server list. Each server has a **map**: the airport everyone on it starts at. There are six official servers (New York, London, Dubai, Tokyo, Los Angeles and a Dallas training server). You can also make your own: give it a name and pick a map from the list, or type any airport code. Player-made servers disappear after 30 minutes with nobody on them.

After you join, choose your runway or gate, weather and time as usual, then press **Fly**. Other pilots show up as aircraft with their callsign, and on the map and ND. Press **Enter** to chat.

The server is a small Cloudflare Worker with Durable Objects (`multiplayer/`), which runs on Cloudflare's free plan. The deploy script below sets it up and connects the game to it. To run it locally, use `cd multiplayer && npx wrangler dev`. Then, in the browser console, run `localStorage.setItem('openskies.settings', JSON.stringify({...JSON.parse(localStorage.getItem('openskies.settings')||'{}'), mpUrl:'http://127.0.0.1:8787'}))` and reload.

### Deploy to Cloudflare (game + multiplayer server)

```bash
cd ~/Microsoft-Flight && git fetch --depth 1 origin main && git reset --hard FETCH_HEAD && git reflog expire --expire=now --all && git gc --prune=now --quiet && bash deploy.sh
```

Only the latest version is downloaded and old model versions are cleaned out of `.git`, so the folder stays small (the 3D models change often). `deploy.sh` deploys the multiplayer server, writes its address into your local `config.js` (never committed), and deploys the game straight from the folder. No temporary copy is made.

## Get the best scenery (free)

1. Create a free account at <https://ion.cesium.com/signup>.
2. Copy a browser-appropriate token from <https://ion.cesium.com/tokens>. Restrict the token to the domains where you host the game when possible.
3. In the game, open **Settings → 3D scenery**, paste the token, select **Photorealistic 3D cities**, and choose **Save & reload**.
4. The Settings screen shows whether a token is saved locally. A saved token is not necessarily valid; Cesium checks its permissions when the 3D scenery loads.

The token is saved in this browser's local storage. It is not written into the source files or repository. Because browser-based Cesium must send the token with asset requests, treat it as a browser token and restrict its allowed origins in Cesium ion.

## Controls

| Action | Keys |
| --- | --- |
| Pitch / roll | W / S and A / D, or ↑ ↓ ← → (S / ↓ = nose up) |
| Rudder / nosewheel | Q / E (A / D also steer while taxiing) |
| Throttle | 1–9 set the power (1 idle … 9 full); PgUp / PgDn or + / − fine-tune; F1 idle, F4 full |
| Flaps | F extend, R retract |
| Gear | G |
| Brakes / parking brake | B (hold) / N |
| Speedbrake | `/` toggle, Shift + `/` arm ground spoilers |
| Reverse thrust | T (on the ground) |
| Trim | `[` / `]` or Home / End |
| Autopilot / autothrottle | Z / X (or click the MCP in the cockpit) |
| Cameras | C cycles. Shift+1 cockpit, Shift+2 chase, Shift+3 orbit, Shift+4 fly-by. Drag the mouse to look, scroll to zoom |
| Cockpit panel | H |
| Air traffic control | `` ` `` or L opens the ATC window; 1–9 pick a request while it is open |
| Pause | P / Esc |

**Your first takeoff:** press **N** to release the parking brake, then press **9** for full thrust. At the "Rotate" call, hold **S** for about a second to lift the nose. Then press **G** to raise the gear and **Z** + **X** to engage the autopilot and autothrottle.

## Project layout

```
index.html            UI shell (menus, hangar, cockpit overlay)
css/style.css         styling
data/airports.json    airports + runways (OurAirports)
js/main.js            app controller, flight setup, main loop
js/world.js           CesiumJS scenery, aircraft placement, lights, clouds, cameras
js/hangar.js          three.js hangar
js/sim/flightmodel.js 6-DOF flight dynamics, engines, gear, fly-by-wire
js/sim/autopilot.js   autopilot / autothrottle / ILS
js/multiplayer.js     multiplayer client (server browser, other pilots, chat)
multiplayer/          multiplayer server (Cloudflare Worker + Durable Objects)
js/atc.js             air traffic control (phases, phraseology, voices, ATC window)
js/audio.js           procedural Web Audio sound, GPWS callouts, speech/radio manager
js/model/builder.js   procedural aircraft geometry from real dimensions
js/model/painter.js   livery texture painter
js/data/aircraft.js   aircraft specifications
js/data/liveries.js   airline liveries
js/cockpit/instruments.js  PFD / ND / EICAS
```

## Credits and legal

- Night city lights (Standard and Lite scenery): NASA Earth Observatory / GIBS, VIIRS Black Marble 2016 (public domain).

- All sound is generated at run time with the Web Audio API, and voices use the browser's built-in speech synthesis (Web Speech API). The project ships no recorded sound files, so it has no third-party audio licences.
- The detailed Boeing 737-800 model is "B737-800 Model" by hakai315 on Sketchfab, licensed CC BY 4.0 and modified for this sim. See [models/CREDITS.md](models/CREDITS.md).
- The 3D A320neo flight deck comes from the [FlightGear](https://www.flightgear.org/) A320-family (Josh Davidson, Jonathan Redpath, merspieler, Matthew Maring, Thorsten Herrmann, Semir Gebran), GPL v2.
- The 3D 737-800 flight deck comes from the [FlightGear](https://www.flightgear.org/) Boeing 737-800 (Innis Cunningham, Syd Adams, David Culp, Michael Soitanen and contributors), licensed GNU GPL v2 or later and converted for this sim.
- The 3D Boeing 777 flight deck (777-300ER, also used on the 777-200ER, 777F and 777-9) comes from the [FlightGear](https://www.flightgear.org/) Boeing 777 Series (Syd Adams, Justin Smithies, Karla, Thorsten Brehm, Joshua Davidson, Isaak Dieleman, Sidi Liang, Yongfan Li, Valkmjolnir, Lars Van Hattum and contributors), GPL v2.
- The 3D Boeing 787 flight deck (787-9, also used on the 787-8 and 787-10) comes from the [FlightGear](https://www.flightgear.org/) Boeing 787-8 Dreamliner (Omega95, Joshua W, Redneck, Jentron, Hooray, Thomas Albrecht and contributors), GPL v2.
- The 3D Airbus A380 flight deck comes from the [FlightGear](https://www.flightgear.org/) Airbus A380 (K. Ampere, I. Cunningham, F. Dalvi, S. Hamilton and contributors), GPL v2.
- The 3D Boeing 747 flight deck (747-8i, also used on the 747-8F and 747-400) comes from the [FlightGear](https://www.flightgear.org/) 747-8i (John Williams; original cockpit by Gijs de Rooy with Ivan Ngeow, Jentron, Syd Adams, Torsten Dreyer, Markus Bulik; Grupo FGBr), GPL v2.
- The detailed F-22A Raptor exterior comes from the [FlightGear](https://www.flightgear.org/) Lockheed-Martin FA-22A Raptor by Fabrizio Fracaroli (AeroFab), GPL v2, converted for this sim (glTF, sim axes, animated gear, control surfaces and thrust-vectoring nozzles), including its 3D cockpit with the live HUD on the combiner and PFD, situation display and engine page on the MFDs.
- The detailed F-35A Lightning II exterior is converted from the [FlightGear](https://www.flightgear.org/) F-35B (Petar Jedvaj, Detlef Faber, F-GTUX, Stuart Cassie, Gary Brown), GPL v2, shown as the conventional F-35A (lift fan and external pylons removed, flight-test nose boom clipped, low-visibility grey scheme), including its 3D cockpit: OpenSkies draws the live PFD, situation display and engine page on the panoramic cockpit display and helmet-style HUD symbology ahead of the pilot.
- The 3D CRJ700/CRJ900 flight deck comes from the [FlightGear](https://www.flightgear.org/) CRJ700 family (Ryan "Skyop" Miller, Henning S., D-JSB, Daniel M. and contributors), GPL v2.
- The 3D Boeing 757 flight deck (757-200, also used on the 767-300ER) comes from the [FlightGear](https://www.flightgear.org/) Boeing 757-200 (Liam Gathercole, Skyop, Isaias Prestes, Juuso Tapaninen, John Williams and contributors), GPL v2.
- The 3D Boeing 717 flight deck comes from the [FlightGear](https://www.flightgear.org/) Boeing 717-200 (Gary Neely and Ryan "Skyop" Miller), GPL v2.
- The 3D MD-11 flight deck comes from the [FlightGear](https://www.flightgear.org/) McDonnell Douglas MD-11 (Josh Davidson/Octal450, Semir Gebran, John Williams, Jormapaappa1235), GPL v2.
- The 3D A300-600 flight deck comes from the [FlightGear](https://www.flightgear.org/) Airbus A300-600 (Pierre Duval, Toryx, Airbus330), GPL v2.
- The 3D Dash 8 Q400 flight deck comes from the [FlightGear](https://www.flightgear.org/) Bombardier QSeries (MaverickAlex, Florian K, Benedikt Wolf, Joshua Davidson), GPL v2 or later.
- The 3D Cessna cockpit (used for the 172S) comes from the [FlightGear](https://www.flightgear.org/) Cessna 182S (Heiko Schulz, Gilberto Agostinho, Benedikt Hallinger and contributors), GPL v2.
- The 3D PA-28 cockpit comes from the [FlightGear](https://www.flightgear.org/) Piper PA-28 Cherokee (Emmanuel Baranger, 5H1N0B1, VonS), GPL v2.
- The 3D SR22 cockpit comes from the [FlightGear](https://www.flightgear.org/) Cirrus SR22T (Benedikt Wolf), GPL v2.
- The 3D King Air cockpit comes from the [FlightGear](https://www.flightgear.org/) Beechcraft King Air (Emmanuel Baranger and contributors), GPL v2.
- The 3D PC-12 cockpit comes from the [FlightGear](https://www.flightgear.org/) Pilatus PC-12 (Emmanuel Baranger and contributors), GPL v2.
- The 3D Embraer flight deck (used for the E175, E190, E190-E2 and E195-E2) comes from the [FlightGear](https://www.flightgear.org/) Embraer ERJ-145 (Emmanuel Baranger and contributors), GPL v2.
- The 3D business-jet flight deck (used for the G650ER, Global 7500 and Citation CJ4) comes from the [FlightGear](https://www.flightgear.org/) Pilatus PC-24 (Emmanuel Baranger and contributors), GPL v2.
- The detailed Boeing 757-200 exterior comes from the [FlightGear](https://www.flightgear.org/) 757-200 (Liam Gathercole, Skyop, Isaias Prestes, Juuso Tapaninen, John Williams, evaair214 and contributors), GPL v2, converted so every livery paints on it.
- The detailed 777-200ER and 777F exteriors come from the [FlightGear](https://www.flightgear.org/) Boeing 777 Series (Syd Adams and contributors), GPL v2.
- The detailed 787-8/-9/-10 exteriors come from the [FlightGear](https://www.flightgear.org/) Boeing 787-8 (Joshua W, Omega95, Redneck and contributors), GPL v2; the -9 and -10 are stretched with fuselage plugs.
- The detailed 747-8i and 747-8F exteriors come from the [FlightGear](https://www.flightgear.org/) 747-8i/8F (John Williams, Gijs de Rooy and contributors), GPL v2.
- The detailed A319neo and A321neo exteriors are the [FlightGear](https://www.flightgear.org/) A320-family A320neo (Josh Davidson, Jonathan Redpath, merspieler, Matthew Maring, Semir Gebran and contributors), GPL v2, shortened/stretched with fuselage plugs.
- The detailed MD-11F exterior comes from the [FlightGear](https://www.flightgear.org/) MD-11 (Josh Davidson, Semir Gebran, John Williams, Jormapaappa1235), GPL v2.
- The detailed A300-600F exterior comes from the [FlightGear](https://www.flightgear.org/) Airbus A300-600 (Toryx, Airbus330, Pierre Duval), GPL v2.
- The detailed 717-200 exterior comes from the [FlightGear](https://www.flightgear.org/) Boeing 717-200 (Gary Neely and Ryan "Skyop" Miller), GPL v2.
- The detailed Dash 8 Q400 exterior comes from the [FlightGear](https://www.flightgear.org/) QSeries (MaverickAlex, Florian K, Benedikt Wolf, Joshua Davidson), GPL v2 or later.
- The detailed ATR 72/42 exteriors come from the [FlightGear](https://www.flightgear.org/) ATR 72-500 (Ryan Miller and contributors), GPL v2; the ATR 42 is shortened with fuselage plugs.
- The detailed CRJ700 and CRJ900 exteriors come from the [FlightGear](https://www.flightgear.org/) CRJ700 family (Ryan "Skyop" Miller, Henning S., D-JSB, Daniel M. and contributors), GPL v2.
- The detailed 767-300ER and 767-400ER exteriors come from the [FlightGear](https://www.flightgear.org/) Boeing 767-300 (Liam Gathercole, Isaias V. Prestes and contributors), GPL v2; the -400ER is stretched with fuselage plugs.
- The detailed King Air exterior comes from the [FlightGear](https://www.flightgear.org/) Beechcraft King Air (Emmanuel Baranger), GPL v2.
- The detailed PC-12 exterior comes from the [FlightGear](https://www.flightgear.org/) Pilatus PC-12 (Emmanuel Baranger), GPL v2.
- The detailed PA-28 exterior comes from the [FlightGear](https://www.flightgear.org/) Piper PA-28 (Emmanuel Baranger and contributors), GPL v2.
- The detailed SR22 exterior comes from the [FlightGear](https://www.flightgear.org/) Cirrus SR22T (Benedikt Wolf), GPL v2.
- The detailed Cessna 172 exterior is the [FlightGear](https://www.flightgear.org/) Cessna 182S (Heiko Schulz and contributors), GPL v2.
- The detailed E175, E190, E190-E2 and E195-E2 exteriors come from the FlightGear Embraer E-Jet family (Narendran Muraleedharan and contributors, FGMEMBERS), GPL v2.
- The detailed A220-300 exterior is the FlightGear Bombardier CS300 (ACJZA, Joshua Davidson, Jonathan Redpath, D-ECHO, Pakistan-1, Gabriel Hernandez; FGMEMBERS), GPL v2.
- The detailed A350-900 and A350-1000 exteriors come from the FlightGear Airbus A350 XWB (vezza and contributors, FGMEMBERS), GPL v2; the -1000 is stretched with fuselage plugs.
- The detailed A330-200 and A330-300 exteriors come from the FlightGear Airbus A330-200/-300 (Ampere K Hardraade, Skyop and contributors, FGMEMBERS), GPL v2. The A330-900neo uses the A330-300 model as a stand-in (CF6 nacelles and original wingtips, not Trent 7000 or sharklets).
- The detailed A340-600 exterior comes from the FlightGear Airbus A340-600 (Liam Gathercole and contributors, FGMEMBERS), GPL v3.
- The detailed 747-400 exterior comes from the FlightGear Boeing 747-400 (Gijs de Rooy and contributors, FGMEMBERS), GPL v2.
- The detailed A380-800 exterior comes from the FlightGear Airbus A380 (Ampere K. Hardraade, I. Cunningham, F. Dalvi, S. Hamilton and contributors, FGMEMBERS), GPL v2.
- The 777-9 uses the FlightGear 777-300ER exterior (Syd Adams and contributors, GPL v2) stretched to the 777-9 length as a stand-in (it keeps the -300ER wings and engines).
- The 3D ATR 72/42 flight deck comes from the [FlightGear](https://www.flightgear.org/) ATR 72-500 (Ryan Miller and contributors), GPL v2.
- The F-15C Eagle (exterior and 3D cockpit) comes from the [FlightGear](https://www.flightgear.org/) F-15 (3D model by Enrique Laso; systems, cockpit and FDM by Richard Harrison and contributors), GPL v2.
- The F-16C Fighting Falcon (exterior and 3D cockpit) comes from the [FlightGear](https://www.flightgear.org/) F-16 (Erik Hofman; Martin "Pegasus" Schmitt and Prohm "Rama" Snitwong cockpit; Nikolai V. Chr. "Leto"; J Maverick 16; Pensacola liveries and contributors), GPL v2.
- The F-14D Tomcat (exterior and 3D pilot cockpit) comes from the [FlightGear](https://www.flightgear.org/) F-14B (Richard Harrison, Enrique Laso, xiii and contributors; VF-2 "Bounty Hunters" livery from its livery pack), GPL v2.
- The F/A-18E Super Hornet (exterior and cockpit) is "Boeing F/A-18E Super Hornet" by ioai25312 on [Sketchfab](https://sketchfab.com/3d-models/boeing-fa-18e-super-hornet-9e852037bf2141dcb3fda17013958131), licensed CC BY 4.0 and modified for this sim.

### License

Because it includes GPL-licensed FlightGear content, OpenSkies is distributed under the **GNU General Public License, version 2 or (at your option) any later version**. See [LICENSE](LICENSE). The Sketchfab models in `models/` keep their own CC BY 4.0 licenses (see [models/CREDITS.md](models/CREDITS.md)).

- [CesiumJS](https://cesium.com) (Apache 2.0) and [three.js](https://threejs.org) (MIT) load from the jsDelivr CDN.
- Taxiways, aprons and airport/city buildings come from [OpenStreetMap](https://www.openstreetmap.org/copyright) (© OpenStreetMap contributors, ODbL), fetched via the Overpass API; global 3D buildings use Cesium OSM Buildings.
- Runway, taxiway and apron surface photos are CC0 textures from [ambientCG](https://ambientcg.com) (Asphalt031, Asphalt026C, Concrete034, Concrete044B); the hangar sky lighting is the CC0 HDRI "Kloofendal 48d Partly Cloudy (Pure Sky)" from [Poly Haven](https://polyhaven.com).
- Airport and runway data comes from [OurAirports](https://ourairports.com/data/) (public domain).
- Aircraft specifications are taken from manufacturers' public data.
- This is an independent hobby project. It isn't affiliated with Microsoft, any aircraft manufacturer or any airline. Airline names, logos and liveries are trademarks of their owners. They're recreated here only for personal, non-commercial simulation.
