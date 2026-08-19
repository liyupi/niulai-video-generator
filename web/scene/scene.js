import * as THREE from 'three';
import { buildCharacter } from './characters.js';
import { LOCATION_PRESETS, SUBTITLE } from './palette.js';
import {
  buildBasket,
  buildBoulder,
  buildPebbles,
  buildForest,
  buildGrassTuft,
  buildHills,
  buildRockBand,
  buildStone,
  buildTree,
  buildWater,
} from './props.js';
import { createRng, groundTexture, modulatedMaterial, skyTexture } from './textures.js';

let renderer;
let subtitleEl;
let timeline;
let jank;
/** shotId -> { scene, camera, characters, props } */
const built = new Map();

/**
 * 机位预设。closeup 刻意怼到很近（真实剧照里牛脸占画面六成，构图非常局促），
 * awkward 则是故意构图失败的那一档。
 */
/**
 * framingTolerance 是该机位允许的构图偏移比例。
 *
 * 首轮渲染的教训：把构图误差一律拉满会让特写里的牛脸被挤出画框只剩一半，
 * 那是 bug 级的糟糕而不是原片的味道 —— 真实剧照里特写恰恰是脸怼在正中央。
 * 所以偏移只放给 wide / awkward 这类本来就松散的机位。
 */
/**
 * lookBias 是注视点相对主体头部高度的比例，dist / heightOffset 相对该注视点。
 *
 * 之所以不写死绝对高度：牛来趴地哭时头部会降到地面附近，写死高度的相机会拍到一片空草地。
 * 机位必须跟随主体的实际姿态，而不是假设它永远站着。
 */
/**
 * 特写用广角贴近拍（fov 58 + 极近距离），远景用长一点的焦距（fov 40）。
 * 广角怼脸会把吻部放大、耳朵向后收缩，产生轻微桶形夸张 —— 这正是原片特写的观感，
 * 用 fov 38 拍出来会"太正经"。
 *
 * framingTolerance 整体压得很低：原片构图的最大特点是主体死正中并塞满画框，
 * 没有三分法也没有留白，构图误差放大反而不像。
 */
/**
 * 机位表。yaw 是相机绕主体的水平偏角（弧度），0 为正对主体。
 *
 * 早先所有机位都是 yaw=0 的正对拍摄，整片下来全是证件照，而原片里
 * 斜侧与侧脸构图至少占一半（05-image-84 约 30 度，09-image-88 是两头牛侧脸相对）。
 * 侧脸尤其关键：耳朵、吻部、角的弯曲这些最有辨识度的结构只有在侧面才读得出来。
 * 所以连正面机位也带上一点偏角，彻底的正对只留给刻意的怼脸特写。
 */
const CAMERAS = {
  wide: { dist: 9.0, lookBias: 0.62, heightOffset: 0.5, fov: 40, yaw: 0.22, framingTolerance: 0.5 },
  medium: { dist: 5.4, lookBias: 0.85, heightOffset: 0.1, fov: 42, yaw: 0.3, framingTolerance: 0.2 },
  closeup: { dist: 2.2, lookBias: 1.0, heightOffset: 0.04, fov: 58, yaw: 0.12, framingTolerance: 0.04 },
  three_quarter: { dist: 3.6, lookBias: 1.0, heightOffset: 0.06, fov: 46, yaw: 0.55, framingTolerance: 0.14 },
  // 41 度而不是接近 90 度的正侧：耳朵是朝前的薄片，转过 60 度以后
  // 就只剩一条侧棱，侧脸最有辨识度的那只耳朵反而看不见了。
  // 原片那张侧脸剧照量下来也就 35 度左右
  profile: { dist: 2.9, lookBias: 1.0, heightOffset: 0.02, fov: 50, yaw: 0.72, framingTolerance: 0.06 },
  low_angle: { dist: 4.6, lookBias: 0.9, heightOffset: -1.5, fov: 46, yaw: 0.34, framingTolerance: 0.25 },
  awkward: { dist: 3.8, lookBias: 0.8, heightOffset: -0.2, fov: 52, yaw: 0.5, framingTolerance: 0.9 },
  top_down: { dist: 6.0, lookBias: 0.5, heightOffset: 5.5, fov: 44, yaw: 0.28, framingTolerance: 0.35 },
};

/**
 * 光强单位换算。
 *
 * Three.js r155 起用物理正确的光照：Lambert BRDF 自带 1/π，所以直接写 intensity=1
 * 实际只有 1/π ≈ 0.32 的效果。实测草地只有目标亮度的 31%，正好是这个因子。
 * 乘上 π 之后，intensity 就回到「1.0 = 正面打到原色」的直觉含义。
 */
