import * as THREE from 'three';
import { COLORS } from './palette.js';
import {
  barkTexture,
  circuitTexture,
  createRng,
  foliageTexture,
  modulatedMaterial,
  mottleTexture,
  waterTexture,
} from './textures.js';

function lambert(opts) {
  return new THREE.MeshLambertMaterial(opts);
}

/** 按 sRGB 字节整体缩放一个 hex 色。用来从 palette 的基色派生亮/暗一档的同色系变体 */
function scaleHex(hex, k) {
  const ch = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((v) => Math.min(255, Math.round(v * k)));
  return (ch[0] << 16) | (ch[1] << 8) | ch[2];
}

const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();

/**
 * 树。原片的树极具辨识度（`research/zalora/10-ZALORA-HK-7.png` 里那几棵近景树看得最全）：
 * 一根灰杆在中部分成两三根**近乎水平横伸**的粗枝，枝上和主干顶端挂着一串独立的蛋形叶团，
 * 整棵树的轮廓是**下宽上尖的塔**，不是一颗圆球。
 *
 * 量出来的比例（都在 `10-ZALORA-HK-7.png` 左侧那棵近景树上量的，树高约 400px）：
 *  - 叶球直径 ≈ 树高的 14%（约 55px）
 *  - 树冠底部半径 ≈ 树高的 30%，到顶端收到不足 10% —— 这就是"塔"
 *  - 主干直径 ≈ 树高的 5%（约 20px），比之前做的粗一档
 *
 * **叶球之间必须留得出缝**。原片的读法是"能从缝里看穿到背后的天空和远山"，
 * 一棵树十几二十个球撒在一个圆盘上，无论单球做得多准，合起来都是一团连续的绿噪点。
 * 所以球数砍到十来个、并且沿高度串成一条塔轴 —— 塔形的侧影自带上疏下密的缝，
 * 而圆盘形的侧影只有一圈外轮廓。
 */
