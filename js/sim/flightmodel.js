// 6-DOF rigid-body flight model.
// Frames: NED world (x north, y east, z down); body (x forward, y right, z down).
import { deriveAero } from '../data/aircraft.js';
import {
  D2R, R2D, KT, FT, G0, clamp, lerp, qmul, qnorm, qrot, qrotInv, eulerToQuat, quatToEuler, cross, add, scale, dot, radii, isa, wrapPi,
} from './math.js';

export class Engine {
  constructor(ac, pos, tune = {}) {
    this.type = ac.engines.type;
    this.pos = pos; // body coords
    this.maxThrust = (ac.engines.thrust || 0) * 1000;
    this.maxPower = (ac.engines.power || 0) * 1000;
    this.idle = this.type === 'turbofan' ? 21 : this.type === 'turboprop' ? 62 : 25;
    // core speed (N2 / Ng): ground idle and 100 % values used for the start sequence and EICAS
    this.n2Idle = this.type === 'turbofan' ? 60 : this.type === 'turboprop' ? 66 : this.idle;
    this.n1 = this.idle; this.n2 = this.n2Idle; this.running = true;
    this.thrust = 0; this.ff = 0; this.egt = 400; this.reverse = 0;
    // afterburning (reheat) engines: throttle above 95 % lights the afterburner
    this.maxAB = (ac.engines.thrustAB || 0) * 1000; this.ab = 0;
    this.revK = tune.revK ?? 0.3; this.sfc = tune.sfc ?? 1;
    this.spoolK = Engine.spoolScale(this, tune.spool ?? (this.type === 'piston' ? 1 : this.type === 'turboprop' ? 3 : 7));
  }
  // acceleration law (% N1 per second): slow off idle (core must spool), fast near the top
  static rate(type, n1, target, idle) {
    const err = target - n1;
    if (type === 'piston') return err * 3;
    const x = clamp((n1 - idle) / (100 - idle), 0, 1);
    if (err > 0) return Math.min(err * 1.1, 6 + 34 * x);
    return Math.max(err * 0.9, -22);
  }
  // pick a scale so that ground idle -> 95 % static thrust takes `seconds`
  static spoolScale(e, seconds) {
    const thrustFrac = (n1) => { const f = clamp((n1 - e.idle) / (100 - e.idle), 0, 1); return e.type === 'turbofan' ? 0.035 + 0.965 * f * f : 0.06 + 0.94 * Math.pow(f, 1.3); };
    let n1 = e.idle, t = 0;
    const h = 0.01;
    while (thrustFrac(n1) < 0.95 && t < 60) { n1 += Engine.rate(e.type, n1, 100, e.idle) * h; t += h; }
    return t / Math.max(0.2, seconds);
  }
}

export class FlightModel {
  constructor(ac, phys, opts = {}) {
    this.ac = ac; this.phys = phys;
    this.aero = deriveAero(ac);
    this.S = ac.wingArea; this.b = ac.span; this.c = this.aero.mac;
    this.isGA = ac.category === 'General aviation';
    this.isJet = ac.engines.type === 'turbofan';
    this.fighter = ac.category === 'Military';
    // model (x fwd, y left, z up) -> body (x fwd, y right, z down)
    const toBody = (p) => [p[0], -p[1], -p[2]];
    this.gear = phys.gear.map((g) => ({ ...g, rb: toBody([g.x, g.y, g.z]), comp: 0, onGround: false }));
    this.setupGear(ac);
    this.setupStrips(ac);
    this.strikes = phys.strikes.map((s) => ({ ...s, rb: toBody([s.x, s.y, s.z]) }));
    let engPos = phys.engines.length ? phys.engines : [{ x: 0, y: 0, z: 0 }];
    // single-engine jets drawn by the procedural builder as a pair of rear nacelles: one engine on the centreline
    if (ac.engines.count === 1 && engPos.length === 2) engPos = [{ x: (engPos[0].x + engPos[1].x) / 2, y: 0, z: (engPos[0].z + engPos[1].z) / 2 }];
    this.tune = this.aero.tune || {};
    this.engines = engPos.map((e) => new Engine(ac, toBody([e.x, e.y, e.z]), this.tune));
    // A380: thrust reversers on the inboard engines only
    if (this.tune.revInboardOnly && this.engines.length === 4) { const ys = this.engines.map((e) => Math.abs(e.pos[1])); const mx = Math.max(...ys); this.engines.forEach((e, i) => { if (ys[i] > mx * 0.8) e.revK = 0; }); }
    this.lawType = this.tune.law || (ac.fbw ? 'airbus' : 'conv'); this.lawDegraded = false;
    // hydraulic / system availability (driven by js/sim/systems.js when present)
    this.hyd = { ctl: 1, gear: true, flaps: 1, brakes: 1, nws: true, spoilers: 1 };
    // aero/stability derivatives
    const ga = this.isGA;
    this.d = {
      Clb: -0.09, Clp: ga ? -0.5 : -0.45, Clr: 0.12, Clda: ga ? 0.14 : 0.075, Cldr: 0.012,
      Cma: ga ? -0.9 : -1.15, Cmq: ga ? -12 : -24, Cmde: ga ? 1.2 : 1.1, Cmflap: -0.1, Cmgear: 0.004, a0: 2 * D2R,
      Cnb: ga ? 0.07 : 0.12, Cnr: ga ? -0.1 : -0.17, Cnp: -0.03, Cndr: ga ? 0.075 : 0.085, Cnda: -0.006, CYb: -0.9,
    };
    this.Ixx = ac.mtow * this.aero.kx ** 2; this.Iyy = ac.mtow * this.aero.ky ** 2; this.Izz = ac.mtow * this.aero.kz ** 2;
    this.flapLevels = ac.flaps;
    this.reset(opts);
  }