const LIGHT_UNIT = Math.PI;

/**
 * 每个场景用哪一档树林密度。
 *
 * 这一层映射不能省，因为原片里"树有多密"完全由场景决定，差别是数量级的：
 *  - `09-image-88-edited.png`（林中对话）背景是密不透风的树墙，一丝天空都不漏；
 *  - `05-image-84.png` / `08-image-87-edited.png`（开阔草原）**一棵近景树都没有**，
 *    地平线上只有一条占画面高度 11.7% 的深绿带。
 *
 * 之前所有场景共用同一圈 26 棵中景树，于是两头都不像：林中镜头空得能看见天，
 * 草原镜头又冒出十几棵孤零零的树。
 */
const FOREST_BY_LOCATION = {
  under_tree: 'forest',
  riverside: 'distant',
  grassland: 'distant',
  grassland_dusk: 'distant',
  grassland_night: 'distant',
};

/**
 * 成片的标准布光。三视图工具也调这个函数，否则「三视图上看着对」不等于「成片里看着对」。
 *
 * 方向光从镜头方向打，让脸上几乎没有明暗过渡 —— 剧照里的光就是这么平。
 *
 * 强度固定，与环境光相加正好约 1.0。这个上限是硬约束而非审美选择：
 * 金黄 #E0A03A 的 R 通道已经 224，总光照 1.22 会把它推到 273 并被 clamp 到 255，
 * 而 G、B 还在涨，颜色就朝白偏移、丢掉饱和度。正面打到原色即可，层次交给背光面。
 */
export function addStandardLights(scene, jankParams) {
  scene.add(new THREE.AmbientLight(0xffffff, jankParams.ambientIntensity * LIGHT_UNIT));
  const key = new THREE.DirectionalLight(0xfff6ea, 0.34 * LIGHT_UNIT);
  // 抬高光源：贴着镜头平打时地面的 NdotL 只有 0.48，草地会明显发暗
  key.position.set(1.5, 7, 7);
  key.castShadow = jankParams.shadows;
  scene.add(key);
  return key;
}

function quantize(t) {
  // 动作阶梯化。原片那种"卡成 PPT"的观感主要来自动作没有补间，
  // 而不是单纯帧率低，所以必须在动作层量化时间，而非只调 fps。
  if (!jank.stepAnimation) return t;
  const steps = Math.max(2, jank.animationSteps);
  return Math.floor(t * steps) / steps;
}

/**
 * 地面几何体：一块带**横向明暗带**的大平面。
 *
 * 原片草地不是均匀一片，是一条条与地平线平行的明暗带
 * （`10-ZALORA-HK-7.png` 上量：近景 #3F5C07~#446706 之间来回摆，
 * 相邻两条带子的绿通道差得到一成半）。均匀的草地在中远景会退化成一块塑料布，
 * 而这层带子正是让人读出"地是平铺着延伸出去"的东西。
 *
 * 为什么不画进 groundTexture：那张图要铺 18×18 遍才能让近景看得出草叶，
 * 画在里面的带子会跟着重复 18 次，变成一指宽的细横纹。
 * 明暗带的尺度（十几个单位）比贴图一格大一个数量级，只能落在几何体上。
 *
 * 段数只给 y 方向。x 方向的带子是不存在的 —— 带子平行于地平线，
 * 沿 x 是常量，给了段数只是白白多出几千个顶点。
 */