export function buildTree(jank, seed = 3) {
  const rnd = createRng(seed);
  const seg = jank.geometrySegments;
  const root = new THREE.Group();

  // 树高按角色标定。`09-image-88-edited.png` 里紧挨着牛的那几棵树，叶球直径
  // 和牛头宽（约 0.7 个单位）差不多，而叶球直径是树高的 14%，反推树高约 7 个单位 ——
  // 也就是说树应该比牛高出一倍多。之前 trunkH 只有 3.4~4.6，成片里的树跟牛差不多高，
  // 于是"树下"的镜头看着像站在灌木旁边，完全没有原片那种被树罩住的压迫感
  const trunkH = 5.0 + rnd() * 1.8;
  // 贴图按 seed 取四种之一：每棵树一张 512 的树皮图，光生成就要几十毫秒，
  // 而一个镜头里的树在画面上根本分不出是不是同一张皮
  const trunkMat = modulatedMaterial(COLORS.treeTrunk, barkTexture(13 + (seed % 4)), jank.flatShading);
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.22, trunkH, Math.max(6, Math.round(seg / 2))),
    trunkMat,
  );
  trunk.position.y = trunkH / 2;
  root.add(trunk);

  // 叶球走彩色贴图：树冠的关键不是明暗而是"亮处偏黄、暗处近黑"的色相跨度，
  // 灰度调制只能把 treeLeaf 这个深绿整体调亮调暗，出不来叶面被晒透的黄绿。
  const leafMat = lambert({
    map: foliageTexture(COLORS.treeLeaf, 5 + (seed % 4)),
    color: 0xffffff,
    flatShading: jank.flatShading,
  });

  // 树高（含冠）约为 trunkH 的 1.3 倍，叶球和树冠都按它折算
  const treeH = trunkH * 1.3;
  const ballR = treeH * 0.07;
  // 冠底半径给到树高的 0.38。之前是 0.3 且再乘一个均值 0.8 的抖动，实际只有 0.25，
  // 渲出来是一根长杆顶着一小簇球的棒棒糖 —— 而原片那棵近景树的冠宽有树高的四分之三，
  // 冠底几乎和树一样宽。冠窄了，"离散叶球"这件事就只能在顶上那一小块里发生，
  // 画面上读到的还是一根杆
  const crownR = treeH * 0.38;

  const addLeaf = (x, y, z, k = 1) => {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(ballR * k * (0.85 + rnd() * 0.35), seg, seg), leafMat);
    // 竖蛋而不是横饼：原片每颗叶球都明显比宽度高一截
    leaf.scale.set(1, 1.18 + rnd() * 0.24, 0.94);
    leaf.position.set(x, y, z);
    leaf.rotation.y = rnd() * Math.PI;
    root.add(leaf);
  };

  // 主分叉。原片近景树最好认的一笔：主干在四成高处岔出 2~3 根几乎横着伸出去的粗枝，
  // 枝末端各挑一个叶球。之前的枝是每颗叶球各配一根短棍、全埋在冠里，
  // 于是树冠底下只剩一根光溜溜的直杆，硬邦邦像天线
  const forkCount = 2 + Math.floor(rnd() * 2);
  const forkBase = rnd() * Math.PI * 2;
  for (let i = 0; i < forkCount; i++) {
    const a = forkBase + (i / forkCount) * Math.PI * 2 + (rnd() - 0.5) * 0.8;
    const len = trunkH * (0.42 + rnd() * 0.3);
    // 与竖直方向夹角 57~75 度，也就是近乎水平。给到 45 度以下就成了普通的分叉树，
    // 原片那种"横着伸出去老远"的观感全靠这个角度
    const tilt = 1.0 + rnd() * 0.31;
    // 岔口要落在冠底以上（冠底在 0.46）。压到 0.38 那一版在 two-cows 里出过事故：
    // 那棵树离镜头只有八个单位，两根光溜溜的横枝在冠下横贯整个画面，
    // 活像一副球门架。枝必须有叶球骑在上面才读得成枝
    const y0 = trunkH * (0.5 + rnd() * 0.22);
    _dir.set(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt));
    const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.1, len, 6), trunkMat);
    limb.quaternion.setFromUnitVectors(_up, _dir);
    limb.position.copy(_dir).multiplyScalar(len * 0.5);
    limb.position.y += y0;
    root.add(limb);
    // 枝上骑一个、枝头挑一个。枝头那颗比冠上的稍大：它是这棵树最外侧的鼓包，
    // 撑着整个横向轮廓
    const mid = 0.55 + rnd() * 0.2;
    addLeaf(_dir.x * len * mid, y0 + _dir.y * len * mid, _dir.z * len * mid, 0.9);
    addLeaf(_dir.x * len, y0 + _dir.y * len, _dir.z * len, 1.15);
  }

  // 塔形冠。t=0 在冠底、t=1 在冠尖，半径按 (1-t) 收，落点绕塔轴走黄金角。
  // 半径收得比线性快一点（指数 0.7），塔尖才不会是一根细钉子
  const count = 13 + Math.floor(rnd() * 5);
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0;
    const a = i * 2.399963 + rnd() * 0.7;
    const r = crownR * Math.pow(1 - t, 0.7) * (0.5 + rnd() * 0.7);
    const y = trunkH * (0.46 + 0.8 * t) + (rnd() - 0.5) * ballR * 0.8;
    addLeaf(Math.cos(a) * r, y, Math.sin(a) * r, 1 - t * 0.22);
  }
  return root;
}

/**
 * 树林的分层配方。每层是一圈树，`near`/`far` 是这一圈的距离区间。
 *
 * 为什么要分层而不是一圈了事：`09-image-88-edited.png` 的背景是**从画面顶端一直糊到草地**
 * 的一整片深绿，中间没有一丝天空。单一距离的树圈做不到这一点 ——
 * 树冠在某个距离上只覆盖一条固定的仰角带（比如 26 个单位外的 6 米树冠只占 9°~18°），
 * 带子上下都会漏。近圈的树冠仰角高、能顶到画框上沿，远圈的树冠仰角低、能压到地平线，
 * 两者叠起来才是密不透风的墙。
 *
 * `balls` 随距离递减：远圈一棵树在画面上只有十几个像素宽，叶球给到 6 个就已经糊成一团。
 */