  reset(o = {}) {
    this.lat = o.lat || 0; this.lon = o.lon || 0; this.h = o.h || 0;
    this.vel = o.vel || [0, 0, 0]; // NED m/s
    this.q = o.q || eulerToQuat(o.heading || 0, o.pitch || 0, 0);
    this.w = [0, 0, 0];
    this.fuel = o.fuel ?? this.ac.fuel * (this.fighter ? 0.85 : 0.4);
    this.payload = o.payload ?? (this.fighter ? 1200 : (this.ac.mtow - this.ac.oew - this.ac.fuel * 0.4) * 0.6); // fighters: pilot + air-to-air missiles
    this.updateMass();
    this.ctl = { pitch: 0, roll: 0, yaw: 0, throttle: o.throttle ?? 0, brakeL: 0, brakeR: 0, tiller: 0 };
    this.surf = { de: 0, da: 0, dr: 0 };
    this.trim = o.trim ?? 0;
    this.flapIndex = o.flapIndex ?? 0; this.flap = this.flapLevels[this.flapIndex].flap; this.slat = this.flapLevels[this.flapIndex].slat;
    this.gearDown = o.gearDown ?? true; this.gearPos = this.gearDown ? 1 : 0;
    this.spoilerHandle = 0; this.spoilersArmed = false; this.spoiler = 0;
    this.reversers = false; this.parkingBrake = !!o.parkingBrake;
    this.groundH = o.groundH ?? 0; this.geoid = o.geoid ?? 0;
    this.wind = o.wind || [0, 0, 0]; this.turb = o.turbulence || 0; this.gust = [0, 0, 0];
    this.dT = o.dT || 0; this.pRatio = o.pRatio || 1;
    this.onGround = false; this.wow = 0; this.airTime = 0; this.groundTime = 0; this.time = 0;
    this.crashed = null; this.events = [];
    this.fbwRef = { pitch: null, roll: 0 };
    this.lastVs = 0; this.nz = 1; this.maxComp = 0;
    for (const e of this.engines) { e.n1 = o.n1 ?? e.idle; e.n2 = e.n2Idle; e.running = true; e.reverse = 0; e.ab = 0; }
    this.autoBrake = 0; this.runwayWet = !!o.wet; this.gearJam = false; this.gearAltExt = false; this.buffet = 0; this.wingDrop = 0;
    this.calcOutputs(isa(this.h - this.geoid, this.dT, this.pRatio), [0, 0, 0]);
  }

  updateMass() { this.mass = this.ac.oew + this.payload + this.fuel; }

  setFlapIndex(i) { this.flapIndex = clamp(i, 0, this.flapLevels.length - 1); }
  get flapLabel() { return this.flapLevels[this.flapIndex].label; }

  emit(type, data) { this.events.push({ type, ...data }); }

  // ---------------------------------------------------------------------------
  step(dt, env) {
    const sub = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / sub;
    for (let i = 0; i < sub; i++) this.substep(h, env);
  }

