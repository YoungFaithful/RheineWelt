// Work in progress: on the bridge, do both halves of the long bus stand at one height, and is the height the player reports that of his wheels? Needs a dev server on PORT; pictures go to $RIG_OUT.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
const out=process.env.RIG_OUT??'/tmp/x'; mkdirSync(out,{recursive:true});
const b=await chromium.launch({channel:'chromium',headless:true,args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist']});
const page=await b.newPage({viewport:{width:1280,height:720}}); page.on('pageerror',e=>console.log('page error',e.message));
await page.goto(`http://127.0.0.1:${process.env.PORT}/?as=player&off=weather,clock,street,mapFog,xmas`);
await page.waitForFunction(()=>window.__game?.isReady(),null,{timeout:300000,polling:300});
await page.evaluate(()=>{const g=window.__game;g.start(true);g.holdTime(true);});
const go=async(x,z,deg,y)=>{await page.evaluate(a=>window.__game.teleport(...a),[x,z,deg,y]);for(let i=0;i<90;i++){const n=await page.evaluate(()=>{const g=window.__game;g.advance(.05);const s=g.world.stream?.stats();return s?s.coming+s.missing:0});if(!n&&i>1)break;await page.waitForTimeout(400);}};

await go(-7050,-7590,45,46); const d=[]; let shots=0, worst=0;
for(let t=0;t<1800;t++){const r=await page.evaluate(()=>{const g=window.__game;g.advance(.5);const n=g.traffic().near(-7018,-7571,130),m=new Map();for(const q of n)m.set(q.id,[...(m.get(q.id)??[]),q]);return [...m.values()].filter(l=>l.length===2&&l[0].halfLength>3.5&&l[1].halfLength>3.5).map(([a,b])=>[a.id,a.x,a.y,a.z,b.x,b.y,b.z,a.halfLength*2,b.halfLength*2].map(v=>+v.toFixed(1)))});
 for(const q of r){if(q[2]<40)continue;d.push(Math.abs(q[2]-q[5]));if(d.at(-1)>worst)worst=d.at(-1);const dist=Math.hypot(q[1]+7050,q[3]+7590);if(shots<3&&dist<28&&Math.hypot(q[4]+7050,q[6]+7590)<32&&dist>8){const deg=Math.atan2(q[4]+7050,-(q[6]+7590))*180/Math.PI;await page.evaluate(d=>{const g=window.__game;g.setCamera({compassDeg:d,pitch:.15});g.advance(.02)},deg);shots++;await page.screenshot({path:`${out}/bus${shots}.jpg`,type:'jpeg',quality:80});console.log('shot',shots,JSON.stringify(q));}}
 if(d.length>250)break;}
console.log('BUS on the bridge: readings',d.length,'largest height difference front/rear',worst,'over 1 m:',d.filter(v=>v>1).length);
for(const [x,z,y] of [[-6905,-7512,36.4],[-6949,-7453,36.6],[-7057,-7491,36.7],[-7018,-7571,45.4],[-6692,-8248,24.7]]){await page.evaluate(()=>{const p=window.__game.player;if(p.mode==='car')p.exitVehicle()});await go(x,z,0,y);console.log('PLAYER',x,z,await page.evaluate(()=>{const g=window.__game,p=g.player;const at=p.getPosition(),id=g.cheats.spawn('estate',{x:at.x,z:at.z,compassDeg:0});p.takeCar(id.vehicle);p.enterVehicle(true);g.teleport(at.x,at.z,0,at.y);g.advance(1);const c=p.car.position();return JSON.stringify({mode:p.mode,x:+c.x.toFixed(0),z:+c.z.toFixed(0),reported:+p.getPosition().y.toFixed(2),wheels:+(c.y-p.car.rideHeight).toFixed(2)})}));}
await Promise.race([b.close(),new Promise(r=>setTimeout(r,8000))]); process.exit(0);