const FOREST_PROFILES = {
  /**
   * 林中（under_tree）。依据 `09-image-88-edited.png`：树墙密不透风，
   * 近处有几根几乎贴着角色的细树干，`03-image-82.png` 更是整幅都是挤在一起的树。
   *
   * `wall` 是这里的关键。光靠堆树棵数填不满画面，这一点算一下就清楚：
   * 半径 10 处一棵树的树冠只有五个单位宽，撑开 62° 的水平视野需要三棵才勉强并排，
   * 想做到不透光得两三倍，而整圈 360° 就要一百多棵近景树 ——
   * 那已经不是林子而是把角色埋进灌木堆。真实做法在原片里就摆着：
   * 09 的背景其实是一整面**比树冠亮一档的叶片墙**，前面才是几棵近乎剪影的树。
   * 所以这里也用一面贴叶片图的圆筒兜住所有缝隙，树只负责剪影和层次。
   */
  forest: {
    wall: { radius: 32, height: 26 },
    rings: [
      { count: 9, near: 6, far: 11, h: [6, 9], balls: 12, crown: 0.3, y: [0.5, 1.1] },
      { count: 13, near: 11, far: 20, h: [6, 9.5], balls: 10, crown: 0.28, y: [0.42, 1.08] },
      { count: 16, near: 20, far: 31, h: [6, 10], balls: 8, crown: 0.26, y: [0.3, 1.05] },
    ],
  },
  /**
   * 开阔场景（`05-image-84.png` / `08-image-87-edited.png` / `10-ZALORA-HK-7.png`）。
   * 这几张图里**没有一棵近景环形树**，
   * 地平线上只有一条很低的深绿带：在 05 上量，那条带子只占画面高度的 11.7%，
   * 换成 fov 40 就是 4.7° 的仰角，对应七八米高的树站在四十个单位以外。
   *
   * 上一版把这圈树放在 17~26 个单位、只放 26 棵，于是草原镜头里冒出十几棵孤零零的
   * 中景树，既不像 05 那条连续的带子，又把空旷感破坏掉了 —— 那是"想加密树林"
   * 却加错了距离的典型：树的数量不够连成带，位置又近得成了主体。
   *
   * 原先 riverside 单独有一档 `grove`（12 棵树放在 9~15 个单位），是照着
   * `10-ZALORA-HK-7.png` 配的。后来把那张图的复刻改成了 grassland + 手摆近景树，
   * grove 就只剩 adult-side 在用，而 adult-side 的原片 05 恰恰是**最空旷**的一张 ——
   * 一圈九个单位外的大树把那头牛围在了林子里。既然两处要的都是"地平线上一条低带"，
   * 就不该留两份参数各调各的。
   *
   * 这一条一般化：**同一档参数被两张要求相反的剧照共用时，先怀疑的是场景映射，
   * 不是参数值**。在参数上折中，两张都不像。
   */
  // 远景这一档要的是**一条连续的圆头矮带**，不是一排看得出个数的树。
  // 上一版 60 棵、树高 6~9.5、冠只有 0.24 —— 换成塔形冠之后每棵都成了
  // 一根细杆顶着两三个球，地平线上是一排电线杆，而原片 05 那条带子是滚圆的一溜。
  // 所以反着调：树矮一档、冠宽一档、棵数加一半。塔形在四十个单位以外读不出来，
  // 那个距离上一棵树只有十几个像素宽，能读出来的只有整条带子的上缘轮廓
  distant: {
    wall: null,
    rings: [
      { count: 96, near: 38, far: 58, h: [4.6, 7], balls: 9, crown: 0.36, y: [0.34, 1.0] },
      { count: 64, near: 58, far: 84, h: [5, 8], balls: 7, crown: 0.32, y: [0.28, 1.0] },
    ],
  },
};

const _m4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();

/**
 * 远景树林。
 *
 * 原片的背景是一整片密集树林（`09-image-88-edited.png` 最极端，一丝天空都不漏），
 * 我们原先只有 26 棵稀疏的远景树，剩下全是空天空和空草地 ——
 * 这一条比树本身的纹理更影响"像不像"。
 *
 * 做法上唯一的关键是 **InstancedMesh**：一百多棵树、上千个叶球，
 * 如果每个球都是一个 Mesh，光是遍历场景图和提交 draw call 就够把逐帧渲染拖慢一倍。
 * 树干和叶球各自共用一份几何体与材质，整片林子只有 2 个 draw call，
 * 于是"树的棵数"几乎不再是性能变量，可以放心堆到密不透风。
 *
 * 代价是整片林子只有一张树皮图和一张叶片图。这在画面上看不出来：
 * 十几个单位以外的树，纹理已经被 mipmap 平均掉了，靠的是每个实例各自的
 * 随机朝向和缩放来打散重复感。
 */
