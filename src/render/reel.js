/* The TV camera borrows the finished race's scene. It never steps the race,
   changes the standings, creates another GL context, or draws a player's HUD. */
import * as THREE from 'three';

export function makeReel(session, results) {
  if (!session?.highlights) return null;
  const { view, highlights } = session;
  session.highlights = null;
  try {
    const tape = highlights.finish(results);
    if (!tape || !view.karts?.length || view.disposed || view.gfx.contextLost || view.gfx.restoring) return null;
    // A track can finish loading before its face textures, particularly
    // after a graphics reset. Don't publish the blank meshes underneath.
    for (const { rig } of view.karts) {
      for (const head of [rig.head, rig.head2]) {
        const face = head?.userData.face;
        if (face && !face.material.map?.image?.width) return null;
      }
    }
    const shoot = camera(view, tape);
    const image = document.createElement('canvas');
    image.width = 1200; image.height = 630;
    shoot(image, tape.photoTime);
    view.replaying = true;
    const moment = { image, ...tape.story };
    return tape.clips.length > 1 ? { moment, playable: true, clips: tape.clips, trial: tape.trial, racers: tape.racers, slot: tape.slot, shoot } : { moment };
  } catch {
    // Drawing a bonus photograph can never block results or the ordinary card.
    return null;
  }
}

function camera(view, tape) {
  const { gfx, race: { track } } = view;
  const road = {};
  const cam = new THREE.PerspectiveCamera(32, 1, .12, 1800);
  const focus = new THREE.Vector3();
  const views = [{ camera: cam, rect: [0, 0, 1, 1], focus }];
  // The last frame's pickups, projectiles, and trial ghost don't belong in another lap.
  for (const m of [view.boxMesh, view.coinMesh, view.ghost?.rig.root, ...view.things.values()]) if (m) m.visible = false;
  for (const { m } of view.obstacles) m.visible = false;
  const poses = view.karts.map(v => Object.assign(Object.create(v.kart), {
    hit: {}, finished: false, landed: 0, invulnT: 0, item: null, revving: false, drafting: false,
  }));
  let previous, last, side;
  return (canvas, time, clip = null) => {
    if (view.disposed || gfx.contextLost || gfx.restoring) throw new Error('Race view unavailable');
    const cut = previous !== clip || time < last;
    const dt = cut ? 0 : Math.min(.1, time - last);
    const k = poses[tape.slot];
    for (let i = 0; i < poses.length; i++) tape.pose(i, time, poses[i]);
    if (cut) {
      view.fx.update(12);
      // Film from the open side of a side-by-side duel. Hold that side through the pass.
      side = 1;
      const at = clip?.at ?? time, car = tape.pose(tape.slot, at);
      let nearest = 12;
      for (let i = 0; i < poses.length; i++) {
        if (i === tape.slot) continue;
        const rival = tape.pose(i, at), dx = rival.x - car.x, dz = rival.z - car.z;
        const d = Math.hypot(dx, dz, rival.y - car.y);
        if (d >= nearest) continue;
        nearest = d;
        side = dx * Math.cos(car.yaw) - dz * Math.sin(car.yaw) > 0 ? -1 : 1;
      }
      track.ground(car.x, car.z, -1, road, car.gy);
      // If the kart is near a rail, look out from the middle of the course.
      if (Math.abs(road.lat) > 2.8) side = road.lat * (road.nx * Math.cos(car.yaw) - road.nz * Math.sin(car.yaw)) > 0 ? -1 : 1;
    }
    previous = clip; last = time;
    for (let i = 0; i < poses.length; i++) {
      const v = view.karts[i], kart = v.kart;
      const pose = poses[i];
      track.ground(pose.x, pose.z, cut ? -1 : pose.hit.i, pose.hit, pose.gy);
      pose.surface = pose.hit.surface;
      try {
        v.kart = pose;
        v.snapshot();
        v.update(dt, 1, time);
      } finally { v.kart = kart; }
    }
    view.fx.update(dt);
    // Scenery callbacks consume the live lap and can trigger a second launch
    // or explosion. Leave them at rest while the karts replay.

    const u = clip ? (time - clip.start) / (clip.end - clip.start) : 0;
    const finish = clip?.kind === 'finish', pass = clip?.kind === 'pass';
    const follow = clip && ['boost', 'attack', 'recovery'].includes(clip.kind);
    // Keep some distance along the track even in profile. A pure side
    // view can drive through a wall, then through the kart on a tight bend.
    const angle = !clip ? .45 : finish ? .16 + .34 * u : follow ? Math.PI - .19
      : pass ? 2.74 - .21 * u : 1.04 - .32 * u;
    const d = !clip ? 7.4 : finish ? 12 - 4 * u : follow ? 9 : 10.5;
    const height = !clip ? 2.15 : finish ? 3.4 - 1.4 * u : follow ? 4.2 : pass ? 7.3 : 3.4;
    const yaw = k.yaw + angle * side;
    const eye = cam.position;
    eye.set(k.x + d * Math.sin(yaw), k.y + height, k.z + d * Math.cos(yaw));
    track.ground(eye.x, eye.z, road.i, road, k.gy);
    const shift = Math.max(-road.hwR + 1, Math.min(road.hwL - 1, road.lat)) - road.lat;
    eye.x += road.nx * shift; eye.z += road.nz * shift;
    eye.y = Math.max(eye.y, road.y + 1.6);
    if (track.cameraCeiling) eye.y = Math.min(eye.y, track.cameraCeiling(eye.x, eye.z, k.gy) - .6);
    // Widen the lens proportionally when a barrier pushes us closer.
    const distance = Math.hypot(eye.x - k.x, eye.z - k.z);
    cam.fov = Math.min(70, 32 * d / Math.max(1, distance));
    focus.set(k.x, k.y + (follow ? 1.9 : 1.08), k.z);
    if (clip?.duel) {
      // Let the two contenders share the frame as they trade places.
      // Ease back to the player if one of them gets well clear.
      const rival = poses[clip.duel.slot], dx = rival.x - k.x, dz = rival.z - k.z;
      const separation = Math.hypot(dx, dz);
      const weight = .5 * Math.max(0, Math.min(1, (15 - separation) / 6));
      focus.x += dx * weight; focus.z += dz * weight;
      const across = Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw));
      cam.fov += Math.min(20, across * weight * (canvas.height > canvas.width ? 4 : 1.5));
    }
    cam.lookAt(focus);
    cam.rotateZ(-side * (clip ? .025 : .055));
    // The compositor sets its own aspect. Crop in camera space so even a
    // portrait phone produces a correctly proportioned landscape photograph.
    if (gfx.fitStage() || gfx.resizePending) { gfx.resizePending = false; gfx.resize(); }
    const buffer = gfx.composer.readBuffer, tall = canvas.height > canvas.width;
    // A portrait film uses more sky and tarmac, with room for the second kart.
    const h = !clip ? 435 : tall ? 610 : canvas.height, w = h * buffer.width / buffer.height;
    cam.setViewOffset(w, h, w / 2 - (clip ? canvas.width / 2 : 495), h / 2 - (clip ? canvas.height * .53 : 190), canvas.width, canvas.height);
    const saved = gfx.views;
    gfx.setViews(views);
    try {
      gfx.post.blur = gfx.post.lines = gfx.post.flash = gfx.post.edge = 0;
      gfx.render(dt, 0);
      canvas.getContext('2d').drawImage(gfx.canvas, 0, 0, canvas.width, canvas.height);
    } finally { gfx.setViews(saved); }
    return k;
  };
}