  substep(dt, env) {
    if (this.crashed) return;
    this.time += dt;
    const ac = this.ac, A = this.aero, d = this.d;
    const atm = isa(this.h - this.geoid, this.dT, this.pRatio);
    const euler = quatToEuler(this.q);
    this.euler = euler;

    // ----- systems: flaps, gear, spoilers
    const fl = this.flapLevels[this.flapIndex];
    const fRate = dt / (this.isGA ? 4 : 9) * this.hyd.flaps;
    this.flap += clamp(fl.flap - this.flap, -fRate, fRate);
    this.slat += clamp(fl.slat - this.slat, -fRate * 2, fRate * 2);
    if (ac.geo.fixedGear) { this.gearPos = 1; this.gearDown = true; } // fixed gear is always down
    else {
      // normal: hydraulic, 5-8 s; alternate (gravity / free-fall) extension ~15 s, down only
      let gRate = this.hyd.gear ? 1 / (this.isGA ? 5 : 8) : 0;
      if (this.gearAltExt && this.gearDown) gRate = 1 / 15;
      if (this.gearJam) gRate = 0;
      this.gearPos = clamp(this.gearPos + (this.gearDown ? 1 : -1) * dt * gRate, 0, 1);
    }
    let spTarget = this.spoilerHandle;
    if (this.spoilersArmed && this.onGround && this.ctl.throttle < 0.1 && this.groundTime > 0.3) spTarget = 1;
    spTarget *= this.hyd.spoilers;
    this.spoiler += clamp(spTarget - this.spoiler, -dt * 1.5, dt * 1.5);

    // ----- turbulence (filtered noise)
    if (this.turb > 0) {
      const k = Math.min(1, dt * 0.8);
      const agl = Math.max(0, this.agl);
      const sig = this.turb * 4 * (agl < 300 ? 0.5 + agl / 600 : 1);
      for (let j = 0; j < 3; j++) this.gust[j] += k * ((Math.random() * 2 - 1) * sig * (j === 2 ? 0.6 : 1) * 3 - this.gust[j]);
    }
    const windNED = add(this.wind, this.gust);

    // ----- air data
    const vAir = [this.vel[0] - windNED[0], this.vel[1] - windNED[1], this.vel[2] - windNED[2]];
    const vb = qrotInv(this.q, vAir);
    const V = Math.max(0.01, Math.hypot(vb[0], vb[1], vb[2]));
    const alpha = Math.atan2(vb[2], Math.max(0.1, Math.abs(vb[0]))) * (vb[0] >= 0 ? 1 : 1);
    const beta = Math.asin(clamp(vb[1] / V, -1, 1));
    const qbar = 0.5 * atm.rho * V * V;
    const M = V / atm.a;
    const [p, q, r] = this.w;
    const Vd = Math.max(V, 15);
    const ph = (p * this.b) / (2 * Vd), qh = (q * this.c) / (2 * Vd), rh = (r * this.b) / (2 * Vd);

    // ----- lift
    const flap = this.flap, slat = this.slat;
    // flaps shift the lift curve (camber + Fowler area) as well as raising CLmax; with flapExp < 1 the
    // first detents give most of the lift (Fowler travel) and the last mainly add drag
    const clLin0 = A.cl0 + A.flapLin * Math.pow(flap, A.flapExp);
    const clmax = A.clmaxClean + A.dclFlaps * flap + A.dclSlats * slat;
    const aStall = (clmax - clLin0) / A.clAlpha;
    const aStallNeg = -(clmax * 0.75 + clLin0) / A.clAlpha;
    let CL, stall = 0;
    // strip model: local angle of attack = body alpha + washout + roll-rate (down-going wing sees more) + dihedral
    // effect of sideslip, plus a tiny persistent asymmetry per stall entry that decides which wing lets go first
    let stallAsym = 0;
    if (alpha > aStall - 3 * D2R) {
      const Vs = Math.max(V, 20), bias = (this.wingDrop || 0) * 0.25 * D2R;
      // spanwise high-lift devices: inboard flaps stall their strips earlier, outboard slats later; the offsets are
      // weighted to a zero mean, so CLmax and the whole-wing stall angle are unchanged and only the stall pattern moves
      // (stronger root-first stall with flaps and slats out, ailerons stay effective)
      const hl = this.strips.map((st) => (st.eta < 0.7 ? -1.5 * D2R * flap : 0) + (st.eta > 0.2 ? 1.5 * D2R * slat : 0));
      const hlMean = this.strips.reduce((a, st, i) => a + st.w * hl[i], 0) / this.strips.reduce((a, st) => a + st.w, 0);
      for (const side of [1, -1]) { // +1 right wing (body y > 0)
        for (let i = 0; i < this.strips.length; i++) {
          const st = this.strips[i], y = st.eta * this.b / 2;
          const aLoc = alpha + st.tw - (hl[i] - hlMean) + side * (p * y / Vs) + side * beta * this.dihedral + side * bias;
          const si = clamp((aLoc - aStall) / (4 * D2R), 0, 1);
          stall += st.w * si;
          stallAsym += side * st.w * si * st.eta * 0.5; // contributes y/b of the lost lift
        }
      }
    }
    if (alpha <= aStall - 3 * D2R && alpha >= aStallNeg) CL = clLin0 + A.clAlpha * alpha;
    else if (alpha > aStallNeg) {
      const post = Math.max(1.15 * Math.sin(2 * alpha), 0);
      CL = lerp(Math.min(clLin0 + A.clAlpha * alpha, clmax), Math.max(clmax * 0.62, post), stall);
      if (alpha > 35 * D2R) CL = post;
    } else {
      stall = clamp((aStallNeg - alpha) / (4 * D2R), 0, 1);
      CL = lerp(clLin0 + A.clAlpha * aStallNeg, -0.8, stall);
    }
    this.stallFactor = stall; this.alphaStall = aStall;
    // pre-stall buffet (onset ~3 deg before CLmax) and high-speed (Mach) buffet
    const machBuf = clamp((M - (ac.perf.mmo || 0.9) - 0.015) * 25, 0, 1);
    this.buffet = this.onGround ? 0 : Math.max(clamp((alpha - aStall + 3 * D2R) / (3.5 * D2R), 0, 1), machBuf);
    // asymmetric stall: one wing lets go first (persistent sign per stall entry), worst with sideslip
    if (stall > 0.02 && !this.wingDrop) this.wingDrop = Math.sin(this.time * 7.3) > 0 ? 1 : -1;
    if (stall < 0.02) this.wingDrop = 0;
    // ground effect
    const hge = Math.max(0.5, this.agl + 2);
    const ge = hge < this.b ? (16 * hge / this.b) ** 2 / (1 + (16 * hge / this.b) ** 2) : 1;
    if (hge < this.b) CL *= 1 + 0.08 * (1 - hge / this.b);
    CL -= 0.55 * this.spoiler * Math.max(0, CL) / Math.max(1, clmax) * 1.6;
    // turboprop on the ground at idle: propellers in ground-fine pitch blank the wing behind them
    // (the ATR / Dash 8 'lift dump' without spoilers)
    if (this.onGround && this.groundTime > 0.5 && ac.engines.type === 'turboprop' && (this.ctl.throttle < 0.1 || this.reversers) && this.engines.some((e) => e.running)) CL *= 0.6;
    // ----- drag
    const Mcrit = A.mcrit;
    let wave;
    if (this.fighter) {
      // supersonic drag rise: steep transonic rise peaking just above Mach 1, then easing off (area-ruled fighter)
      const cdw = this.tune.cdw ?? 0.03;
      const rise = clamp((M - Mcrit) / (1.08 - Mcrit), 0, 1);
      wave = cdw * rise * rise * (3 - 2 * rise) / (1 + 0.55 * Math.max(0, M - 1.12));
    } else wave = M > Mcrit ? 25 * (M - Mcrit) ** 3 + 0.6 * Math.max(0, M - Mcrit - 0.08) ** 2 : 0;
    const CD = A.cd0 + (CL * CL) / (Math.PI * A.e * A.AR) * ge + 0.075 * flap + 0.012 * slat + (ac.geo.fixedGear ? 0 : 0.02) * this.gearPos + 0.07 * this.spoiler + wave + 1.2 * Math.sin(alpha) ** 2 * stall + 0.3 * Math.abs(Math.sin(beta));
    const CY = d.CYb * beta;
    const Lf = qbar * this.S * CL, Df = qbar * this.S * CD, Yf = qbar * this.S * CY;
    // wind axes -> body
    const ca = Math.cos(alpha), sa = Math.sin(alpha);
    let F = [Lf * sa - Df * ca, Yf, -Lf * ca - Df * sa];

    // ----- control laws
    this.computeSurfaces(dt, { qbar, V, alpha, beta, euler, ph, qh, rh, CL, aStall });
    const { de, da, dr } = this.surf;

    // ----- moments
    const swept = !this.isGA && ac.engines.type === 'turbofan';
    // lift lost on one wing more than the other rolls the aircraft toward the stalled wing (it autorotates with the
    // roll rate); swept wings drop harder. Normal-law FBW (protections) damps it.
    const dCLstall = Math.max(0, clmax * 0.38);
    const stallRoll = stallAsym * dCLstall * (swept ? 1.6 : this.isGA ? 0.7 : 1.1) * (this.law === 'direct' ? 1 : 0.3) + stall * 0.01 * Math.sin(this.time * 1.7 + 1.3);
    const Cl = d.Clb * beta + d.Clp * (1 - 0.6 * stall) * ph + d.Clr * rh + d.Clda * da * (1 - 0.5 * stall) + d.Cldr * dr + stallRoll - 0.02 * this.spoiler * 0;
    const CmGE = hge < this.b ? -0.035 * (1 - hge / this.b) : 0; // less tail downwash in ground effect -> nose-down
    // Mach tuck: beyond MMO the centre of lift moves aft on a swept wing and the nose drops (airliners / bizjets)
    const tuck = swept && !this.fighter ? -0.06 * clamp((M - (ac.perf.mmo || 0.86)) / 0.05, 0, 1) : 0;
    const Cm = d.Cma * (alpha - d.a0) + d.Cmq * qh + d.Cmde * de + d.Cmflap * flap + d.Cmgear * this.gearPos - 0.25 * stall * Math.sign(alpha) + CmGE + tuck;
    const Cn = d.Cnb * beta + d.Cnr * rh + d.Cnp * ph + d.Cndr * dr + d.Cnda * da;
    let Mb = [qbar * this.S * this.b * Cl, qbar * this.S * this.c * Cm, qbar * this.S * this.b * Cn];

    // ----- engines
    this.updateEngines(dt, atm, V, M);
    for (const e of this.engines) {
      const T = e.thrust;
      F[0] += T;
      Mb = add(Mb, cross(e.pos, [T, 0, 0]));
    }

    // ----- gravity
    const gB = qrotInv(this.q, [0, 0, G0 * this.mass]);
    F = add(F, gB);

    // ----- ground contact (autobrake command from the systems module)
    this.autoBrake = this.systems ? this.systems.autobrakeCmd(dt) : 0;
    const gc = this.groundContact(dt);
    F = add(F, gc.F); Mb = add(Mb, gc.M);

    // ----- integrate
    const aNED = scale(qrot(this.q, F), 1 / this.mass);
    this.vel = add(this.vel, scale(aNED, dt));
    const I = [this.Ixx, this.Iyy, this.Izz];
    const Iw = [I[0] * p, I[1] * q, I[2] * r];
    const gyro = cross(this.w, Iw);
    const wdot = [(Mb[0] - gyro[0]) / I[0], (Mb[1] - gyro[1]) / I[1], (Mb[2] - gyro[2]) / I[2]];
    this.w = add(this.w, scale(wdot, dt));
    // ground: kill tiny drift
    if (this.onGround && Math.hypot(this.vel[0], this.vel[1]) < 0.05 && this.ctl.throttle < 0.05 && (this.parkingBrake || this.ctl.brakeL > 0.2)) { this.vel[0] *= 0.5; this.vel[1] *= 0.5; this.w[2] *= 0.5; }
    const dq = qmul(this.q, [0, this.w[0], this.w[1], this.w[2]]);
    this.q = qnorm([this.q[0] + 0.5 * dq[0] * dt, this.q[1] + 0.5 * dq[1] * dt, this.q[2] + 0.5 * dq[2] * dt, this.q[3] + 0.5 * dq[3] * dt]);
    const { M: Rm, N: Rn } = radii(this.lat);
    this.lat += (this.vel[0] * dt) / (Rm + this.h);
    this.lon += (this.vel[1] * dt) / ((Rn + this.h) * Math.cos(this.lat));
    this.h -= this.vel[2] * dt;

    // body load factor (specific force along -z body / g)
    const fz = -(F[2] - gB[2]) / (this.mass * G0);
    this.nz = lerp(this.nz, fz, Math.min(1, dt * 8));
    this.air = { V, alpha, beta, qbar, M, atm, CL, ge };
    this.calcOutputs(atm, windNED);
  }

