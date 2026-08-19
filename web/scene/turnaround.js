import * as THREE from 'three';
import { buildCharacter } from './characters.js';
import { addStandardLights } from './scene.js';

/**
 * 角色三视图台。
 *
 * 用途是把「像不像原片」从成片里拆出来单独看：成片里角色总在动、被机位和构图裁切，
 * 一个做错方向的耳朵可能连续几十帧都看不出来。这里用固定机位、纯色背板、
 * 与成片完全相同的布光，把每个角色转一圈拍下来，问题一眼就能定位。
 *
 * 背板刻意用中性灰而不是原片的蓝天：灰底不会给角色染色，比色更准。
 */

let renderer;
let scene;
let camera;
let current;
let jank;

const BACKDROP = 0x8e8e8e;

export function init(size, jankParams) {
  jank = jankParams;
  const canvas = document.getElementById('stage');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(BACKDROP);
  addStandardLights(scene, jankParams);

  // 一块地板，用来判断角色是否站在地上（悬空和陷地在成片里很难发现）
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 20),
    new THREE.MeshLambertMaterial({ color: 0x6f6f6f }),
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  return true;
}

/** 换一个角色上台，返回它的包围盒尺寸，供 Node 侧核对比例 */
export function show(id) {
  if (current) scene.remove(current.root);
  current = buildCharacter(id, jank);
  scene.add(current.root);
  scene.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(current.root);
  return {
    height: box.max.y - box.min.y,
    width: box.max.x - box.min.x,
    depth: box.max.z - box.min.z,
    minY: box.min.y,
  };
}

/**
 * 按水平角度拍一张。角度 0 是正面，90 是右侧，180 是背面。
 * 相机距离按角色高度自动推算，让不同体型的角色在图上占同样大小，方便逐张比对。
 */
export function view(angleDeg) {
  const box = new THREE.Box3().setFromObject(current.root);
  const height = Math.max(0.6, box.max.y - box.min.y);
  const centerY = (box.min.y + box.max.y) / 2;
  const dist = height * 2.5;
  const a = (angleDeg * Math.PI) / 180;

  camera.position.set(Math.sin(a) * dist, centerY + height * 0.06, Math.cos(a) * dist);
  camera.lookAt(0, centerY, 0);
  renderer.render(scene, camera);
  return { angleDeg, height };
}