export function buildForest(jank, profile = 'distant', seed = 41) {
  const { rings, wall } = FOREST_PROFILES[profile] ?? FOREST_PROFILES.distant;
  const rnd = createRng(seed);
  const root = new THREE.Group();

  const trunkMat = modulatedMaterial(COLORS.treeTrunk, barkTexture(17), jank.flatShading);
  const leafMat = lambert({
    map: foliageTexture(COLORS.treeLeaf, 9),
    color: 0xffffff,
    flatShading: jank.flatShading,
  });

  if (wall) {
    // 叶片墙：一只贴着叶片图、只渲内壁的圆筒。
    //
    // 高度必须**始终超出画框上沿**，否则会露出一条笔直的水平边，一眼就是布景。
    // 26 个单位配 32 的半径，相当于相机（约 y=2.5）向上 34°，
    // 而片子里最广的机位竖直半视场也只有 22°，留得住。
    //
    // 墙要比树冠**亮一档**，这是整面墙能不能读成"背景"的关键。
    // 第一版直接用 COLORS.treeLeaf 画墙，结果前面那几棵树的叶球和墙一个颜色一个纹理，
    // 整片背景糊成一块，画面上只剩一排浅灰树干在动 —— 看着像"一排电线杆插在绿幕前"。
    // 在 `09-image-88-edited.png` 上量：近景树冠 #1E3819、背后那面墙 #2C5731，
    // 墙亮 1.5 倍左右。所以这里按 1.5 提亮，前后层次才拉得开。
    //
    // 用 seed 33 单独取一张叶片图而不是复用树的那张：foliageTexture 按
    // (颜色, seed) 缓存并在内部设好了 repeat，直接改共享实例的 repeat 会把所有树的叶球一起改掉。
    // 按字节乘而不是走 THREE.Color：Color 会把 hex 当 sRGB 解码成线性值，
    // 在线性空间乘 1.5 折回 sRGB 只剩 1.2 倍，而 1.5 这个数是在原片的 sRGB 像素上量的。
    // foliageTexture 内部也是直接拆字节比对的，两边保持同一个空间
    const leafWall = foliageTexture(scaleHex(COLORS.treeLeaf, 1.5), 33);
    // 圆筒周长 200 个单位、高 26，等比贴图会把叶片横向拉长八倍。
    // 按 (26, 5) 铺，一格贴图约 7.7 × 5.2 个单位，叶片尺度和树冠上的对得上
    leafWall.repeat.set(26, 5);
    const shell = new THREE.Mesh(
      new THREE.CylinderGeometry(wall.radius, wall.radius, wall.height, 40, 1, true),
      lambert({ map: leafWall, color: 0xffffff, side: THREE.BackSide, flatShading: jank.flatShading }),
    );
    shell.position.y = wall.height / 2 - 1.5;
    root.add(shell);
  }

  // 段数写死在 10 而不是跟 jank.geometrySegments：这些树最近的也在 7 个单位以外，
  // 球面棱数从 10 提到 28 在画面上完全看不出差别，而实例数上千，
  // 段数是总三角形数里的平方项 —— 这里是唯一一处值得为性能牺牲统一性的地方
  const seg = 10;
  // 几何体做成单位尺寸（高 1、半径 1），实际粗细高矮全靠实例矩阵缩放，
  // 这样一百多棵不同高矮的树仍然只需要一份几何体
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 1, 6);
  trunkGeo.translate(0, 0.5, 0);
  const leafGeo = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.8));

  const trunkCount = rings.reduce((n, r) => n + r.count, 0);
  const leafCount = rings.reduce((n, r) => n + r.count * r.balls, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trunkCount);
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);

  let ti = 0;
  let li = 0;
  for (const ring of rings) {
    for (let i = 0; i < ring.count; i++) {
      // 黄金角推进而不是等分整圈：等分会在中远景连成一道等间距的栅栏，
      // 而原片（`03-image-82.png`）的林子疏密极不均匀，有的地方挤成一堆、有的地方漏出草地
      const a = i * 2.399963 + rnd() * 0.42;
      const dist = ring.near + (ring.far - ring.near) * rnd();
      const h = ring.h[0] + (ring.h[1] - ring.h[0]) * rnd();
      const cx = Math.cos(a) * dist;
      const cz = Math.sin(a) * dist;

      // 树干：细而高。粗细随树高走，否则远处的高树看着像电线杆。
      // 系数一路从 0.13 降到 0.095 再到 0.055。前两版都是靠"看着还是太粗"往下调的，
      // 这一版有数：`09-image-88-edited.png` 里那根树干在 819px 宽的原片上占 10px、
      // 高 224px，按 fov 38 反算是 12 米外**直径 0.18 米**。
      // 0.095 配几何体底半径 0.26、树高 7.5，算出来是 0.37 米，正好粗了一倍 ——
      // 目测"粗了一点"的时候，实际往往粗了一倍
      _pos.set(cx, 0, cz);
      _scale.set(h * 0.055, h, h * 0.055);
      _euler.set(0, rnd() * Math.PI, (rnd() - 0.5) * 0.06);
      trunks.setMatrixAt(ti++, _m4.compose(_pos, _quat.setFromEuler(_euler), _scale));

      const crownR = h * ring.crown;
      const ballR = h * 0.07;
      const [y0, y1] = ring.y;
      for (let k = 0; k < ring.balls; k++) {
        // 塔形冠，和近景树 buildTree 保持同一个形状语言。
        // 之前叶球是在 y0~y1 的圆柱体积里随机撒，撒出来是一颗**圆球**：
        // 一圈树的圆球彼此一挨，侧影就连成了一堵连续的绿墙，谁都读不出单棵树。
        // 塔形的侧影自带上疏下密的缝，同样的棵数下才看得穿到天空
        const t = ring.balls > 1 ? k / (ring.balls - 1) : 0;
        const ba = k * 2.399963 + rnd() * 0.5;
        const br = crownR * Math.pow(1 - t, 0.7) * (0.4 + rnd() * 0.8);
        const r = ballR * (1 - t * 0.25) * (0.85 + rnd() * 0.4);
        // 越远的圈叶球压得越低（y0 更小）：远树的树冠在画面上贴着地平线，
        // 只让它们挂在树顶会在树冠和草地之间留出一条亮绿的空档，
        // 而 09 里树墙是直接落到草地上的
        _pos.set(cx + Math.cos(ba) * br, h * (y0 + (y1 - y0) * t), cz + Math.sin(ba) * br);
        // 竖蛋形，和近景树保持同一个形状语言
        _scale.set(r, r * (1.2 + rnd() * 0.22), r * 0.94);
        _euler.set(0, rnd() * Math.PI * 2, 0);
        leaves.setMatrixAt(li++, _m4.compose(_pos, _quat.setFromEuler(_euler), _scale));
      }
    }
  }
  trunks.instanceMatrix.needsUpdate = true;
  leaves.instanceMatrix.needsUpdate = true;
  // 不算实例矩阵的话，包围球只有单位几何体那么大，整片林子会在相机稍一转就被整体剔除
  trunks.computeBoundingSphere();
  leaves.computeBoundingSphere();
  root.add(trunks, leaves);
  return root;
}