  computeSurfaces(dt, s) {
    const c = this.ctl, d = this.d;
    const assisted = this.assist !== 'realistic' || (this.ap && this.ap.engaged);
    const airborne = !this.onGround && this.airTime > 1.5;
    const qS = Math.max(50, s.qbar * this.S);
    const { euler } = s;
    // yaw damper + turn coordination contribution
    let dr = c.yaw + (this.onGround ? 0 : -1.4 * s.rh * (this.isGA ? 0.3 : 1));
    let de, da;
    const apCmd = this.ap && this.ap.engaged ? this.ap.cmd : null;
    // FBW types stay in normal law whatever the assist setting (unless degraded by failures)
    const fbwType = this.lawType !== 'conv' && !this.lawDegraded;
    const law = ((assisted || fbwType) && airborne) || apCmd ? 'normal' : 'direct';
    this.law = law;
    if (law === 'direct') {
      de = c.pitch + this.trim; da = c.roll;
      this.fbwRef.pitch = euler.pitch; this.fbwRef.roll = euler.roll;
    } else {
      // --- pitch: commanded Euler pitch rate -> body q via NDI
      const fz = this.fighter, pf = this.ac.perf;
      // fighters: pitch rate limited by the structural g limit (q = (n - 1) g / V)
      const thMax = fz ? clamp(((pf.gMax || 7.5) - 1) * G0 / Math.max(s.V, 60), 8 * D2R, 28 * D2R) : (this.isGA ? 12 : 6) * D2R;
      let thDot;
      if (apCmd && Math.abs(c.pitch) < 0.4) {
        thDot = clamp(1.2 * (apCmd.pitch - euler.pitch), -2.5 * D2R, (this.isGA ? 5 : 2.5) * D2R);
        this.fbwRef.pitch = euler.pitch;
      } else if (Math.abs(c.pitch) > 0.02) {
        thDot = c.pitch * thMax; this.fbwRef.pitch = euler.pitch;
        if (apCmd && Math.abs(c.pitch) > 0.4) this.ap.disconnect('pilot input');
      } else {
        if (this.fbwRef.pitch == null) this.fbwRef.pitch = euler.pitch;
        thDot = 1.0 * (this.fbwRef.pitch - euler.pitch);
      }
      // protections
      // high-alpha protection. Airbus normal law: neutral stick returns to alpha-prot, full aft
      // stick holds alpha-max (just below CLmax). Boeing FBW: soft limit a firm pull can override.
      // Conventional types get the game-assist limit only when assistance is on.
      let aLim = null;
      if (this.lawType === 'airbus' && !this.lawDegraded) { const aP = s.aStall - 3.5 * D2R, aM = s.aStall - 1 * D2R; aLim = aP + clamp(c.pitch, 0, 1) * (aM - aP); }
      else if (this.lawType === 'boeing-fbw' && !this.lawDegraded && this.assist === 'realistic') aLim = s.aStall + (c.pitch > 0.9 ? 2 : -1.5) * D2R;
      else if (assisted) aLim = s.aStall - 2.5 * D2R;
      if (fz) aLim = Math.min(aLim ?? 99, s.aStall - 1 * D2R); // fighter FBW / assist: alpha limiter just below the stall
      this.alphaLim = aLim;
      if (aLim != null && s.alpha > aLim) thDot = Math.min(thDot, -(s.alpha - aLim) * 3);
      if (!fz && euler.pitch > 30 * D2R) thDot = Math.min(thDot, -(euler.pitch - 30 * D2R));
      if (!fz && euler.pitch < -15 * D2R) thDot = Math.max(thDot, -(euler.pitch + 15 * D2R));
      const phi = clamp(euler.roll, fz ? -1.45 : -1.2, fz ? 1.45 : 1.2);
      const qd = (thDot + this.w[2] * Math.sin(phi)) / Math.cos(phi);
      const kq = this.isGA ? 4 : 2.5;
      // engine thrust lines off the CG (e.g. afterburning fighters) pitch the nose: the law trims that out too
      let mT = 0; if (fz) for (const e of this.engines) mT += e.pos[2] * (e.thrust || 0);
      const cmOther = d.Cma * (s.alpha - d.a0) + d.Cmq * s.qh + d.Cmflap * this.flap + mT / (qS * this.c);
      const cmReq = (this.Iyy * kq * (qd - this.w[1])) / (qS * this.c) - cmOther;
      de = clamp(cmReq / d.Cmde, -1, 1);
      // --- roll
      const pMax = (fz ? pf.rollRate || 180 : this.isGA ? 45 : 22) * D2R;
      let pd;
      if (apCmd && Math.abs(c.roll) < 0.4) { pd = clamp(1.0 * (apCmd.roll - euler.roll), -5 * D2R, 5 * D2R); this.fbwRef.roll = euler.roll; }
      else if (Math.abs(c.roll) > 0.02) { pd = c.roll * pMax; this.fbwRef.roll = euler.roll; if (apCmd && Math.abs(c.roll) > 0.4) this.ap.disconnect('pilot input'); }
      else {
        const lim = fz ? Math.PI : 33 * D2R; // fighters hold any bank angle
        if (Math.abs(this.fbwRef.roll) < 5 * D2R && Math.abs(euler.roll) < 5 * D2R) this.fbwRef.roll = 0;
        if (Math.abs(this.fbwRef.roll) > lim) this.fbwRef.roll = Math.sign(this.fbwRef.roll) * lim;
        pd = 1.2 * (this.fbwRef.roll - euler.roll);
      }
      if (!fz && Math.abs(euler.roll) > 67 * D2R) pd = Math.min(Math.abs(pd), 0) * Math.sign(pd) - (euler.roll - Math.sign(euler.roll) * 67 * D2R) * 2;
      const kp = fz ? 6 : this.isGA ? 5 : 3;
      const clOther = d.Clb * s.beta + d.Clp * s.ph + d.Clr * s.rh;
      const clReq = (this.Ixx * kp * (pd - this.w[0])) / (qS * this.b) - clOther;
      da = clamp(clReq / d.Clda, -1, 1);
      // auto-coordination
      const rd = (G0 / Math.max(s.V, 30)) * Math.sin(euler.roll) * Math.cos(euler.pitch);
      const cnOther = d.Cnb * s.beta + d.Cnr * s.rh + d.Cnp * s.ph + d.Cnda * da;
      const cnReq = (this.Izz * 1.5 * (rd - this.w[2])) / (qS * this.b) - cnOther;
      dr = clamp(c.yaw + cnReq / d.Cndr * 0.8, -1, 1);
      // auto-trim keeps trim indicator meaningful for the EICAS
      this.trim = lerp(this.trim, clamp(de, -1, 1), dt * 0.3);
    }
    // hydraulic power limits surface authority and rate (manual reversion / backup when lost)
    const auth = this.hyd.ctl, hr = 0.3 + 0.7 * auth;
    this.surf.de = lerp(this.surf.de, clamp(de, -auth, auth), Math.min(1, dt * 12 * hr));
    this.surf.da = lerp(this.surf.da, clamp(da, -auth, auth), Math.min(1, dt * 12 * hr));
    this.surf.dr = lerp(this.surf.dr, clamp(dr, -Math.max(auth, 0.5), Math.max(auth, 0.5)), Math.min(1, dt * 8 * hr));
  }

