import * as THREE from 'three';
import { buildCharacter } from './characters.js';
import { buildBoulder, buildGrassTuft, buildStone, buildTree } from './props.js';
import { buildEnvironment } from './scene.js';

/**
 * 剧照复刻台。
 *
 * 解决的问题：判断"像不像原片"以前靠的是拿成片里某个固定帧号去碰运气对上原片剧照，
 * 角色、姿势、机位、场景全都不受控，于是永远只能得出"看着不像"这种没法执行的结论。
 *
 * 这里把每张原片剧照写成一份可复现的配方（角色 + 姿势 + 机位球坐标 + 场景），
 * 渲出来的图是**刻意去复现那张剧照的构图**的，并排放才有可比性。
 * 改一次模型，所有配方一起重渲，哪张退步了立刻看得见。
 *
 * 环境走 scene.js 的 buildEnvironment，和成片是同一套，避免"工具里对、成片里不对"。
 */

let renderer;
let jank;
let width;
let height;

export function init(w, h, jankParams) {
  width = w;
  height = h;
  jank = jankParams;
  const canvas = document.getElementById('stage');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  return true;
}

const PROP_BUILDERS = {
  tree: (i) => buildTree(jank, 3 + i * 7),
  stone: () => buildStone(jank, {}),
  circuit_stone: (i) => buildStone(jank, { circuit: true, seed: 5 + i }),
  grass_tuft: (i) => buildGrassTuft(jank, 9 + i * 3),
  boulder: (i) => buildBoulder(jank, 53 + i),
};

export function render(spec) {
  const scene = buildEnvironment(spec.location ?? 'grassland', jank);

  const heads = [];
  for (const p of spec.characters ?? []) {
    const c = buildCharacter(p.id, jank);
    c.root.position.set(p.x ?? 0, p.y ?? 0, p.z ?? 0);
    c.root.rotation.y = p.facing ?? 0;
    if (p.armsOut) for (const [i, arm] of c.limbs.arms.entries()) arm.rotation.z = (i === 0 ? -1 : 1) * 1.35;
    scene.add(c.root);
    heads.push(c.head);
  }

  for (const [i, p] of (spec.props ?? []).entries()) {
    const build = PROP_BUILDERS[p.type];
    if (!build) continue;
    const mesh = build(i);
    mesh.position.set(p.x ?? 0, p.y ?? 0, p.z ?? 0);
    scene.add(mesh);
  }

  scene.updateMatrixWorld(true);

  // 注视点默认锁在第一个角色的头上。剧照里主体基本都在正中，
  // 而角色的头部高度随体型和姿势变化，写死高度必然对不上。
  const cam = spec.camera;
  const look = new THREE.Vector3();
  if (cam.lookAt) {
    look.set(cam.lookAt[0], cam.lookAt[1], cam.lookAt[2]);
  } else if (heads.length) {
    heads[0].getWorldPosition(look);
    look.y += cam.lookYOffset ?? 0;
  } else {
    look.set(0, cam.lookYOffset ?? 1.5, 0);
  }

  const camera = new THREE.PerspectiveCamera(cam.fov ?? 42, width / height, 0.1, 400);
  // 球坐标：yaw 是绕主体的水平角（0 为正对主体正面），pitch 是俯仰角，正值为俯视
  const yaw = ((cam.yaw ?? 0) * Math.PI) / 180;
  const pitch = ((cam.pitch ?? 0) * Math.PI) / 180;
  const d = cam.dist;
  camera.position.set(
    look.x + Math.sin(yaw) * Math.cos(pitch) * d,
    look.y + Math.sin(pitch) * d,
    look.z + Math.cos(yaw) * Math.cos(pitch) * d,
  );
  camera.lookAt(look);

  renderer.render(scene, camera);
  return { look: [look.x, look.y, look.z] };
}