/** 石头。circuit 为真时贴电路板纹理 —— 那就是把牛来绊倒的那块「绊倒体」 */
export function buildStone(jank, { circuit = false, seed = 5 } = {}) {
  const seg = jank.geometrySegments;
  const material = circuit
    ? lambert({ map: circuitTexture(seed), color: 0xffffff, flatShading: jank.flatShading })
    : modulatedMaterial(COLORS.stone, mottleTexture(seed, 0.4, [3.2, 1.6]), jank.flatShading);
  const stone = new THREE.Mesh(new THREE.SphereGeometry(0.34, seg, Math.round(seg * 0.7)), material);
  stone.scale.set(1.25, 0.78, 1.0);
  return stone;
}

/**
 * 草丛。
 *
 * 原片草地上散落的草簇（`10-ZALORA-HK-7.png` 左下和牛的右侧最清楚）是
 * **一小把发白的细草尖**，直径不到半个单位、高只有膝盖的一小截，
 * 靠的是比草地亮一档的浅黄绿把它从草地里挑出来。
 *
 * 上一版填的是 #6F8F6A 的蓝绿色、高 0.4~0.8 的宽叶片，在 landscape 复刻里
 * 渲成了牛脚边几丛发青的剑麻 —— 既比原片高一倍，又因为偏蓝而成了画面上唯一的冷色块，
 * 反而最抢眼。两处都要改：颜色跟着草地走并提亮，尺寸砍掉一半。
 */