  updateEngines(dt, atm, V, M) {
    const thr = clamp(this.ctl.throttle, 0, 1);
    const sys = this.systems;
    // idle schedule: ground idle; flight idle a little higher; approach idle (flaps/gear out) higher
    // still so a go-around spools up quickly
    const airIdle = !this.onGround ? (this.flap > 0.15 || this.gearPos > 0.5 ? 9 : 4) : 0;
    for (let i = 0; i < this.engines.length; i++) {
      const e = this.engines[i];
      if (!e.running) {
        e.reverse = Math.max(0, e.reverse - dt / 2);
        if (sys) sys.engineOff(e, i, dt, atm, V);
        else { e.n1 = Math.max(0, e.n1 - dt * 3); e.n2 = Math.max(0, e.n2 - dt * 3); e.ff = 0; }
        // windmilling / stopped engine: no thrust, a little ram drag
        e.thrust = -(e.maxThrust || e.maxPower * 0.012) * 0.012 * Math.min(1, (V / 120) ** 2);
        continue;
      }
      const revTarget = this.reversers && this.onGround ? 1 : 0;
      e.reverse += clamp(revTarget - e.reverse, -dt / 2, dt / 2);
      const maxN1 = 100;
      const idle = e.idle + (e.type === 'piston' ? 0 : airIdle);
      const thrDry = e.maxAB ? Math.min(1, thr / 0.95) : thr;
      const target = idle + thrDry * (maxN1 - idle);
      e.n1 = clamp(e.n1 + Engine.rate(e.type, e.n1, target, e.idle) * e.spoolK * dt, 0, 104);
      // core follows the fan (N2 leads N1 a little on acceleration)
      const fN = clamp((e.n1 - e.idle) / (maxN1 - e.idle), -0.3, 1.05);
      e.n2 = e.type === 'piston' ? e.n1 : e.n2Idle + fN * (100 - e.n2Idle) * (e.type === 'turbofan' ? 0.97 : 1);
      const f = Math.pow(clamp(fN, 0, 1), e.type === 'turbofan' ? 2.0 : 1.3);
      let T;
      if (e.maxAB) {
        // low-bypass afterburning turbofan: ram recovery holds thrust up with Mach; reheat lights in ~1 s
        const abCmd = thr > 0.955 && e.n1 > 94 && e.reverse < 0.01 ? clamp((thr - 0.955) / 0.045, 0.35, 1) : 0;
        e.ab += clamp(abCmd - e.ab, -dt * 2.5, dt * (e.ab < 0.05 ? 1.2 : 1.8));
        const sl = Math.pow(atm.sigma, 0.78);
        const Tdry = e.maxThrust * Math.pow(atm.sigma, 0.85) * (1 + 0.08 * M) * (0.04 + 0.96 * f); // no supercruise for these types
        const Twet = e.maxAB * sl * (1 + 0.5 * M - 0.12 * M * M);
        T = Tdry + Math.max(0, Twet - Tdry) * e.ab;
        // TSFC ~0.75 lb/lbf/h dry, ~2 lb/lbf/h in full reheat
        e.ff = (Tdry * 2.1e-5 * (1 + 0.3 * M) + (T - Tdry) * 6.2e-5 + 0.06 * (atm.p / 101325)) * e.sfc;
        // afterburner fuel burns downstream of the turbine: it does not raise turbine exhaust temperature (EGT)
        const egtTarget = 400 + 450 * Math.pow(e.n1 / 100, 2.2) + (atm.T - 288) * 0.9;
        e.egt += (egtTarget - e.egt) * Math.min(1, dt * 0.8);
      } else if (e.type === 'turbofan') {
        // high-bypass lapse: ~0.8 of static at rotation, ~0.2 at FL350 / M0.78 (max cruise)
        const ml = this.tune.machLapse ?? 0.9; // very high bypass ratio (GE90 / GE9X): steeper Mach lapse
        const lapse = Math.pow(atm.sigma, 0.85) * (1 - ml * M + (0.52 + (ml - 0.9) * 0.4) * M * M);
        T = e.maxThrust * lapse * (0.035 + 0.965 * f);
        // TSFC rises with Mach; cruise ~0.55 (LEAP/GEnx) .. 0.65 (CFM56) lb/lbf/h
        e.ff = (Math.abs(T) * 1.12e-5 * (1 + 0.62 * M) + 0.045 * Math.sqrt(e.maxThrust / 120000) * (atm.p / 101325)) * e.sfc;
        const egtTarget = 380 + 520 * Math.pow(e.n1 / 100, 2.2) + (atm.T - 288) * 0.9;
        e.egt += (egtTarget - e.egt) * Math.min(1, dt * 0.8);
      } else {
        const lapse = e.type === 'piston' ? Math.pow(atm.sigma, 1.05) : Math.min(1, Math.pow(atm.sigma, 0.7) * 1.25);
        const P = e.maxPower * lapse * (0.06 + 0.94 * f);
        const Tstatic = e.maxPower * (e.type === 'piston' ? 0.0192 : 0.0135) * lapse * (0.06 + 0.94 * f);
        // propeller efficiency: constant-speed turboprop ~0.82; a fixed-pitch light-aircraft
        // prop loses efficiency at climb speeds (~0.63 at Vy, ~0.85 at cruise)
        const eta = e.type === 'piston' ? clamp(0.85 * Math.pow(Math.max(V, 1) / 62, 0.6), 0, 0.86) : 0.82;
        T = Math.min(Tstatic, (eta * P) / Math.max(V, 1));
        // at flight idle a propeller windmills: net drag that bleeds speed quickly in the flare
        T -= e.maxPower * (e.type === 'piston' ? 0.004 : 0.0035) * lapse * (1 - clamp(f * 3, 0, 1)) * clamp(V / 45, 0, 1);
        // ground-fine pitch (turboprop power levers at ground idle): large disc drag on the landing roll
        if (e.type === 'turboprop' && this.onGround && thr < 0.1 && !this.reversers) T -= e.maxPower * 0.006 * lapse * clamp(V / 30, 0, 1);
        // BSFC: piston ~0.245 kg/kWh (best-economy mixture), PW127 ~0.29 kg/kWh
        e.ff = (P * (e.type === 'piston' ? 0.245 : 0.29) / 3.6e6 + (e.type === 'piston' ? 0.0006 : 0.004)) * e.sfc;
        const egtTarget = 450 + 400 * f + (atm.T - 288) * 0.8;
        e.egt += (egtTarget - e.egt) * Math.min(1, dt * 1.2);
        e.power = P;
      }
      // reverse: blocker doors / beta range redirect a fraction of the gross thrust
      if (e.reverse > 0.01) T = lerp(T, -Math.abs(T) * e.revK, e.reverse);
      if (sys) {
        if (!sys.burn(i, e.ff * dt)) { e.running = false; e.thrust = 0; continue; }
      } else {
        if (this.fuel <= 0) { e.running = false; this.emit('msg', { text: 'Fuel exhausted — engines flamed out' }); }
        this.fuel = Math.max(0, this.fuel - e.ff * dt);
      }
      e.thrust = T;
    }
    this.updateMass();
  }

