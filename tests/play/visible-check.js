// Runs in the page (given to page.evaluate as text by visible.spec.ts, and usable with
// tools/shots/eval.mjs). For every camera pose: draw one picture, note which objects the
// renderer really drew, then work out by brute force - single points of every object put
// through the camera, no stored sizes involved - which objects have a point well inside the
// picture. An object with such a point that was not drawn is a fault ("parts vanish").
(async (poses) => {
  const g = window.__game;
  // the stamp lives on the hook object, so a second run of this check sees the first one's hooks
  const seen = (g.seenCheck ??= { stamp: 0 });
  const hooked = [];
  const hook = () => {
    hooked.length = 0;
    g.scene.traverse((o) => {
      if (!(o.isMesh || o.isPoints || o.isLine)) return;
      hooked.push(o);
      if (o.userData.seenHook) return;
      o.userData.seenHook = true;
      const old = o.onBeforeRender;
      o.onBeforeRender = function (...a) {
        o.userData.seenAt = seen.stamp;
        return old.apply(this, a);
      };
    });
  };
  const path = (o) => {
    const n = [];
    for (let p = o; p && p !== g.scene; p = p.parent) if (p.name) n.unshift(p.name);
    return n.slice(0, 3).join('/') || o.type;
  };
  const cam = g.camera;
  const M = cam.projectionMatrix.clone();
  const I = cam.projectionMatrix.clone();
  const W = cam.projectionMatrix.clone();
  const faults = [];
  let checked = 0;
  let inView = 0;
  for (const [x, z, deg, pitch, car] of poses) {
    if (car) g.placeCar(car[0], car[1], car[2]);
    g.teleport(x, z, deg);
    g.setCamera({ compassDeg: deg, pitch: pitch ?? 0.1 });
    g.advance(0.1);
    g.benchRender(5); // plants fill their lists over a few pictures
    hook();
    seen.stamp++;
    g.benchRender(1);
    cam.updateMatrixWorld();
    M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const inside = (m) => {
      // m: matrix from the object's own points to the clip space of the camera
      const e = m.elements;
      return (px, py, pz) => {
        const w = e[3] * px + e[7] * py + e[11] * pz + e[15];
        if (w < cam.near * 1.5 || w > cam.far * 0.9) return false;
        const cx = e[0] * px + e[4] * py + e[8] * pz + e[12];
        const cy = e[1] * px + e[5] * py + e[9] * pz + e[13];
        return Math.abs(cx) < w * 0.85 && Math.abs(cy) < w * 0.85;
      };
    };
    const miss = {};
    for (const o of hooked) {
      let shown = o.layers.test(cam.layers) && o.material && o.material.visible !== false;
      for (let p = o; p && shown; p = p.parent) if (!p.visible) shown = false;
      if (!shown) continue;
      const pos = o.geometry.getAttribute('position');
      if (!pos || pos.count === 0) continue;
      const range = o.geometry.drawRange;
      if (range.count === 0) continue;
      checked++;
      const step = Math.max(1, Math.floor(pos.count / 300));
      let hit = false;
      if (o.isInstancedMesh) {
        if (o.count === 0) continue;
        const every = Math.max(1, Math.floor(o.count / 150));
        for (let i = 0; i < o.count && !hit; i += every) {
          o.getMatrixAt(i, I);
          if (I.elements[0] === 0 && I.elements[5] === 0 && I.elements[10] === 0) continue; // taken out of the picture on purpose
          W.multiplyMatrices(o.matrixWorld, I);
          W.premultiply(M);
          const f = inside(W);
          for (let k = 0; k < pos.count && !hit; k += step * 8) hit = f(pos.getX(k), pos.getY(k), pos.getZ(k));
        }
      } else {
        W.multiplyMatrices(M, o.matrixWorld);
        const f = inside(W);
        // only the points this object really uses: several objects may share one list of points
        // (the ground's pieces do), each drawing its own part of it
        const index = o.geometry.index;
        if (index) {
          const every = Math.max(1, Math.floor(index.count / 300));
          for (let k = 0; k < index.count && !hit; k += every) {
            const i = index.getX(k);
            hit = f(pos.getX(i), pos.getY(i), pos.getZ(i));
          }
        } else {
          for (let k = 0; k < pos.count && !hit; k += step) hit = f(pos.getX(k), pos.getY(k), pos.getZ(k));
        }
      }
      if (!hit) continue;
      inView++;
      if (o.userData.seenAt !== seen.stamp) {
        const k = path(o);
        miss[k] = (miss[k] || 0) + 1;
      }
    }
    for (const [k, n] of Object.entries(miss)) faults.push(`at ${x},${z} looking ${deg}: ${k} (${n})`);
  }
  return { poses: poses.length, checked, inView, faults };
})