export function buildGrassTuft(jank, seed = 9) {
  const rnd = createRng(seed);
  const root = new THREE.Group();
  const mat = lambert({ color: 0xb6bd72, side: THREE.DoubleSide, flatShading: jank.flatShading });
  for (let i = 0; i < 9; i++) {
    const h = 0.2 + rnd() * 0.22;
    // 叶片要窄：0.1 宽在近景里是一片纸板，而原片那一把草尖每根都是细线
    const blade = new THREE.Mesh(new THREE.PlaneGeometry(0.035, h), mat);
    blade.position.set((rnd() - 0.5) * 0.22, h / 2, (rnd() - 0.5) * 0.22);
    blade.rotation.y = rnd() * Math.PI;
    // 外倾角给到 0.8：原片那把草是从一个点朝四面散开的，几乎直立的一束看着像刷子
    blade.rotation.z = (rnd() - 0.5) * 0.8;
    root.add(blade);
  }
  return root;
}

/**
 * 远山：斑驳灰绿的**锥形山峰**，前后两层重叠。
 *
 * 早先做的是压扁的半球圆丘，依据是屏摄剧照里那排模糊的绿色隆起。
 * 高清图（`10-ZALORA-HK-7.png`、`07-image-86-edited.png`）里其实是明确的尖顶山峰，
 * 一层近的实色、一层远的被雾洗淡，圆丘完全是另一种地貌。
 */
export function buildHills(jank, seed = 17) {
  const rnd = createRng(seed);
  const root = new THREE.Group();
  // repeat 必须给成非等比。锥体的 UV 是 u 绕周长、v 沿高度，而这些山周长四五十、
  // 高度只有十来个单位，等比贴上去纹理被纵向压扁一个数量级，
  // 渲出来是一片糊掉的横纹 —— 之前山看着"完全没有纹理"就是栽在这里，不是雾洗掉的
  const mat = modulatedMaterial(COLORS.hill, mottleTexture(seed, 0.5, [6, 0.9]), jank.flatShading);
  // 棱数要够：五棱锥在画面上就是一座金字塔，而原片的山是圆润的坡面
  const seg = Math.max(9, jank.geometrySegments);

  // 两层：远层更高更淡（靠雾洗），近层矮一些但轮廓清楚。
  //
  // 距离和底半径各放大 2.6 倍，高度**一点没动** —— 这一版改的是"山有多远"而不是"山有多大"。
  // 判据来自 `adult-side`：那个机位视线水平，地平线正好在画面中线，
  // 画面上的偏移 = 相机高 /(距离 × 2tan(fov/2))。原片山脚在 y=0.535（偏移 0.035）
  // 反解出 88 米，而当时近层只有 34 米，山脚落在 y=0.60 —— 山带因此占了画面高 20%，
  // 原片只有 7.5%，把中间那条最宽的草地整个挤没了。
  //
  // 之前一直以为"山太大"，几次想把 h 调矮。调矮会同时把天际线压下去，
  // 而天际线本来就是对的（原片 0.457 / 复刻 0.432，只差 2.5%）。
  // 山带过宽和山峰过高是两件事：**前者由距离决定，后者才由高度决定**。
  // 推远之后底半径跟着放大才能维持视宽，宽高比从 2.5:1 变成 6.5:1，
  // 一排又宽又缓的圆丘 —— 这正是 05 里那排"馒头"的成因，不需要把锥体换成半球
  for (const layer of [
    { count: 6, dist: 140, distJitter: 50, r: 50, h: 11 },
    { count: 7, dist: 88, distJitter: 36, r: 39, h: 6 },
  ]) {
    for (let i = 0; i < layer.count; i++) {
      const r = layer.r * (0.6 + rnd() * 0.7);
      const h = layer.h * (0.55 + rnd() * 0.8);
      const peak = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat);
      // 底面拉成椭圆并各自转一个角度，山脊线就不会整排一模一样
      peak.scale.set(1 + rnd() * 0.8, 1, 0.7 + rnd() * 0.5);
      // 山脚埋进地平线以下，避免露出锥底那圈生硬的边
      peak.position.y = h / 2 - 1.4;
      const a = -0.5 + (i / layer.count) * Math.PI * 2;
      const dist = layer.dist + rnd() * layer.distJitter;
      peak.position.x = Math.cos(a) * dist;
      peak.position.z = -Math.abs(Math.sin(a)) * dist - layer.dist * 0.35;
      peak.rotation.y = rnd() * Math.PI;
      root.add(peak);
    }
  }
  return root;
}