  // Spanwise strips for the stall: each wing is cut into N strips (chord from the taper) with linear washout, so the
  // root reaches its stalling angle first and the stall spreads outboard. Twist is taken about the area-weighted
  // mean, so the wing as a whole still breaks at the calibrated CLmax angle.
  setupStrips(ac) {
    const N = 6, taper = ac.geo?.taper ?? 0.3;
    const wash = (this.fighter ? 0 : this.isGA ? 2.5 : 3) * D2R;
    const raw = [];
    for (let i = 0; i < N; i++) { const eta = (i + 0.5) / N; raw.push({ eta, w: 1 - (1 - taper) * eta, tw: -wash * eta }); }
    const W = raw.reduce((a, r) => a + r.w, 0), mtw = raw.reduce((a, r) => a + r.w * r.tw, 0) / W;
    this.strips = raw.map((r) => ({ eta: r.eta, w: r.w / W / 2, tw: r.tw - mtw })); // w: fraction of total wing area
    this.dihedral = (ac.geo?.dihedral ?? 5) * D2R;
  }
  // Landing gear: oleo-pneumatic struts with tyre spring, preload, stroke and bump stop. The contact points in phys.gear
  // are the *static* wheel bottoms (aircraft at design weight resting on its struts); a fully extended leg hangs
  // ext = dt0 + xs lower, so the wheel touches first and the strut compresses to the static pose.
  setupGear(ac) {
    const mil = this.fighter, ga = this.isGA;
    const W = (ac.oew + ac.mtow) / 2 * G0; // design weight
    const n = this.gear.find((g) => g.name === 'nose'), mains = this.gear.filter((g) => g.name !== 'nose');
    const xm = mains.length ? mains.reduce((a, g) => a + g.x, 0) / mains.length : 0;
    const noseShare = n && n.x !== xm ? clamp(-xm / (n.x - xm), 0.03, 0.3) : 0;
    const mainStroke = ga ? 0.15 : mil ? (ac.id === 'fa18ef' ? 0.45 : 0.3) : clamp(0.3 + ac.mtow / 1e6 * 0.4, 0.3, 0.55);
    this.tyre = {
      psi: ga ? 35 : mil ? 300 : 200, apk: (ga ? 8 : 6) * D2R, antiSkid: !ga,
      pedal: (ga ? 10 : ac.family === 'A320' ? 6 : 7) * D2R, tiller: (ga ? 30 : mil ? 45 : 70) * D2R,
    };
    for (const g of this.gear) {
      const nose = g.name === 'nose';
      g.share = nose ? noseShare : (1 - noseShare) / Math.max(1, mains.length);
      g.Fst = g.share * W;
      g.L = nose && !ga && !mil ? 0.75 * mainStroke : mainStroke;
      g.dt0 = ga ? 0.02 : 0.03;
      g.Fpre = 0.3 * g.Fst;
      g.xs = (1 - Math.pow(0.3, 1 / 1.3)) * g.L; // static strut compression (air spring at Fst)
      g.ext = g.dt0 + g.xs;
      g.S = 0.9 * g.L;
      g.d = 0; g.slip = 0; g.locked = false;
    }
  }
  // strut + tyre force and local stiffness for a deflection d (m) below the free (fully extended) wheel
  strutForce(g, d) {
    if (d <= 0) return [0, 0];
    if (d < g.dt0) return [g.Fpre * d / g.dt0, g.Fpre / g.dt0];
    const x = d - g.dt0, L = g.L;
    if (x < g.S) { const r = L / (L - x); return [g.Fpre * Math.pow(r, 1.3), g.Fpre * 1.3 * Math.pow(r, 2.3) / L]; }
    const rS = L / (L - g.S), F = g.Fpre * Math.pow(rS, 1.3) + 20 * g.Fst * (x - g.S);
    return [F, g.Fpre * 1.3 * Math.pow(rS, 2.3) / L + 20 * g.Fst];
  }

