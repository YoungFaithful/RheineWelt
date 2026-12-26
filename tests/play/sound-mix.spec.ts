// What a player hears, as numbers: for each situation the sounds that play and their level on the
// effects bus (dB RMS, whole and above 200 Hz), beside the radio's bus. A measuring run, not a check of
// taste: nobody hears anything here. Runs only when asked for:
//   MIX=1 PORT=5185 pnpm playtest tests/play/sound-mix.spec.ts        (MIX_WAV=<folder> also writes what was heard)
import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test.skip(!process.env.MIX, 'a measuring run: MIX=1');
test.use({ launchOptions: { args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-audio-output'] } }); // a made-up audio device: the real one may go away in the middle

const LOG = (): void => {
  const w = window as any;
  w.__heard = [];
  const names = new WeakMap<object, string>();
  const file = (u: string): string => u.replace(/^.*\//, '').replace(/\.\w+$/, '');
  const fetch0 = w.fetch.bind(w);
  w.fetch = async (...a: any[]) => {
    const r = await fetch0(...a);
    const url = String(a[0]?.url ?? a[0]);
    if (/audio\/world\/.*\.(ogg|m4a)/.test(url)) {
      const get = r.arrayBuffer.bind(r);
      r.arrayBuffer = async () => {
        const b = await get();
        names.set(b, file(url));
        return b;
      };
    }
    return r;
  };
  const decode = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = async function (this: BaseAudioContext, b: ArrayBuffer, ...rest: any[]) {
    const name = names.get(b);
    const out = await (decode as any).call(this, b, ...rest);
    if (name) names.set(out, name);
    return out;
  } as any;
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...a: any[]) {
    const name = (this.buffer && names.get(this.buffer)) ?? `made:${this.buffer?.duration.toFixed(1)}s`;
    w.__heard.push({ t: performance.now(), name, loop: this.loop });
    return (start as any).apply(this, a);
  };
};

/** Taps the effects bus and the music bus with a worklet that sums squares off the main thread. */
const TAP = async (): Promise<void> => {
  const w = window as any;
  const desk = w.__game.radio.desk;
  const ctx: AudioContext = desk.ctx;
  await ctx.resume();
  const code = `registerProcessor('tap', class extends AudioWorkletProcessor {
    constructor(){ super(); this.on=false; this.port.onmessage=(e)=>{ if(e.data==='go'){ this.on=true; this.n=0; this.s=[0,0,0,0]; this.p=[0,0,0,0]; this.k=[]; }
      else { this.on=false; const n=this.k.reduce((a,b)=>a+b.length,0), wav=new Float32Array(n); let q=0; for(const b of this.k){ wav.set(b,q); q+=b.length; } this.port.postMessage({n:this.n,s:this.s,p:this.p,wav},[wav.buffer]); } } }
    process(inputs){ if(!this.on) return true; this.n+=128;
      for(let i=0;i<4;i++){ const c=inputs[i]; if(!c||!c.length) continue; for(const d of c) for(let j=0;j<d.length;j++){ this.s[i]+=d[j]*d[j]/c.length; const a=Math.abs(d[j]); if(a>this.p[i]) this.p[i]=a; } }
      const e=inputs[0], out=new Float32Array(256); if(e&&e.length) for(let j=0;j<128;j++){ out[2*j]=e[0][j]; out[2*j+1]=(e[1]??e[0])[j]; } this.k.push(out); return true; } })`;
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
  const tap = new AudioWorkletNode(ctx, 'tap', { numberOfInputs: 4, numberOfOutputs: 1 });
  const high = ctx.createBiquadFilter();
  high.type = 'highpass';
  high.frequency.value = 200;
  desk.effects.connect(tap, 0, 0);
  desk.effects.connect(high).connect(tap, 0, 1);
  desk.music.connect(tap, 0, 2);
  const own = w.__game.sounds()?.world?.out;
  if (own) own.connect(tap, 0, 3);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  tap.connect(mute).connect(ctx.destination);
  w.__tap = tap;
  // a second clock that has nothing to do with the game: when both stand still, it is the machine's audio device and not the mix
  w.__control = new AudioContext();
  await w.__control.resume();
};

interface Case {
  name: string;
  at: [number, number];
  weather?: string;
  wind?: number;
  hour?: number;
  night?: boolean;
  ride?: { kind: string; kmh: number };
  seconds?: number;
  /** Birds that sing 3 m away, again and again. */
  birds?: boolean;
  /** So many rivals: beside the player on his circle, or driving past him where he stands, at this speed. */
  rivals?: { n: number; kmh: number };
}
const PARK: [number, number] = [185, -271];
const WOOD: [number, number] = [174, -401];
const ROAD: [number, number] = [322, -251];
const ALL: Case[] = [
  { name: 'park, sun', at: PARK, weather: 'clear' },
  { name: 'park, rain', at: PARK, weather: 'rain' },
  { name: 'street, rain', at: ROAD, weather: 'rain' },
  { name: 'street, thunderstorm', at: ROAD, weather: 'storm', seconds: 30 },
  { name: 'park, wind', at: PARK, weather: 'clearing', wind: 10 },
  { name: 'under trees, sun', at: WOOD, weather: 'clear' },
  { name: 'at the Rhine', at: [0, 0], weather: 'clear' },
  { name: 'main road, sun', at: ROAD, weather: 'fair' },
  { name: 'homes, night', at: [640, -120], weather: 'clear', night: true, hour: 23.3 },
  { name: 'car 50 km/h, sun', at: ROAD, weather: 'clear', ride: { kind: 'estate', kmh: 50 } },
  { name: 'car 120 km/h, sun', at: ROAD, weather: 'clear', ride: { kind: 'estate', kmh: 120 } },
  { name: 'car 200 km/h, sun', at: ROAD, weather: 'clear', ride: { kind: 'estate', kmh: 200 } },
  { name: 'car 50 km/h, rain', at: ROAD, weather: 'rain', ride: { kind: 'estate', kmh: 50 } },
  { name: 'car 120 km/h, storm', at: ROAD, weather: 'storm', ride: { kind: 'estate', kmh: 120 }, seconds: 25 },
  { name: 'bicycle 25 km/h, sun', at: ROAD, weather: 'clear', ride: { kind: 'bicycle', kmh: 25 } },
  { name: 'motorbike 120 km/h, sun', at: ROAD, weather: 'clear', ride: { kind: 'motorbike', kmh: 120 } },
  { name: 'race at 120 km/h, three rivals', at: ROAD, weather: 'clear', ride: { kind: 'estate', kmh: 120 }, rivals: { n: 3, kmh: 122 } },
  { name: 'on foot, rivals go by at 150', at: ROAD, weather: 'clear', rivals: { n: 2, kmh: 150 } },
  { name: 'near birds, on foot', at: PARK, weather: 'clear', birds: true },
  { name: 'near birds, in a car', at: PARK, weather: 'clear', birds: true, ride: { kind: 'estate', kmh: 0 } },
];

test('the mix in every situation', async ({ page }) => {
  test.setTimeout(1_800_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.routeWebSocket(/.*/, () => {});
  await page.addInitScript(LOG);
  await page.goto(`/?start=schloss&as=player&off=${process.env.OFF ?? 'overview'}`);
  await page.waitForFunction(() => (window as any).__game?.isReady(), null, { timeout: 600_000 });
  await page.mouse.click(700, 400);
  await page.evaluate(() => (window as any).__game.start(true));
  await page.waitForFunction(() => (window as any).__game.sounds()?.decoded > 90, null, { timeout: 180_000 });
  await page.evaluate(TAP);
  const wanted = process.env.CASES?.split(';');
  const rows: string[] = [];
  for (const c of ALL.filter((c) => !wanted || wanted.some((w) => c.name.includes(w)))) {
    const r = await page.evaluate(async (c) => {
      const w = window as any;
      const g = w.__game;
      const wait = (s: number): Promise<void> => new Promise((ok) => setTimeout(ok, s * 1000));
      let [x, z] = c.at;
      if (c.name === 'at the Rhine') {
        // the bank nearest to the palace: walk west until the ground is the river, 12 m back
        for (x = -150, z = -420; x > -900 && g.world.surfaceAt(x, z) !== 8; ) x -= 4;
        x += 12;
      }
      g.setPreset(c.night ? 'night' : 'day');
      g.events.emit('look.preset', { preset: c.night ? 'night' : 'day' });
      if (c.hour !== undefined) g.weather.skip((c.hour - g.weather.getWeather().hour + 24) % 24);
      else g.weather.skip((11.2 - g.weather.getWeather().hour + 24) % 24);
      g.weather.setWeather(c.weather ?? 'clear', { now: true });
      if (g.player.mode === 'car') {
        g.player.car.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        g.player.exitVehicle();
      }
      g.teleport(x, z, 0);
      if (c.ride) {
        g.player.swapCar(c.ride.kind, { x, z, heading: 0 });
        g.player.enterVehicle(true);
        // through everything: only the sound counts, and a crash every second would drown it
        const b = g.player.car?.body;
        for (let i = 0; b && i < b.numColliders(); i++) b.collider(i).setSensor(true);
      }
      let on = true;
      let last = performance.now();
      const v = (c.ride?.kmh ?? 0) / 3.6;
      // carried along a circle that never leaves the asphalt's height: only the sound counts here
      let way = 0;
      const drive = (now: number): void => {
        if (!on) return;
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        if (c.wind && g.weather.sim) g.weather.sim.meanWind = c.wind;
        if (c.ride && g.player.car) {
          way += dt * v;
          const R = 60;
          const a = way / R;
          const [px, pz] = [x + Math.cos(a) * R, z + Math.sin(a) * R];
          const yaw = Math.atan2(Math.sin(a), -Math.cos(a));
          const b = g.player.car.body;
          b.setTranslation({ x: px, y: (g.world.standAt(px, pz) ?? 40) + 0.6, z: pz }, true);
          b.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
          b.setLinvel({ x: -Math.sin(a) * v, y: 0, z: Math.cos(a) * v }, true);
        }
        requestAnimationFrame(drive);
      };
      requestAnimationFrame(drive);
      if (c.rivals) {
        const { n, kmh } = c.rivals;
        const began = performance.now();
        g.traffic()?.setRivals(() => Array.from({ length: n }, (_, i) => {
          const t = (performance.now() - began) / 1000;
          const speed = kmh / 3.6;
          const size = { halfLength: 2.2, halfWidth: 0.95, speed, kind: ['wedge_v10', 'saloon_diesel', undefined][i] };
          if (c.ride) {
            const R = 60 + (i % 2 ? 3 : -3);
            const a = way / 60 + (i - 1) * 0.12;
            return { ...size, x: x + Math.cos(a) * R, z: z + Math.sin(a) * R, heading: Math.atan2(Math.sin(a), -Math.cos(a)) };
          }
          // past the player, 4 m beside him, again and again
          return { ...size, x: x + 4, z: z + 150 - ((t * speed + i * 60) % 300), heading: 0 };
        }));
      }
      if (c.ride) g.setInput({ forward: 0.7, right: 0, handbrake: false });
      await wait(8);
      const singing = !c.birds ? undefined : setInterval(() => {
        const p = g.player.getPosition();
        for (const f of ['robin', 'blackbird', 'crow']) g.sounds().world?.shotAt(f, p.x + 3, p.z, 3);
      }, 1500);
      const from = performance.now();
      const ctx = g.radio.desk.ctx;
      const running = ctx.state;
      const clocks = [ctx.currentTime, w.__control.currentTime];
      w.__tap.port.postMessage('go');
      await wait(c.seconds ?? 12);
      const out: any = await new Promise((ok) => {
        w.__tap.port.onmessage = (e: MessageEvent) => ok(e.data);
        w.__tap.port.postMessage('stop');
      });
      on = false;
      clearInterval(singing);
      // the loudest 0.4 s
      let loudest = 0;
      for (let i = 0, q = 0, k = Math.round(ctx.sampleRate * 0.4) * 2; i < out.wav.length; i++) {
        q += out.wav[i] ** 2;
        if (i >= k) q -= out.wav[i - k] ** 2;
        if (i >= k - 1) loudest = Math.max(loudest, q / k);
      }
      const passing = g.sounds().passing;
      g.traffic()?.setRivals(() => []);
      g.setInput(null);
      const clock = [ctx.currentTime - clocks[0]!, w.__control.currentTime - clocks[1]!].map((t) => +t.toFixed(1));
      const db = (s: number): number => +(10 * Math.log10(s / Math.max(1, out.n) + 1e-12)).toFixed(1);
      const s = g.sounds();
      const count: Record<string, number> = {};
      for (const h of w.__heard) if (h.t > from) count[h.name] = (count[h.name] ?? 0) + 1;
      let wav = '';
      if ((c as any).wav) {
        const b = new Int16Array(out.wav.length);
        for (let i = 0; i < b.length; i++) b[i] = Math.max(-1, Math.min(1, out.wav[i])) * 32767;
        const u = new Uint8Array(b.buffer);
        for (let i = 0; i < u.length; i += 32768) wav += String.fromCharCode(...u.subarray(i, i + 32768));
        wav = btoa(wav);
      }
      const loops = [
        ...(s.engine ? [`engine ${s.engine.family} ${s.engine.rpm}`] : []),
        ...Object.entries(s.tyres as Record<string, number>).filter(([, l]) => l > 0.01).map(([k, l]) => `${k} ${l}`),
        ...Object.entries((s.ambient?.beds ?? {}) as Record<string, number>).map(([k, l]) => `${k} ${l}`),
      ];
      return { clock, loudest: +(10 * Math.log10(loudest + 1e-12)).toFixed(1), seat: g.player.mode, kmh: Math.round(g.player.soundState().speed * 3.6), state: running, rate: ctx.sampleRate, effects: db(out.s[0]), above200: db(out.s[1]), music: db(out.s[2]), ambient: db(out.s[3]), peak: +(20 * Math.log10(out.p[0] + 1e-6)).toFixed(1), loops, shots: count, passing, info: s.ambient?.info ?? null, frame: +g.state().cpuMs.toFixed(1), wav };
    }, { ...c, wav: !!process.env.MIX_WAV });
    if (r.wav) {
      const data = Buffer.from(r.wav, 'base64');
      const h = Buffer.alloc(44);
      h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
      h.writeUInt32LE(r.rate, 24); h.writeUInt32LE(r.rate * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
      writeFileSync(`${process.env.MIX_WAV}/${c.name.replace(/[^a-z0-9]+/gi, '-')}.wav`, Buffer.concat([h, data]));
    }
    const { wav: _, ...rest } = r;
    rows.push(`${c.name} | ${JSON.stringify(rest)}`);
    console.log(rows.at(-1));
    expect(r.state).toBe('running');
    for (const [id, n] of Object.entries(r.shots as Record<string, number>)) if (/^(bed_|wind_rush|wipers)/.test(id)) expect.soft(n, `${c.name}: ${id} started again and again`).toBeLessThanOrEqual(2);
    expect.soft(r.clock[0], `${c.name}: seconds rendered (control: ${r.clock[1]})`).toBeGreaterThan(5);
  }
  console.log(`problems: ${problems.slice(0, 6).join(' | ') || 'none'}`);
});