function buildGroundGeometry() {
  const geo = new THREE.PlaneGeometry(220, 220, 1, 110);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    // 旋转 -90° 之后局部 +y 就是世界 -z，所以沿局部 y 取值等于沿进深取值
    const w = pos.getY(i);
    // 三个不同波长叠加。单一正弦是规则的斑马线，一眼就是程序生成的；
    // 波长比取无理数附近的值，几十个单位内不会重复出同一个图案
    const k =
      1 +
      0.22 * Math.sin(w * 0.41 + 1.7) +
      0.14 * Math.sin(w * 0.19 + 0.4) +
      0.09 * Math.sin(w * 0.83 + 2.9);
    colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function groundMaterial(hex, jankParams) {
  const mat = modulatedMaterial(hex, groundTexture(), jankParams.flatShading);
  mat.vertexColors = true;
  return mat;
}

/**
 * 建一个只有环境的场景：天空球、雾、地面、远山、岩石、水。
 *
 * 成片和三视图 / 剧照复刻工具都调这一个函数。环境是逐帧都在画面里的东西，
 * 如果验证工具用的是另一套简化环境，那"在工具里看着对"就说明不了成片里对。
 */
export function buildEnvironment(location, jankParams) {
  const preset = LOCATION_PRESETS[location] ?? LOCATION_PRESETS.grassland;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(preset.sky);

  // 天空球：给天空一层上深下浅的竖向渐变。
  // 纯色天空会让远山像贴在色纸上，渐变一加远景才退得进去。
  // 关掉雾影响并画在最里层，否则它会被雾整体洗成一片白。
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(300, 24, 12),
    new THREE.MeshBasicMaterial({
      map: skyTexture(preset.sky, preset.skyHorizon ?? preset.sky),
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
  dome.renderOrder = -1;
  scene.add(dome);

  // 浓雾是原片的招牌观感，也是廉价 3D 用来遮丑的常规手法
  const near = preset.fogNear / Math.max(0.2, jankParams.fogStrength);
  const far = preset.fogFar / Math.max(0.2, jankParams.fogStrength);
  scene.fog = new THREE.Fog(preset.fog, near, far);

  const ground = new THREE.Mesh(buildGroundGeometry(), groundMaterial(preset.ground, jankParams));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = jankParams.shadows;
  scene.add(ground);

  scene.add(buildHills(jankParams));
  scene.add(buildForest(jankParams, FOREST_BY_LOCATION[location] ?? 'distant'));
  // 米黄岩石带只属于河边。它是照着 `05-image-84.png` 右侧那片河岸露头做的，
  // 摆进草原镜头就成了草地上几块没来由的沙色圆饼 —— `10-ZALORA-HK-7.png` 的草地上
  // 一块米黄都没有，只有灰岩石和小白石
  if (location === 'riverside') scene.add(buildRockBand(jankParams), buildWater(jankParams));
  // 小白石头是草地本身的地貌，跟机位无关，所以留在场景层。
  // 大岩石不一样，它是**某一张原片的构图**，已经挪到 props 里由配方摆
  if (location.startsWith('grassland')) scene.add(buildPebbles(jankParams));

  addStandardLights(scene, jankParams);
  return scene;
}

function buildShot(shot) {
  const scene = buildEnvironment(shot.location, jank);

  const camCfg = CAMERAS[shot.camera] ?? CAMERAS.medium;
  const camera = new THREE.PerspectiveCamera(camCfg.fov, timeline.width / timeline.height, 0.1, 400);

  const characters = new Map();
  for (const placement of shot.characters) {
    const c = buildCharacter(placement.id, jank);
    c.root.position.set(placement.x, 0, placement.z);
    c.root.rotation.y = placement.facing;
    c.placement = placement;
    c.baseY = 0;
    scene.add(c.root);
    characters.set(placement.id, c);
  }

  const props = [];
  const rng = createRng(shot.id.length * 977 + 13);
  for (const [i, p] of shot.props.entries()) {
    let mesh;
    if (p.type === 'tree') mesh = buildTree(jank, i * 7 + 3);
    else if (p.type === 'stone') mesh = buildStone(jank, { circuit: Boolean(p.circuit), seed: i * 5 + 5 });
    else if (p.type === 'grass_tuft') mesh = buildGrassTuft(jank, i * 3 + 9);
    else if (p.type === 'milk_bucket') mesh = buildBasket(jank);
    else if (p.type === 'flower') mesh = buildGrassTuft(jank, i * 13 + 1);
    else if (p.type === 'boulder') mesh = buildBoulder(jank, i * 11 + 53);
    else continue;

    mesh.position.set(p.x, 0, p.z);
    const base = p.scale ?? 1;
    mesh.scale.setScalar(base);
    props.push({ mesh, spec: p, base });
    scene.add(mesh);
  }

  // 地面草丛点缀，位置由镜头 id 派生以保证同一镜头每次一致
  for (let i = 0; i < 10; i++) {
    const tuft = buildGrassTuft(jank, 100 + i);
    tuft.position.set((rng() - 0.5) * 26, 0, -2 - rng() * 18);
    scene.add(tuft);
  }

  return { scene, camera, camCfg, characters, props };
}

/** 说话时头部僵硬地小幅点动。原片角色说话嘴基本不动，靠头晃暗示 */
function applyTalking(c, talking, tShot) {
  if (!talking) return;
  const wob = Math.sin(quantize(tShot) * Math.PI * 2 * 6) * 0.055;
  c.head.rotation.x = wob;
  c.head.position.x = wob * 0.12;
}

function applyAction(c, action, tRaw) {
  const t = quantize(tRaw);
  const { root, body, head, limbs, tears } = c;
  root.position.y = 0;
  body.rotation.set(0, 0, 0);
  head.rotation.set(0, 0, 0);
  head.position.x = 0;
  for (const tear of tears) tear.visible = false;

  const swing = (phase) => Math.sin(t * Math.PI * 2 * 2 + phase);

  switch (action) {
    case 'walk': {
      // 关节只做刚体旋转、不做形变，走路周期短，看上去僵硬
      limbs.legs.forEach((leg, i) => {
        leg.rotation.x = swing(i * Math.PI) * 0.55;
      });
      limbs.arms.forEach((arm, i) => {
        arm.rotation.x = swing(i * Math.PI + Math.PI) * 0.35;
      });
      root.position.y = Math.abs(Math.sin(t * Math.PI * 4)) * 0.06;
      root.position.z = c.placement.z + t * 2.2;
      break;
    }
    case 'trip': {
      // 前半段正常走，突然前倾摔倒，没有任何缓冲动画
      if (t < 0.45) {
        limbs.legs.forEach((leg, i) => {
          leg.rotation.x = swing(i * Math.PI) * 0.55;
        });
        root.position.z = c.placement.z + t * 1.8;
      } else {
        const f = Math.min(1, (t - 0.45) / 0.2);
        body.rotation.x = f * 1.45;
        root.position.y = -f * 0.55;
        root.position.z = c.placement.z + 0.45 * 1.8;
      }
      break;
    }
    case 'cry_stand': {
      // 站着哭。真实剧照 scene_21 里牛来是站着捧石头掉泪的，不是趴着，
      // 而且站姿才能同时露出脸、泪痕和手上那块「绊倒体」。
      head.rotation.x = 0.16;
      root.position.y = Math.abs(Math.sin(t * Math.PI * 2 * 4)) * 0.03;
      body.rotation.z = Math.sin(t * Math.PI * 2 * 4) * 0.035;
      for (const tear of tears) tear.visible = true;
      break;
    }
    case 'lie_cry': {
      // 身体前倾趴下，但头要反向抬起来 —— 不抬头会把脸埋进地里，
      // 只剩一个背部弧面，观众既看不到表情也看不到蓝色泪痕。
      body.rotation.x = 0.72;
      head.rotation.x = -0.58;
      root.position.y = -0.12;
      // 抖动幅度大但节奏机械，看起来像在原地弹跳而不是哭
      root.position.x = c.placement.x + Math.sin(t * Math.PI * 2 * 5) * 0.04;
      for (const tear of tears) tear.visible = true;
      break;
    }
    case 'approach': {
      limbs.legs.forEach((leg, i) => {
        leg.rotation.x = swing(i * Math.PI) * 0.5;
      });
      root.position.z = c.placement.z + t * 3.4;
      break;
    }
    case 'fly': {
      // 慢动作升空，双臂平举 —— 原片"中国牛会飞"的经典姿态
      root.position.y = t * 2.6;
      body.rotation.x = -0.18;
      limbs.arms.forEach((arm, i) => {
        arm.rotation.z = (i === 0 ? 1 : -1) * 1.42;
      });
      break;
    }
    case 'drink': {
      head.rotation.x = 0.85;
      root.position.y = -0.05;
      break;
    }
    case 'shake_head': {
      head.rotation.y = Math.sin(t * Math.PI * 2 * 3) * 0.42;
      break;
    }
    case 'jump': {
      const h = Math.sin(Math.min(1, t) * Math.PI);
      root.position.y = h * 1.5;
      root.position.z = c.placement.z + t * 2.6;
      limbs.legs.forEach((leg) => {
        leg.rotation.x = -h * 0.7;
      });
      break;
    }
    case 'stare':
      break;
    case 'idle':
    default:
      // 原片的待机几乎是静止的，只有极轻微的呼吸
      root.position.y = Math.sin(t * Math.PI * 2) * 0.012;
      break;
  }
}

const tmpVec = new THREE.Vector3();
const tmpBox = new THREE.Box3();

function placeCamera(shot, ctx) {
  const { camera, camCfg } = ctx;

  // 取全部角色头部的包围盒，而不是只盯第一个角色。
  // 只盯主体会让双人对话镜头把另一个角色挤出画框 —— 对话戏是这个片子的主体，不能丢人。
  tmpBox.makeEmpty();
  let headY = 1.9;
  let count = 0;
  for (const c of ctx.characters.values()) {
    c.head.getWorldPosition(tmpVec);
    tmpBox.expandByPoint(tmpVec);
    headY = count === 0 ? tmpVec.y : Math.max(headY, tmpVec.y);
    count++;
  }
  const fx = count ? (tmpBox.min.x + tmpBox.max.x) / 2 : 0;
  const fz = count ? tmpBox.max.z : 0;
  // 角色分得越开就退得越远，保证都进画。
  // 系数刻意不做到"完全装得下"：原片的对话镜头很近，边上的角色常被裁掉一条胳膊，
  // 补偿给足了整片就会退成一排小人站在草原中间
  const spread = count > 1 ? tmpBox.max.x - tmpBox.min.x : 0;
  const dist = camCfg.dist + spread * 0.55;
  const lookY = Math.max(0.35, headY * camCfg.lookBias);

  // 构图失误只在该机位能承受的范围内施加，避免把主体挤出画框
  const err = jank.framingErrorStrength * (camCfg.framingTolerance ?? 0.5);
  const rng = createRng(shot.id.length * 31 + 7);
  const offX = (rng() - 0.5) * 1.1 * err;
  const offY = (rng() - 0.5) * 0.32 * err;

  // 偏角左右交替，避免整片的侧脸都朝同一边；
  // 多人镜头收窄偏角，否则近端角色会把远端那个挡掉，对话戏就废了
  const yawSign = rng() < 0.5 ? -1 : 1;
  const yaw = (camCfg.yaw ?? 0) * yawSign * (count > 1 ? 0.55 : 1);

  camera.position.set(fx + Math.sin(yaw) * dist + offX, lookY + camCfg.heightOffset + offY, fz + Math.cos(yaw) * dist);
  camera.lookAt(fx + offX * 0.5, lookY, fz);
  if (shot.camera === 'awkward') camera.rotation.z = (rng() - 0.5) * 0.04 * err;
}

export function init(tl, jankParams) {
  timeline = tl;
  jank = jankParams;

  const canvas = document.getElementById('stage');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(timeline.width, timeline.height, false);
  renderer.shadowMap.enabled = jank.shadows;

  subtitleEl = document.getElementById('subtitle');
  subtitleEl.style.fontFamily = SUBTITLE.fontFamily;
  subtitleEl.style.fontSize = `${Math.round(timeline.height * SUBTITLE.fontSizeRatio)}px`;
  subtitleEl.style.bottom = `${Math.round(timeline.height * SUBTITLE.bottomRatio)}px`;
  subtitleEl.style.color = SUBTITLE.color;
  subtitleEl.style.textShadow = SUBTITLE.textShadow;
  subtitleEl.style.letterSpacing = SUBTITLE.letterSpacing;
  subtitleEl.style.fontWeight = String(SUBTITLE.weight);

  for (const shot of timeline.shots) built.set(shot.id, buildShot(shot));
  return { shots: built.size };
}

/** 渲染 ms 时刻的画面。同步完成，不依赖 requestAnimationFrame，保证逐帧截图可重复。 */
export function renderAt(ms) {
  const shot = timeline.shots.find((s) => ms >= s.startMs && ms < s.endMs) ?? timeline.shots.at(-1);
  const ctx = built.get(shot.id);
  const tShot = Math.min(1, Math.max(0, (ms - shot.startMs) / Math.max(1, shot.durationMs)));

  const line = timeline.lines.find((l) => ms >= l.startMs && ms < l.endMs) ?? null;

  for (const [id, c] of ctx.characters) {
    applyAction(c, c.placement.action, tShot);
    applyTalking(c, Boolean(line) && line.speaker === id, tShot);
  }

  // 姿态改完必须立刻刷新世界矩阵：机位与手持道具都要读角色的世界坐标，
  // 而 Three.js 默认只在 render 时更新，不刷会拿到上一帧的位置。
  ctx.scene.updateMatrixWorld(true);

  for (const p of ctx.props) {
    if (p.spec.scaleDrift) {
      // 道具尺寸不守恒，还原牛妈妈背上那个越走越小的筐
      const [from, to] = p.spec.scaleDrift;
      p.mesh.scale.setScalar(p.base * (from + (to - from) * quantize(tShot)));
    }
    if (p.spec.heldBy) {
      // 捧在手里：贴到持有者双手之间的高度，跟着姿态一起动
      const holder = ctx.characters.get(p.spec.heldBy);
      const hand = holder?.limbs.arms[0];
      if (hand) {
        // 捧在胸前而不是垂在身侧，特写构图里才看得见
        hand.getWorldPosition(tmpVec);
        p.mesh.position.set(holder.root.position.x, tmpVec.y - 0.08, tmpVec.z + 0.52);
      }
    }
  }

  placeCamera(shot, ctx);
  renderer.render(ctx.scene, ctx.camera);

  const shown = line ? line.displayText ?? line.text : '';
  subtitleEl.textContent = shown;
  return { shotId: shot.id, subtitle: shown };
}

window.NIULAI = { init, renderAt };