  groundContact(dt) {
    let F = [0, 0, 0], M = [0, 0, 0];
    const gH = this.groundH;
    let anyContact = false, wow = 0;
    const R = this.q;
    const heading = quatToEuler(R).yaw;
    const vSpeed = Math.hypot(this.vel[0], this.vel[1]);
    const gsKt = vSpeed / KT;
    const T = this.tyre;
    // nose-wheel steering: tiller authority tapers with speed down to the rudder-pedal range
    const tillerMax = this.isGA ? lerp(T.tiller, T.pedal, clamp((gsKt - 15) / 15, 0, 1)) : lerp(T.tiller, T.pedal, clamp((gsKt - 10) / 30, 0, 1));
    const steerCmd = clamp(this.ctl.tiller * tillerMax + this.ctl.yaw * T.pedal, -tillerMax, tillerMax);
    // runway friction: peak tyre-runway coefficient, lower when wet and falling with speed; dynamic hydroplaning above
    // Vp = 9 sqrt(tyre psi) kt
    let muP = 0.6;
    if (this.runwayWet) {
      const Vp = 9 * Math.sqrt(T.psi), t = clamp((gsKt - 0.85 * Vp) / (0.3 * Vp), 0, 1);
      muP = 0.3 * (1 - 0.25 * clamp((gsKt - 40) / 100, 0, 1)) * (1 - 0.55 * t * t * (3 - 2 * t));
    }
    const mg = this.mass * G0;
    const pts = [];
    if (this.gearPos > 0.98) for (const g of this.gear) pts.push({ g, gear: true });
    for (const s of this.strikes) pts.push({ g: s, gear: false });
    for (const { g, gear } of pts) {
      const rN = qrot(R, g.rb);
      const ptAlt = this.h - rN[2];
      const pen = gH - ptAlt; // penetration of the static wheel-bottom point
      const d = gear ? pen + g.ext : pen; // strut + tyre deflection from the free extended wheel
      if (d <= (gear ? 0 : 0.05)) { if (gear) { g.comp = 0; g.d = 0; g.onGround = false; g.slip = 0; } continue; }
      if (!gear) {
        if (g.kind === 'tail') { if (!this._tailStruck) { this._tailStruck = true; this.emit('warn', { text: 'TAIL STRIKE' }); this.emit('tailstrike', { pitch: quatToEuler(this.q).pitch * R2D }); } }
        else if (g.kind === 'wing' || g.kind === 'engine' || g.kind === 'nose') { this.crash(g.kind === 'wing' ? 'Wingtip struck the ground' : g.kind === 'engine' ? 'Engine pod struck the ground' : 'Nose impact'); return { F, M }; }
      }
      anyContact = true;
      const wB = cross(this.w, g.rb);
      const vP = add(this.vel, qrot(R, wB)); // NED velocity of contact point (z > 0: compressing)
      let Fn;
      if (gear) {
        const [Fs0, kl] = this.strutForce(g, d);
        const m = Math.max(g.share, 0.05) * this.mass;
        const vz = vP[2];
        const c = 2 * (vz > 0 ? 0.5 : 1.2) * Math.sqrt(kl * m);
        Fn = Fs0 + c * vz + (vz > 0 ? 0.6 * g.Fst / 9 * vz * vz : 0);
      } else {
        const k = (0.5 * mg) / 0.12;
        Fn = k * pen + 2 * 0.7 * Math.sqrt(k * 0.5 * this.mass) * vP[2];
      }
      if (gear && !g.onGround) {
        g.onGround = true;
        if (!this.onGround && this.airTime > 1 && !this._tdFrame) { this._tdFrame = true; this.touchdown(vP[2]); }
      }
      Fn = clamp(Fn, 0, mg * 4);
      if (pen > (gear ? 1.1 : 0.6) && Math.abs(vP[2]) > 3) { this.crash('Structural failure on impact'); return { F, M }; }
      if (gear) { g.comp = Math.max(0, pen); g.d = d; wow++; }
      // wheel direction
      let dir = heading;
      if (gear && g.steer && this.hyd.nws) dir += steerCmd;
      const fwd = [Math.cos(dir), Math.sin(dir), 0], side = [-Math.sin(dir), Math.cos(dir), 0];
      const vl = vP[0] * fwd[0] + vP[1] * fwd[1];
      const vs = vP[0] * side[0] + vP[1] * side[1];
      // longitudinal: rolling resistance + brakes. Airliners/fighters: anti-skid holds the braking coefficient just
      // under the runway's peak; GA brakes have no anti-skid and lock (skid) when the pedal force exceeds the grip
      let mu = gear ? 0.018 : 0.45, latK = 1;
      if (gear && g.brake) {
        const man = g.name === 'left' ? this.ctl.brakeL : g.name === 'right' ? this.ctl.brakeR : Math.max(this.ctl.brakeL, this.ctl.brakeR);
        const br = this.parkingBrake ? 1 : Math.max(man, this.autoBrake || 0) * this.hyd.brakes;
        g.locked = false;
        if (T.antiSkid) mu += Math.min(0.5 * br, 0.9 * muP);
        else {
          const cap = 0.3 * br; // GA toe brakes: ~0.3 g max on dry pavement
          if (cap > muP && Math.abs(vl) > 1) { g.locked = true; mu += 0.75 * muP; latK = 0.25; } else mu += Math.min(cap, muP);
        }
      }
      const Fl = -clamp(vl * Fn * 3, -mu * Fn, mu * Fn);
      // lateral: tyre side force from the slip angle (Pacejka-style curve peaking at ~6 deg, 8 deg GA), limited by
      // what longitudinal braking leaves of the friction circle; below 2 m/s a simple velocity clamp holds the aircraft
      const latMu = gear ? 1.25 * muP : 0.5;
      let Fs;
      const vabs = Math.hypot(vl, vs);
      const lin = -clamp(vs * Fn * 4, -latMu * Fn, latMu * Fn);
      if (gear && vabs > 1) {
        const a = Math.atan2(Math.abs(vs), Math.max(Math.abs(vl), 0.1)), B = 2.08 / T.apk;
        const circle = Math.max(0.3, Math.sqrt(Math.max(0, 1 - (Fl / Math.max(muP * Fn, 1e-6)) ** 2)));
        const pac = -Math.sign(vs) * latMu * Fn * Math.sin(1.4 * Math.atan(B * a)) * circle * latK;
        const t = clamp(vabs - 1, 0, 1);
        Fs = lin * (1 - t) + pac * t;
        g.slip = a;
      } else Fs = lin;
      const FN = [fwd[0] * Fl + side[0] * Fs, fwd[1] * Fl + side[1] * Fs, -Fn];
      const Fb = qrotInv(R, FN);
      F = add(F, Fb); M = add(M, cross(g.rb, Fb));
    }
    this.steerAngle = steerCmd;
    // heavy rotational damping on ground to stop oscillations
    if (wow > 0) {
      M = add(M, [-this.w[0] * this.Ixx * 1.2, 0, -this.w[2] * this.Izz * 0.6 * (vSpeed < 3 ? 2 : 0.15)]);
    }
    const was = this.onGround;
    this._tdFrame = false;
    this.onGround = wow > 0;
    this.wow = wow;
    if (this.onGround) { this.groundTime += dt; if (this.groundTime > 0.5) this.airTime = 0; }
    else { this.airTime += dt; this.groundTime = 0; if (this.airTime > 3) this._tailStruck = false; }
    if (was && !this.onGround && this.groundTime === 0 && this.airTime < dt * 2 && vSpeed > 20) this.emit('liftoff', {});
    return { F, M };
  }