/**
 * 中景石堆。原片（`05-image-84.png` 右侧，放大后是 `out/probe/rock-05.png`）里
 * 是画面一侧的一小片浅米黄岩石露头，不是横贯整个画面的带子 ——
 * 改成米黄色之后才发现旧的七块一字排开在画面里成了一条沙滩，比灰色版本更抢戏。
 *
 * 这一轮改的是**位置和形状**，颜色没动：
 *
 * 位置。旧位置（x 8~16、z -11~-17）在 adult-side 的机位下算出来偏出画框右缘 5°，
 * 于是原片里明确存在的这块东西在复刻图里根本不出现，等于没做；偶尔擦进画的又是最近的那一块，
 * 在草地上成了一坨突兀的沙色圆饼。往后推到 z -18~-30 之后角宽降到 19°，
 * 稳稳落在画面右侧中景，仰角也正好对上原片那条 60%~72% 的位置。
 *
 * 形状。原片是一片**贴着地面起伏的碎石**，边缘参差，中间还露着草。
 * 所以块数加到 7 但每块更小更扁，并且刻意让它们的落点散开而不是首尾相接。
 */
export function buildRockBand(jank, seed = 29) {
  const rnd = createRng(seed);
  const root = new THREE.Group();
  // 压扁的半球在 v 方向只剩三成高，u 方向却是整圈，所以 repeat 差出四倍
  const mat = modulatedMaterial(COLORS.rockBand, mottleTexture(seed, 0.36, [4, 1]), jank.flatShading);
  for (let i = 0; i < 7; i++) {
    const r = 0.7 + rnd() * 1.1;
    const rock = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2), mat);
    rock.scale.set(1.5, 0.22 + rnd() * 0.14, 1.1);
    rock.position.set(5 + rnd() * 12, -0.1, -18 - rnd() * 12);
    rock.rotation.y = rnd() * Math.PI;
    root.add(rock);
  }
  return root;
}

/**
 * 一块大岩石露头。
 *
 * `10-ZALORA-HK-7.png` 里牛的左后方有一大块**灰紫色的岩石露头**，
 * 高低起伏、表面全是细裂纹，宽度和高度都和一头牛相当，是那张图里除了树以外
 * 唯一的大体块。复刻里没有，于是中景除了草就是草，空得不像同一个地方。
 *
 * 尺寸是从原片反算的，不是随手摆的：岩石顶在画面高度 44% 处、
 * 也就是地平线（41%）**略下方** —— 这一条直接给出了高度上限，
 * 石头必须**矮于相机**（约 2.9），否则顶端会翻到地平线上方去。
 * 目测"这块石头挺大的"很容易做成三四米高，一做高就从背景里跳出来变成主体。
 * 横向按同样的算法折出来约 5.6 个单位宽。
 *
 * 这一块是**道具**不是场景固有物，位置交给配方。原先它跟小石头一起写死在
 * 场景层（x=-4.8, z=-14，照 10 那张的构图定的），结果 `bandaoti` 那个
 * dist=2.4 的特写机位一转，同一块石头正好顶在牛脑袋后面。
 * "某张原片的这个位置有块石头"是构图信息，不是"所有草原都在这儿有块石头"。
 */
