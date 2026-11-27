// Debug viewer: fly around the generated city without the game. Used for screenshots while authoring landmarks.
// URL params: x, z, y, yaw, pitch (degrees), time (hours), weather, fog=0, rb (view radius in tiles)
import * as THREE from 'three';
import { World } from './world.js';
import { Sky } from './sky.js';
import { Landmarks } from './landmarks.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) ? Number(q.get(k)) : d);
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(num('fov', 70), innerWidth / innerHeight, 0.1, 9000);
const game = { scene, renderer, camera, opts: { viewTiles: num('rb', 5), shadowSize: 4096 }, state: { tiles: {}, flags: {} }, onTileNear() {}, onTileFar() {} };
const world = game.world = new World(game);
const sky = game.sky = new Sky(game);
const st = { x: num('x', 0), z: num('z', 0), y: num('y', 1.65), yaw: num('yaw', 0) * Math.PI / 180, pitch: num('pitch', 0) * Math.PI / 180, time: num('time', 14) };
sky.setWeather(q.get('weather') || 'clear');
if (q.get('weather')) { sky.cloud = q.get('weather') === 'clear' ? 0.22 : 1; sky.rain = q.get('weather') === 'rain' ? 1 : 0; sky.fogAmt = q.get('weather') === 'fog' ? 1 : 0; }
const keys = {};
addEventListener('keydown', (e) => (keys[e.code] = 1)); addEventListener('keyup', (e) => (keys[e.code] = 0));
renderer.domElement.addEventListener('click', () => renderer.domElement.requestPointerLock());
addEventListener('mousemove', (e) => { if (document.pointerLockElement) { st.yaw -= e.movementX * 0.002; st.pitch = Math.max(-1.55, Math.min(1.55, st.pitch - e.movementY * 0.002)); } });
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
let frames = 0, last = performance.now();
window.__dev = { st, world, sky, scene, renderer, camera, game, frames: () => frames, ready: () => world.ready(st.x, st.z) && !world.queue.length && !world.results.length && world.workers.every((w) => !w.busy) };
await world.init();
if (q.has('lm')) { game.landmarks = new Landmarks(game); game.landmarks.init(); }
function loop() {
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
  const sp = (keys.ShiftLeft ? 60 : 8) * dt, f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  st.x += (-Math.sin(st.yaw) * f + Math.cos(st.yaw) * s) * sp; st.z += (-Math.cos(st.yaw) * f - Math.sin(st.yaw) * s) * sp;
  st.y += ((keys.KeyE ? 1 : 0) - (keys.KeyQ ? 1 : 0)) * sp;
  camera.position.set(st.x, st.y, st.z); camera.rotation.set(st.pitch, st.yaw, 0, 'YXZ');
  world.update(st.x, st.z, dt);
  if (game.landmarks) for (let i = 0; i < 6; i++) game.landmarks.update(st.x, st.z);
  sky.update(st.time, dt, camera, false);
  if (q.get('fog') === '0') { scene.fog.near = 1e5; scene.fog.far = 2e5; }
  renderer.render(scene, camera);
  frames++;
  if (frames % 30 === 0) document.getElementById('i').textContent = `${st.x.toFixed(0)}, ${st.z.toFixed(0)}  tiles ${world.tiles.size} near ${world.nearTiles.length}  calls ${renderer.info.render.calls} tris ${(renderer.info.render.triangles / 1e6).toFixed(2)}M  ${(1 / dt).toFixed(0)} fps`;
  requestAnimationFrame(loop);
}
loop();