  touchdown(vDown) {
    const fpm = vDown / 0.00508;
    let rating = 'Butter!';
    if (fpm > 600) rating = 'Hard landing'; else if (fpm > 360) rating = 'Firm'; else if (fpm > 180) rating = 'Smooth';
    this.emit('touchdown', { fpm: Math.round(fpm), rating, g: this.nz });
    if (fpm > 1000) this.crash('Touchdown at ' + Math.round(fpm) + ' fpm — gear collapsed');
  }

  crash(reason) {
    if (this.crashed) return;
    this.crashed = reason; this.vel = [0, 0, 0]; this.w = [0, 0, 0];
    this.emit('crash', { reason });
  }

  calcOutputs(atm, windNED) {
    const e = quatToEuler(this.q);
    const vAir = [this.vel[0] - windNED[0], this.vel[1] - windNED[1], this.vel[2] - windNED[2]];
    const tas = Math.hypot(...vAir);
    // calibrated airspeed from impact pressure (compressible)
    const Mn = tas / atm.a;
    const qc = atm.p * (Math.pow(1 + 0.2 * Mn * Mn, 3.5) - 1);
    const ias = 340.294 * Math.sqrt(5 * (Math.pow(qc / 101325 + 1, 2 / 7) - 1));
    const gs = Math.hypot(this.vel[0], this.vel[1]);
    // radio altitude measured from the main gear contact
    const mainZ = this.gear[1] ? qrot(this.q, this.gear[1].rb)[2] : 0;
    this.agl = this.h - mainZ - this.groundH;
    this.out = {
      ias: ias / KT, tas: tas / KT, gs: gs / KT, mach: tas / atm.a,
      alt: (this.h - this.geoid) / FT, agl: Math.max(0, this.agl) / FT,
      vs: -this.vel[2] / 0.00508,
      hdg: ((e.yaw * R2D) % 360 + 360) % 360, pitch: e.pitch * R2D, roll: e.roll * R2D,
      track: ((Math.atan2(this.vel[1], this.vel[0]) * R2D) % 360 + 360) % 360,
      alpha: (this.air?.alpha || 0) * R2D, beta: (this.air?.beta || 0) * R2D,
      oat: atm.T - 273.15, windDir: ((Math.atan2(-windNED[1], -windNED[0]) * R2D) + 360) % 360, windSpd: Math.hypot(windNED[0], windNED[1]) / KT,
      stall: (this.air && this.air.alpha > this.alphaStall - 1.5 * D2R && !this.onGround) || false,
    };
  }

  // Speeds (kt IAS) for the current weight & config. Vs from the type's calibrated CLmax;
  // Vr / V2 for the selected take-off flap, Vref (Boeing) / VLS (Airbus) for the landing flap.
  vspeeds() {
    const A = this.aero, t = this.tune;
    const W = this.mass * G0;
    const vs = (cl) => Math.sqrt((2 * W) / (1.225 * this.S * cl)) / KT;
    const cfg = (lv) => A.clmaxClean + A.dclFlaps * lv.flap + A.dclSlats * lv.slat;
    const n = this.flapLevels.length;
    const landIdx = this.landingFlapIndex ?? Math.max(0, n - 1 - (t.landFlap || 0));
    const toLv = this.flapIndex > 0 && this.flapIndex < n - 1 ? this.flapLevels[this.flapIndex] : this.flapLevels[Math.min(n - 1, this.isGA ? 0 : 2)];
    const vsTo = vs(cfg(toLv));
    return {
      vs0: vs(cfg(this.flapLevels[n - 1])), vs1: vs(A.clmaxClean), vsCur: vs(cfg({ flap: this.flap, slat: this.slat })),
      vref: (t.vrefK || 1.23) * vs(cfg(this.flapLevels[landIdx])), vr: (t.vrK || 1.06) * vsTo, v2: (t.v2K || 1.13) * vsTo,
      v1: (t.vrK || 1.06) * vsTo - (this.isGA ? 0 : 3), landFlap: this.flapLevels[landIdx].label,
      vmo: this.ac.perf.vmo, mmo: this.ac.perf.mmo,
      flapMax: this.ac.perf.vmo * (this.isGA ? 0.53 : 0.6),
    };
  }
}