export function buildBoulder(jank, seed = 53) {
  const rnd = createRng(seed);
  const root = new THREE.Group();
  const mat = modulatedMaterial(COLORS.boulder, mottleTexture(seed, 0.44, [3, 1.1]), jank.flatShading);
  const seg = Math.max(8, jank.geometrySegments);

  // 一块岩石只用一个球会是个光滑的馒头。原片那块是几团挤在一起、
  // 各自有独立轮廓的鼓包，接缝处压着深影
  for (let i = 0; i < 6; i++) {
    const r = 1.0 + rnd() * 0.9;
    const rock = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7)), mat);
    rock.scale.set(1.35, 0.95 + rnd() * 0.5, 1.05);
    rock.position.set(-2.625 + i * 1.05 + (rnd() - 0.5) * 0.8, r * (0.3 + rnd() * 0.35), (rnd() - 0.5) * 3);
    rock.rotation.y = rnd() * Math.PI;
    rock.rotation.z = (rnd() - 0.5) * 0.35;
    root.add(rock);
  }
  return root;
}

/**
 * 草地上零星躺着的发白小石头。
 *
 * 这个反过来是场景固有的：`10-ZALORA-HK-7.png` 的草地上到处都是，
 * 不属于哪一处构图，换个机位照样应该有。
 *
 * 刻意只撒在中近景：远处几个像素的白点会被雾洗成噪点，看着像脏。
 */
export function buildPebbles(jank, seed = 57) {
  const rnd = createRng(seed);
  const root = new THREE.Group();
  const mat = modulatedMaterial(COLORS.stone, mottleTexture(seed, 0.3, [2, 1]), jank.flatShading);
  const geo = new THREE.SphereGeometry(0.16, 7, 5);
  for (let i = 0; i < 14; i++) {
    const pebble = new THREE.Mesh(geo, mat);
    pebble.scale.set(0.7 + rnd() * 1.1, 0.4 + rnd() * 0.4, 0.7 + rnd() * 0.9);
    // 近端从 -1.5 推到 -4：`niulai-front` 那种 dist 很小的特写里，
    // z=-1.5 的石头就贴在脸边上，一颗直径 0.3 的小石子渲出来占了画面 2%，
    // 而原片 10 里的小石头全在中景。石头本身没做大，是机位把它拉近了
    pebble.position.set((rnd() - 0.5) * 26, 0.02, -4 - rnd() * 14);
    pebble.rotation.y = rnd() * Math.PI;
    root.add(pebble);
  }
  return root;
}

/**
 * 水面：一块平面多边形，边缘是直线，没有反射也没有起伏，
 * 只有极轻的横向条纹（`10-ZALORA-HK-7.png` 右下角那块水）。
 * 早先是灰绿纯色，少了条纹。
 *
 * 进深从 40 砍到 14。原来那块从 z=-36 一路铺到 z=+4，也就是**铺到相机脚下**，
 * 于是 `adult-side` 里地平线以下整个下半画面全是水。
 * 原片 `05-image-84.png` 的分层是 天空 / 远山带 / **宽草地带**(y 0.535~0.70) / 河(y>0.70)：
 * 河只是近景一条带，中间那条草地才是画面里最大的一块。
 * 水一铺满，草地色改成什么都看不见 —— 一度对着被水盖住的位置调 riverside 的地面色，
 * 改完重量纹丝不动，才发现取样框底下根本不是地面。
 *
 * 远边界 z=-12.4 是算出来的不是试出来的：`adult-side` 的机位没有 pitch，
 * 视线水平，于是地平线**正好在画面中线**，画面上任一点离中线的偏移就等于
 * `相机高 / (距离 × 2tan(fov/2))`。原片水的远边界在 y=0.70、偏移 0.20，
 * 反解出 15.4 米，减去相机自身的 3 米进深即得。
 */
export function buildWater(jank) {
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 18.4),
    modulatedMaterial(COLORS.water, waterTexture(), jank.flatShading),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0.02, -3.2);
  return water;
}

/**
 * 木筐/木杯。牛妈妈背上那个筐在原片里一路越走越小最后变成杯子，是著名穿模，
 * 这里把尺寸做成可随时间变化的参数，用来主动还原这个"道具尺寸不守恒"。
 */
export function buildBasket(jank) {
  const seg = Math.max(6, Math.round(jank.geometrySegments / 2));
  const basket = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.22, 0.36, seg, 1, true),
    lambert({ color: 0x9a7a4a, side: THREE.DoubleSide, flatShading: jank.flatShading }),
  );
  return basket;
}
