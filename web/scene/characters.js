import * as THREE from 'three';
import { COLORS } from './palette.js';
import { furTexture, hornTexture, leopardTexture, modulatedMaterial } from './textures.js';

/**
 * 参数化「粗糙生物」工厂。
 *
 * 牛、豹拉、蛇、云玎共用同一套拼装逻辑，靠配置派生差异，因此后续要加角色只需加配置。
 * 拼装方式刻意保留原片的违和点：吻部与眉毛是独立几何体明显贴在脸上，
 * 直立角色长着一双人手，头身比严重失真。
 */

function mat(color, jank) {
  // 一律用 Lambert：原片材质完全没有高光，用 Phong/Standard 会立刻显得"太正经"
  return new THREE.MeshLambertMaterial({ color, flatShading: jank.flatShading });
}

/**
 * 带毛皮纹理的材质，用于角色的身体与头部。
 *
 * 这是与原片差距最大的一项：原片角色贴的是一张被拉伸的低分辨率毛皮照片，
 * 纯色会让角色看着像干净的塑料玩具。纹理强度跟随 jank，拉满时最脏。
 */
function furMat(color, jank, seed) {
  const fur = furTexture(seed, { contrast: 0.14 + 0.24 * jank.proportionError });
  return modulatedMaterial(color, fur, jank.flatShading);
}

function sphere(r, seg, matr) {
  return new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7))), matr);
}

function capsule(r, len, seg, matr) {
  return new THREE.Mesh(new THREE.CapsuleGeometry(r, len, Math.max(3, Math.round(seg / 4)), seg), matr);
}

function cone(r, h, seg, matr) {
  return new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), matr);
}

function box(w, h, d, matr) {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), matr);
}

/**
 * 球面顶点在 x-y 平面内按方向推到超椭圆上（|u|^p + |v|^p = 1），得到一个**圆角方**的正面剪影。
 *
 * 牛的头正面看不是圆的：头顶偏平、两颊朝外张、四个角是圆角，正面头宽约等于头高。
 * 用球做出来的是"可爱卡通牛"，而且这个偏差很难单独定位 —— 脸是圆的时候，
 * 眉毛的外端、耳根、角根都会落在一段朝内收的弧上，于是每一处单独看都像"摆得太靠外"。
 *
 * p=2 就是原来的球，p=3.2 时四个角外鼓 13%、头顶和两侧变平。
 * 只推 x-y 不推 z：进深方向仍要是圆的，否则侧脸轮廓上会出现一条棱。
 */
function squaredSphere(r, seg, p, matr) {
  const geo = new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7)));
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const rho = Math.hypot(x, y);
    if (rho < 1e-6) continue;
    const k = 1 / (Math.abs(x / rho) ** p + Math.abs(y / rho) ** p) ** (1 / p);
    pos.setXYZ(i, x * k, y * k, pos.getZ(i));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, matr);
}

/**
 * 返回"头骨在 (x, y) 处的前表面 z"，参数与 squaredSphere + mesh.scale 一致。
 *
 * 五官的 z 长期是逐个写死的常量，于是每次动头宽、头高或方度都要手工把眼睛、眉毛
 * 一个个重新试出来 —— README 里记的"头一放宽，两只眼睛整个陷进头骨"就是这么来的。
 * 改成从同一个曲面公式算，基准量一变五官自动跟着走，只留一个"往里埋多少"的余量要调。
 */
function skullFrontZ(r, p, sx, sy, sz) {
  return (x, y) => {
    const gx = x / sx;
    const gy = y / sy;
    const rho = Math.hypot(gx, gy);
    if (rho < 1e-6) return sz * r;
    const k = 1 / (Math.abs(gx / rho) ** p + Math.abs(gy / rho) ** p) ** (1 / p);
    const q = Math.min(r, rho / k);
    return sz * Math.sqrt(Math.max(0, r * r - q * q));
  };
}

/**
 * 把一个胶囊的表面变成"给定高度上的一条等高横线"，用来做嘴缝和上下唇的卷边。
 *
 * 嘴缝原先是两根写死 z 的直条。吻部是沿进深放倒的胶囊，**越靠前截面越小**，
 * 于是这两个数是一对无解的取舍：z 收小整条缝埋进吻部里（正面完全看不见嘴），
 * z 放大两端就戳出吻部轮廓。调参数解决不了，得让缝跟着曲面走。
 *
 * 也不能沿吻部前端球冠的大圆铺（试过）：胶囊的局部 z 轴转过来之后在世界里几乎朝正下方，
 * "绕着球冠走"就等于"往下走"，中点会比两端低一成二个头宽，出来是一道很深的笑弧；
 * 而原片那道缝在 0.63 头宽的跨度上只翘了 0.01，基本是直的。
 *
 * 两端不用算：某个 x 上找不到表面就说明已经出了吻部，那一点直接丢掉。
 * 缝的长度于是**自动**等于吻部在该高度的宽度 —— 这恰好就是原片的样子，
 * 那道缝的两端正落在浅色区的左右边界上，它是把浅色区一分为二的分界线，
 * 不是吻部上开的一道短口。
 *
 * 高度用"从上缘到下缘的比例"给而不是写死 y：吻部的尺寸和位置还在按侧脸轮廓调，
 * 写死的话每次调吻部都要把缝和两片唇一起重新试出来。
 */
function capsuleSurface(mesh) {
  mesh.updateMatrix();
  const inv = new THREE.Matrix4().copy(mesh.matrix).invert();
  const { radius, length } = mesh.geometry.parameters;
  const q = new THREE.Vector3();
  const inside = (x, y, z) => {
    q.set(x, y, z).applyMatrix4(inv);
    const ay = Math.min(length / 2, Math.max(-length / 2, q.y));
    return Math.hypot(q.x, q.y - ay, q.z) <= radius;
  };
  // 前表面：先粗扫出最靠前的一个内部点，再二分到表面。找不到就返回 null
  const front = (x, y) => {
    let lo = null;
    for (let s = 0; s <= 56; s++) {
      const z = s * 0.025;
      if (inside(x, y, z)) lo = z;
    }
    if (lo === null) return null;
    let hi = lo + 0.025;
    for (let k = 0; k < 12; k++) {
      const mid = (lo + hi) / 2;
      if (inside(x, y, mid)) lo = mid;
      else hi = mid;
    }
    return lo;
  };

  // 上下缘沿中线扫出来。**不能拿几何体的包围盒代替**：胶囊是斜着放的，
  // 包围盒按八个角转过去会把竖向范围高估一成六，三条线的高度就跟着一起偏。
  let top = -9;
  let bottom = 9;
  for (let i = 0; i <= 240; i++) {
    const y = 0.6 - i * 0.005;
    if (front(0, y) !== null) {
      top = Math.max(top, y);
      bottom = Math.min(bottom, y);
    }
  }

  const contour = (frac, reach, trim) => {
    const y = top + (bottom - top) * frac;
    const pts = [];
    const N = 36;
    for (let i = 0; i <= N; i++) {
      const x = reach * ((2 * i) / N - 1);
      const z = front(x, y);
      if (z !== null) pts.push(new THREE.Vector3(x, y, z));
    }
    // 两端各收掉几点：管子有半径，端点正好落在轮廓上时会朝侧面鼓出去一小段
    return pts.length > 2 * trim + 4 ? pts.slice(trim, pts.length - trim) : pts;
  };
  // 单点版也要暴露出去：鼻梁、鼻孔这类"贴在吻部某一点上"的部件同样不能写死 z。
  // 它们和嘴缝是同一个问题的两种形态，共用一套二分才不会各自漂移。
  contour.front = front;
  return contour;
}

/**
 * 沿一条曲线铺一根**根粗尖细**的管子。
 *
 * TubeGeometry 只能给定值半径，所以先按半径 1 生成、再逐环把顶点朝该环的中心收缩。
 * 眉毛和角都需要这个：等粗的眉毛在特写里读成一条黑胶带，等粗的角读成一根树枝。
 */
function taperedTube(curve, r0, r1, tubular, radial, matr) {
  const geo = new THREE.TubeGeometry(curve, tubular, 1, radial, false);
  const pos = geo.attributes.position;
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    const r = r0 + (r1 - r0) * t;
    curve.getPoint(t, c);
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, idx).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, matr);
}

/**
 * 沿 z 轴放倒的旋转体，profile 是 [沿轴位置, 半径] 的序列。
 *
 * 云玎的身体需要「前粗后细」的流线型，球体和胶囊都给不出这个：
 * 球是前后对称的，胶囊是等粗的中段配两个半球头。上一版用球压出来的身体，
 * 从任何角度看都是一颗红色的球，而原片（`03-image-82.png`）里那是一条
 * 横向延伸、胸口最鼓、往尾部收成尖的纺锤。
 *
 * phiStart/phiLength 留出来是为了用同一条 profile 再切一条纵向的窄带当腹部色块 ——
 * 腹部的浅色分界必须严丝合缝地贴着身体表面，另做一个椭球压上去一定会露出穿帮的边。
 */
function spindle(profile, matr, seg, { phiStart = 0, phiLength = Math.PI * 2, swell = 1, lobe = false } = {}) {
  const pts = profile.map(([z, r]) => new THREE.Vector2(Math.max(0.002, r * swell), z));
  const geo = new THREE.LatheGeometry(pts, Math.max(10, seg), phiStart, phiLength);

  // lobe：把扇区的张角按沿轴位置收窄，切出来的就不是一条等宽的长带而是一片梭形。
  // 等宽长带做过一版，腹部浅色区在身上是两条笔直的分界线，像刷上去的漆；
  // 而原片（`03-image-82.png`）的羽区边界是中间宽、两头收尖的。
  if (lobe) {
    const n = pts.length;
    const phiC = phiStart + phiLength / 2;
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      // LatheGeometry 的顶点按 (环, profile 索引) 排布，所以 profile 索引是 i % n
      const j = i % n;
      // 两端留 0.12 而不是收到 0：完全收成一个点会让端头的三角形退化，
      // computeVertexNormals 算出 NaN 法线，那一圈会渲成黑边
      const k = 0.12 + 0.88 * Math.sin((Math.PI * j) / (n - 1)) ** 0.55;
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const R = Math.hypot(x, z);
      const phi = phiC + (Math.atan2(x, z) - phiC) * k;
      pos.setXYZ(i, R * Math.sin(phi), pos.getY(i), R * Math.cos(phi));
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  }

  const mesh = new THREE.Mesh(geo, matr);
  // LatheGeometry 绕 y 轴旋转，转成沿 z 躺倒；转完 phi=0 指向正下方，正好是腹面
  mesh.rotation.x = Math.PI / 2;
  return mesh;
}

const FORWARD = new THREE.Vector3(0, 0, 1);

/** 把角度差归一化到 (-π, π]，否则 phi 中心接近 ±π 时 atan2 会从另一头绕回来 */
function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * 球面上的一块**椭圆形**贴片：与依附球体同心、半径只大一点点。
 *
 * 两件事各解决一个坑：
 *
 * 一是同心。大面积色块（云玎的浅色眼罩）不能沿用「压扁一颗球贴在表面外」那个做法：
 * 贴片一旦偏离球心，中间贴着头骨、两端就翘起来悬在头骨外面，
 * 侧一点的机位下能直接看到贴片和头之间的缝。同心开窗则处处等距，转到哪个角度都服帖。
 *
 * 二是椭圆。SphereGeometry 的 phi/theta 开窗只能切出**矩形**窗口 ——
 * 眼罩第一版就是这样，脸上像贴了一张方方正正的创可贴。
 * 所以再按 theta 的偏移把 phi 收窄一次，窗口才是原片那种圆头的斑块。
 * 法线直接取径向：收窄后两端的三角形是退化的，交给 computeVertexNormals 会算出脏法线。
 */
function shellPatch(r, matr, seg, phiCenter, phiSpan, thetaCenter, thetaSpan) {
  const w = Math.max(12, seg);
  const geo = new THREE.SphereGeometry(
    r, w, Math.max(8, Math.round(w * 0.8)),
    phiCenter - phiSpan / 2, phiSpan,
    thetaCenter - thetaSpan / 2, thetaSpan,
  );
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const theta = Math.acos(Math.min(1, Math.max(-1, pos.getY(i) / r)));
    const u = (theta - thetaCenter) / (thetaSpan / 2);
    const k = Math.sqrt(Math.max(0, 1 - u * u));
    const phi = phiCenter + wrapAngle(Math.atan2(pos.getZ(i), -pos.getX(i)) - phiCenter) * k;
    const s = Math.sin(theta);
    const nx = -Math.cos(phi) * s;
    const ny = Math.cos(theta);
    const nz = Math.sin(phi) * s;
    pos.setXYZ(i, nx * r, ny * r, nz * r);
    nrm.setXYZ(i, nx, ny, nz);
  }
  pos.needsUpdate = true;
  nrm.needsUpdate = true;
  return new THREE.Mesh(geo, matr);
}

/** 球面开窗的 (phi, theta) 换成单位方向向量，用来把眼球摆到眼罩正中 */
function shellDir(phiCenter, thetaCenter) {
  return new THREE.Vector3(
    -Math.cos(phiCenter) * Math.sin(thetaCenter),
    Math.cos(thetaCenter),
    Math.sin(phiCenter) * Math.sin(thetaCenter),
  );
}

/**
 * 一只眼睛：白球 + 棕虹膜 + 黑瞳，眼型偏人类，这是原片最出名的违和点之一。
 * 段数固定不跟随 geometrySegments：眼睛是脸部视觉焦点，跟着全局细分走会渲出多边形瞳孔。
 * 虹膜占比刻意做大、眼白露得少，这才是剧照里那种偏写实而非卡通的眼睛。
 */
/**
 * 一只角。
 *
 * 原片的角不是尖锥：它是一根根部细、末端钝圆、先向上外弯再朝前伸的短棒，
 * 表面撒着大颗深褐斑点。做成尖锥立刻变成"魔王角"，朝向和钝头是像不像的关键。
 */
function buildHorn(side, hornMat, seg, { sharp = false, lengthScale = 1 } = {}) {
  const g = new THREE.Group();
  // 角根长在**头骨的最外侧**，不在头顶。这一条是拿 `screenshots/scene_31_milk_papa.jpg`
  // 那张正面大特写量出来的：左右两个角根的间距约到头宽的 1.0 倍，也就是各在半宽处，
  // 基本贴着头的侧轮廓；两个角尖的间距到头宽的 1.3 倍。
  //
  // 之前角根摆在 x=0.235，只有头半宽（0.428）的 55%，两根角是从头顶正中并排立起来的，
  // 于是侧脸机位下两根角前后重叠成一根，正面看又像头顶插了两根天线。
  // y 也从 0.3 降到 0.19：角根在原片里大致齐着眉毛，不在头顶。
  // z 保留朝前的偏移 —— 曾经放到 z=0.04 的头顶正中，侧脸上角像从后脑勺长出来的。
  //
  // 最终值来自正面特写上的一组实测（记在 research/hd-reference.md）：
  // 角根离中线 0.455 W、在头顶下 0.212 W；角尖离中线 0.60 W、在头顶上 0.12 W。
  // 头宽 W = SKULL_R · SKULL_S[0] · 2 = 0.857，头顶在头局部坐标的 y=0.42，于是
  // 角根 (0.390, 0.238)、角尖 (0.514, 0.523)，角长 0.311、偏离垂直 23.5°。
  // 用两个**端点**反推形状，比直接调"倾角"和"长度"两个耦合的参数可靠得多。
  g.position.set(side * 0.39, 0.238, 0.16);
  // 形状：近乎**直**的钝头圆棒，偏离垂直约 25 度朝外上，只带一点朝外的弓。
  //
  // 之前是个明显的 C 形，依据是 `09-image-88-edited.png`。那张是侧后方机位，
  // 角朝外伸的分量对着镜头缩掉了，看上去就像先垂直上升再向外翻的弯角；
  // 正面特写里同一根角是一条直棒。**弯不弯要在角的伸展方向垂直于视线的那张图上判。**
  //
  // 两头成年牛的角是**两种东西**，不是同一根角的大小差别（`09-image-88-edited.png`
  // 里两头牛并排，一眼可辨）：牛妈妈是两截短而钝的褐角，牛爸爸是又长又尖的浅灰大角，
  // 而且爸爸那对角的末端明显朝**后**翻。之前全部角色共用一套，
  // 爸爸最好认的招牌就一直不存在。
  const L = lengthScale;
  const curve = new THREE.CatmullRomCurve3(
    sharp
      ? [
          // L 要**同时**乘到横向。只放大高度和进深时角是越长越竖，
          // 而原片牛爸爸那对角是往两侧大幅张开的 ——
          // 在双牛中景上量，单根角从角根到角尖约等于头宽的九成，张角很大
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(side * 0.066 * L, 0.088 * L, 0.0),
          new THREE.Vector3(side * 0.132 * L, 0.180 * L, -0.022 * L),
          new THREE.Vector3(side * 0.196 * L, 0.276 * L, -0.070 * L),
          new THREE.Vector3(side * 0.238 * L, 0.372 * L, -0.140 * L),
        ]
      : [
          // 横向从 0.202 收到 0.124：原来角尖落在离中线 0.562（0.656 W），
          // 实测是 0.60 W。差的这 0.05 在正面看是两根角外撇得过头，
          // 顶到耳朵上方去了
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(side * 0.036, 0.075 * L, 0.004),
          new THREE.Vector3(side * 0.069, 0.148 * L, 0.012),
          new THREE.Vector3(side * 0.100, 0.220 * L, 0.020),
          new THREE.Vector3(side * 0.124, 0.285 * L, 0.026),
        ],
  );

  // TubeGeometry 只能给定值半径，而角的根粗尖细是它区别于"树枝"的主要特征，
  // 所以先按半径 1 生成再逐环收缩顶点。
  const radial = Math.max(6, Math.round(seg / 2));
  const tubular = 18;
  // 粗细取两张图的中间值：正面特写量出粗细占头宽 7.6%，双牛中景量出 11.7%，
  // 折中到 9.5%，也就是 baseR≈0.041。往上再加一点到 0.044 是给分辨率的余量 ——
  // 严格按 7.6% 做出来，三视图（每格 420px、头只有 90px 宽）里角只有 7px，
  // 读成了两根天线。原片里角能读成"一截骨头"是因为那张图的头有 920px 宽。
  //
  // 长径比顺带纠正过一次：代码里长期写着 2.5，那是在侧脸图 `05-image-84.png` 上量的，
  // 而侧视图里朝外伸的角**长度被缩掉了大半、粗细没变**，量出来必然偏小。
  // 按 2.5 做出来是两根香蕉。正面特写量出来是 5.5。
  // 这类"某物的长宽比"只能在它的长轴大致垂直于视线的那张图上量。
  // 尖角的根部要粗。0.046 时渲出来是两根针，而原片牛爸爸的角根直径约占头宽的
  // 两成（头宽 0.86，即 0.17，半径 0.085）—— 粗根配一路收窄的锥才是"大尖角"。
  // 之前从 0.062 往下砍是治错了病：扁刃感来自渐细的指数（t³），不是来自粗。
  // 钝角的粗细也落到实测上：0.10 W 是直径，即半径 0.043。
  // 原先的 0.050 是"给分辨率留余量"的手调值，现在机位已按头宽占比对齐，
  // 不再需要靠加粗来救可读性。
  const baseR = sharp ? 0.08 : 0.043;
  const geo = new THREE.TubeGeometry(curve, tubular, 1, radial, false);
  const pos = geo.attributes.position;
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    // 几乎不收细：正面特写里量，根部 60px、中段 70px、近尖端 65px，
    // 是一根**粗细基本一致**的圆棒，只在最后一小段收口成钝圆头。
    // 之前收掉 42%，配上过粗的根部，渲出来是"上细下粗的犄角"，
    // 而原片那两根更像插在头上的两截骨头。
    // 钝角几乎不收细，尖角要一路收到几乎一个点 —— 这是两种角最直观的差别
    // 尖角的渐细用 t^1.6 而不是 t³：t³ 在前八成几乎不收、最后两成才骤然收掉，
    // 渲出来是一片等宽的扁刃末端带个尖，不是角。指数压到 1.6 才是一路匀着收窄的锥。
    const r = baseR * (sharp ? 1 - 0.88 * t ** 1.6 : 1 - 0.12 * t * t);
    curve.getPoint(t, c);
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, idx).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  g.add(new THREE.Mesh(geo, hornMat));

  // 末端的球要接近管子末端的粗细，钝头是这种角最好认的特征；
  // 给小了就露出管子的切口，远看成了削尖的锥
  // 钝角要在末端补一颗接近管径的球（钝头是它最好认的特征）；
  // 尖角**不能**补，补上就把辛苦收出来的尖顶回去了
  if (!sharp) {
    const tip = new THREE.Mesh(new THREE.SphereGeometry(baseR * 0.9, radial, radial), hornMat);
    tip.position.copy(curve.getPoint(1));
    g.add(tip);
  }
  return g;
}

/**
 * 眼睛有两种形制：主角牛来是大而圆的眼白配棕色虹膜，成年牛是细长的杏仁眼。
 *
 * 成年牛这一档早先做成了"几乎全黑的细缝"，依据是屏摄剧照里眼睛糊成一团黑。
 * 高清图推翻了它 —— 成年牛同样有明显的白眼白和一颗很小的黑瞳，
 * 阴郁感来自上眼睑那条重重的深色线和粗眉，不是来自眼白的缺失。
 */
function buildEye(style, jank, side = 1) {
  const seg = 18;
  const g = new THREE.Group();

  if (style === 'almond') {
    // 眼宽占头宽 26%、眼高只占 6.8%，也就是**长宽比 3.8** 的一道很扁的横缝
    // （`screenshots/scene_31_milk_papa.jpg` 上眼白 267×70px，颊部头宽 1026px）。
    // 之前是 2.6 —— 宽度只差半成，错的是高度：高了三成的眼白配上那颗横条瞳孔，
    // 上下各露出一圈白，读成了"睁大的眼"，而原片是眼睑压得极低的那种阴郁。
    // 眼睛这一项特别容易只量一个方向就下结论，因为"眼睛太大"和"眼睛太圆"
    // 在并排图上是同一个观感。
    const white = sphere(0.062, seg, mat(COLORS.eyeWhite, jank));
    white.scale.set(1.80, 0.47, 0.42);
    g.add(white);
    // 瞳孔是**横向的深色长条**而不是圆点：原片正面里它几乎占满眼白的中段，
    // 眼白只在左右两端各露出一小块。圆瞳孔配上拉宽的眼白会读成"惊恐的圆眼"。
    const pupil = sphere(0.026, seg, mat(COLORS.pupil, jank));
    pupil.scale.set(2.0, 0.92, 1);
    pupil.position.set(side * -0.004, -0.004, 0.03);
    g.add(pupil);
    // 上眼睑那条深色线：这是阴郁感的真正来源
    const lid = box(0.18, 0.016, 0.016, mat(COLORS.brow, jank));
    lid.position.set(0, 0.03, 0.036);
    lid.rotation.z = side * -0.16;
    g.add(lid);
    return g;
  }

  if (style === 'round') {
    // 眼睛必须小。
    //
    // 在 `04-image-83.png` 的正面大特写上量，单只眼睛的宽度只有头宽的 13% 左右，
    // 而这里一度做到 30% —— 一对巨大的圆眼睛会把整张脸的比例全带偏，
    // 让人觉得"吻部太小、额头太窄"，实际上那两处的尺寸本来是对的。
    // 五官里只要有一个尺寸错一倍，其余全会被连带误判。
    const white = sphere(0.058, seg, mat(COLORS.eyeWhite, jank));
    white.scale.set(1.1, 0.82, 0.44);
    g.add(white);
    // 上眼睑压住眼白的上缘。少了它眼白是一个完整的圆，看着像贴上去的塑料眼珠；
    // 原片即使是牛来这种大圆眼，上缘也被一道深色眼睑切平
    const lid = box(0.13, 0.018, 0.018, mat(COLORS.brow, jank));
    lid.position.set(0, 0.054, 0.03);
    lid.rotation.z = side * -0.2;
    g.add(lid);
    // 虹膜要压扁：做成正球会凸出眼窝、把上下和两侧的眼白全挡住，
    // 正面特写下整只眼睛变成一颗棕色玻璃珠。
    //
    // 直径给到**眼睛宽度的六成**，并且偏**外**侧 —— 眼白只在靠鼻梁那侧
    // 留出一道新月。
    //
    // 偏侧的方向搞反过一次：往内偏时眼白跑到外眼角，眼神变成往外瞟；
    // 原片是虹膜压着外眼角、内眼角留白，读出来才是那种直视镜头的呆滞。
    // 放大原片单只眼睛才看清这一点，并排整脸的分辨率下分不出来。
    // 直径按占比算出来是六成，但眼白是个横椭圆 —— 虹膜一旦顶满眼白的高度，
    // 两侧剩下的就只是椭圆两端两个又尖又细的角，面积上等于没有眼白。
    // 所以要按"两侧要留出成片的白"来定，落在五成上下。
    const iris = sphere(0.04, seg, mat(COLORS.iris, jank));
    iris.scale.set(1, 0.9, 0.44);
    iris.position.set(side * 0.012, -0.004, 0.018);
    g.add(iris);
    const pupil = sphere(0.016, seg, mat(COLORS.pupil, jank));
    pupil.scale.set(1, 1, 0.6);
    pupil.position.set(side * 0.008, -0.012, 0.03);
    g.add(pupil);
    // 虹膜右上角那一点白色高光。原片每只眼睛上都有，少了它眼珠是哑光的，
    // 像两颗塑料珠子而不是眼睛
    const glint = sphere(0.0095, 10, mat(0xffffff, jank));
    glint.scale.set(1, 1, 0.5);
    glint.position.set(side * 0.026, 0.016, 0.036);
    g.add(glint);
    return g;
  }

  // 成年牛的杏仁眼是**圆眼的压扁版**，不是另一种构造。
  //
  // 这里原先是一颗全黑的扁球加一丝眼白，依据是屏摄剧照里成年牛的眼睛糊成一团黑。
  // 高清双牛中景（`09-image-88-edited.png`）推翻了它：成年牛同样有成片的眼白、
  // 一圈棕虹膜和很小的黑瞳，阴郁感来自上眼睑那道压得很低的深色线和粗眉，
  // 而不是来自眼白的缺失。全黑那一版在成片特写里读成两个墨点，没有视线方向。
  //
  // 所以除了更扁、上眼睑压得更低，其余全部沿用圆眼的那套比例。
  const white = sphere(0.06, seg, mat(COLORS.eyeWhite, jank));
  white.scale.set(1.5, 0.5, 0.44);
  g.add(white);

  const lid = box(0.15, 0.026, 0.02, mat(COLORS.brow, jank));
  lid.position.set(0, 0.034, 0.03);
  lid.rotation.z = side * -0.24;
  g.add(lid);

  const iris = sphere(0.038, seg, mat(COLORS.iris, jank));
  iris.scale.set(1, 0.7, 0.44);
  iris.position.set(side * 0.014, -0.006, 0.018);
  g.add(iris);

  const pupil = sphere(0.014, seg, mat(COLORS.pupil, jank));
  pupil.scale.set(1, 0.9, 0.6);
  pupil.position.set(side * 0.01, -0.01, 0.03);
  g.add(pupil);

  const glint = sphere(0.008, 10, mat(0xffffff, jank));
  glint.scale.set(1, 1, 0.5);
  glint.position.set(side * 0.028, 0.008, 0.034);
  g.add(glint);
  return g;
}

/** 眼下的蓝色泪痕。原片哭戏就是两条明显的蓝色条带直接挂在脸上，做细了看不出来 */
function buildTear(jank) {
  const t = box(0.062, 0.34, 0.02, mat(COLORS.tearBlue, jank));
  t.position.y = -0.22;
  return t;
}

/**
 * headScale 偏大是刻意的：真实剧照里牛来的头几乎和肩同宽，
 * 这种头身比失真是原片违和感的主要来源之一，做小了立刻就"不像"。
 *
 * 但"几乎和肩同宽"是上限而不是起点。之前这里给到 1.45，算下来头宽是躯干的 1.34 倍，
 * 侧视图里头把整个躯干盖住、糊成一团肉，脖子和手臂全看不见 ——
 * 那不是原片的违和感，是模型坏了。现在标定到头宽约等于肩宽。
 *
 * 牛来无角 —— 无角是梦中牛来区别于牛二的标志。
 */
const COW_PRESETS = {
  niulai: { body: COLORS.niulaiBody, head: COLORS.niulaiHead, horns: false, bipedal: true, scale: 0.9, headScale: 1.14, eyes: 'round', muzzleScale: { w: 1.24, h: 1.0 } },
  mama: { body: COLORS.adultCowBody, horns: true, bipedal: true, scale: 1.05, headScale: 1.02 },
  papa: { body: COLORS.papaBody, horns: true, hornStyle: 'sharp', bipedal: true, scale: 1.15, headScale: 1.0 },
  boss: { body: 0xc98f34, horns: true, hornStyle: 'sharp', bipedal: true, scale: 1.12, headScale: 1.0 },
  friend: { body: COLORS.adultCowBody, horns: true, bipedal: true, scale: 0.9, headScale: 1.06 },
};

/**
 * 造一头牛。bipedal 为真时是梦中那种双足直立、带人手的形态；
 * 为假时是四足正常牛（原片只有梦醒后的现实段落才是四足）。
 */
export function buildCow(kind, jank) {
  const preset = COW_PRESETS[kind] ?? COW_PRESETS.niulai;
  const seg = jank.geometrySegments;
  const skin = furMat(preset.body, jank, preset.body % 97);
  // 吻部、手、蹄是光滑的浅色，与带毛纹的身体形成明显对比 ——
  // 剧照里那头黄牛看着像戴了白手套，就是这个对比造成的
  const muzzleMat = mat(COLORS.muzzle, jank);
  const extremityMat = mat(COLORS.extremity, jank);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // 头身比失真：proportionError 越高头越大，这是原片违和感的主要来源
  const headScale = preset.headScale * (1 + 0.15 * jank.proportionError);

  // 躯干短而粗：剧照里牛来是敦实的，初版做得太瘦长像玩偶。
  //
  // 这里的高度是和头、脖子一起标定的：直立形态大致按腿 35% / 躯干 30% / 头 35% 分配。
  // 之前躯干顶端一直顶到 y=2.0，比头底还高，于是整颗头陷进肩膀里 ——
  // 侧视图上看不到脖子也看不到手臂，只有一坨连在一起的肉。
  const torso = capsule(0.5, preset.bipedal ? 0.5 : 0.5, seg, skin);
  if (preset.bipedal) {
    // 肩要宽，而且是**左右宽、前后薄**：在 `09-image-88-edited.png` 上量，
    // 成年牛的肩宽约头宽的一倍半，而胶囊是个圆柱体，等比放大只会变成一个更胖的桶。
    // 之前肩宽只有头宽的一点一倍，中景里两头牛看着是两根立起来的圆木，
    // 手臂也因此贴在躯干侧面被自己挡住。
    torso.scale.set(1.3, 1, 0.88);
    // 略抬一点让腿露出一小段：三视图里躯干底部原先几乎压到地面，
    // 四个视角都只看到裙摆下面两只脚，整个角色像套在一个布袋里。
    // 只动一点是有意的 —— 手头的参考图没有一张清楚拍到牛来站立的全身，
    // 腿占身高多少无从核对，大改比例是拿没有依据的数字去换另一个没有依据的数字。
    torso.position.y = 1.02;
  } else {
    torso.rotation.z = Math.PI / 2;
    torso.position.y = 0.78;
  }
  body.add(torso);

  // 短粗的脖子。三视图里发现侧面完全没有颈部，头直接坐在肩上糊成一团，
  // 而原片侧脸能清楚看到一段前倾的脖子和上面几道横褶
  if (preset.bipedal) {
    // 脖子几乎和头一样粗。原片侧脸上颈部是一根和头等宽的柱子直接连到肩，
    // 细脖子会让大头显得是"插"上去的
    const neck = capsule(0.3, 0.2, seg, skin);
    neck.position.set(0, 1.66, 0.06);
    neck.rotation.x = -0.22;
    body.add(neck);
  }

  const head = new THREE.Group();
  head.scale.setScalar(headScale);
  // 头底要**高于**躯干顶，脖子才有一段真的露在外面。
  //
  // 之前算下来头底在 1.736、躯干顶在 1.77，两者是重叠的 —— 脖子那节胶囊一直都在，
  // 只是整段被头和躯干夹住看不见，于是"加了脖子"和"侧脸没有脖子"同时成立。
  // 加部件之前先算一下它有没有裸露区间，比加完再对着图猜快得多。
  // 露出的长度按原片侧脸定在头高的两成上下。
  head.position.y = preset.bipedal ? 2.42 : 1.16;
  // 头略微前伸而不是正坐在脖子上，侧面轮廓才有原片那种探头的姿态
  head.position.z = preset.bipedal ? 0.18 : 0.62;
  body.add(head);

  // 头骨前后长、两侧窄。初版做成了圆球，出来是"可爱卡通牛"，
  // 而剧照里牛来的脸明显是拉长的，这是"诡异"与"可爱"的分水岭。
  // 头部比身体略偏黄，是两块分开上色的模型而不是统一材质
  // 前后拉长要克制：1.34 倍时头的进深接近 2 个单位、是躯干的两倍，
  // 侧脸看过去整颗头像一根横放的橄榄
  const headMat = preset.head ? furMat(preset.head, jank, preset.head % 89) : skin;
  // 宽高比要**大于 1**（脸比它高要宽）。这里长期是 0.8，也就是一张竖长的脸，
  // 于是正面特写里五官挤在一条窄柱子上，看着像"脸不够宽"。
  //
  // 头宽是耳根、角根、吻部宽度的共同基准，动它必须同时按同一比例校那三处，
  // 否则耳朵会被吞进头骨、角尖会缩回轮廓以内。这也是为什么它拖到最后才改：
  // 单改一处的每一次尝试都被其他部件的错位掩盖掉了。
  //
  // 正面剪影是**圆角方**而不是圆：在 `screenshots/scene_31_milk_papa.jpg` 上量，
  // 头顶到下巴 1110px、颊部最宽 1026px，两颊明显朝外张出去、头顶是一段近乎水平的边。
  // 圆球那一版的毛病不在尺寸而在这个剪影 —— 一颗球会把眉毛外端、耳根、角根
  // 全推到一段朝内收的弧上，于是这三处各自看都像"摆得太靠外"，一个个往里挪就越改越窄。
  const SKULL_R = 0.42;
  const SKULL_P = 3.2;
  const SKULL_S = [1.02, 1.0, 1.3];
  const skull = squaredSphere(SKULL_R, seg, SKULL_P, headMat);
  skull.scale.set(...SKULL_S);
  head.add(skull);
  const frontZ = skullFrontZ(SKULL_R, SKULL_P, ...SKULL_S);
  // 头的半宽：耳根、角根、眉长、嘴缝宽全部按它折算，写死成数字过一次，
  // 结果是改头宽的时候漏掉了其中两处
  const halfW = SKULL_R * SKULL_S[0];

  // 额头单独加一块。
  //
  // 原片的头正面看是**上宽下窄的盾形**：从眉毛到头顶是一大片宽阔平坦的额头，
  // 往下才收窄到吻部。单个椭球只能得到上下等宽的圆脸，缺的就是这块额头 ——
  // 而额头恰恰是这张脸"不像动物像人偶"的关键。
  const forehead = sphere(0.4, seg, headMat);
  // 横向必须**窄于**头骨：额头这块的作用是在前上方顶出一段弧，
  // 比头骨还宽（之前宽出两成）再往前挪，它就整个探到轮廓外，成了一圈帽檐。
  forehead.scale.set(0.95, 0.55, 1.0);
  // 隆起要落在眼睛正上方到角根之间，也就是头骨的**前**半部。
  // 放在中后部时侧脸轮廓从角根往下是一条直线，原片那里是一段外凸的弧 ——
  // 这段弧是"像牛"和"像玩偶"的分界。
  forehead.position.set(0, 0.16, 0.1);
  head.add(forehead);

  // 吻部：单独一个浅色椭球向前明显突出（不是向下垂），接缝不做过渡，正是原片的拼装感。
  // 高清原片里这块口鼻部相当大，几乎占了脸的下半部并向前伸出一截，做小了脸就变圆变可爱。
  // 关键是「向前伸」而不是「整体变大」：宽度必须收住，否则正面看吻部会占满整张脸，
  // 而原片正面构图里吻部两侧是能看到脸颊的
  // 正面量下来吻部宽约头宽六成、高约头高四成半，是宽而扁的一块。
  // 上一版高宽相当，于是成了挂在脸上的一个大圆球
  // 侧脸上这块要**向前下方伸出去**而不是平着贴在脸上：原片侧面轮廓是
  // 额头缓降、眼后急降、再由吻部兜出一个下垂的圆钝前端，是一条 S 曲线。
  // 用沿进深方向放倒的胶囊，不是椭球。
  //
  // 椭球版本试了好几轮都消不掉侧脸上那道断层：椭球和头骨两个曲面相交，
  // 交线处的截面尺寸对不上，看着就是脸前面挂了个球。
  // 胶囊的后半段整个埋进头骨、前端露出一个圆钝的头，过渡才是连续的。
  // 前端还要下倾 —— 原片侧脸的吻部是朝前**下方**兜出去的，平着伸出来就成了猪鼻子。
  //
  // 尺寸和高度是按侧脸轮廓定的，不是按正面：原片侧面上，吻部的**上表面几乎接着额头**
  // 连成一条缓降的线，只在鼻梁处有一点凹陷。之前把它挂在 y=-0.22、半径 0.18，
  // 于是吻部整个吊在脸的下半部、上方空出一大片脸颊，侧脸看就是"脸前面挂了个球"。
  // 正面看是**宽而扁**的一块：在 `04-image-83.png` 上量，吻部宽高比约 1.3，
  // 曾经做成 1.03 的近正圆 —— 同样的宽度下，圆的那个会把整个下半脸吃掉。
  //
  // 整体尺寸则相反，是偏大了一档：原片吻部的浅色区约占头宽的一半、头高的四成，
  // 而吻部一大就会连带把唇和下巴一起顶出画面，读上去就是"脸只剩一个嘴"。
  const muzzle = capsule(0.15, 0.25, seg, muzzleMat);
  // 压得越扁，它和头骨的相交线越长越平 —— 正面看浅色区的上缘就成了一条直横线。
  // 原片那里是一道圆弧，做法是让吻部更接近球、并且更凸出头骨表面：
  // 相交线所在的截面越靠近球心之外，截出来的圆就越小越圆。
  //
  // 宽高都重标过一次，都是偏小：正面特写量下来浅色区占头宽 72%、头高 57%，
  // 而这里只有 41% 和 41%。这块**大**是原片这张脸最强的特征 ——
  // 之前的注释一路在纠正"太圆""太低""伸得不够"，方向都对，却始终没纠正尺寸，
  // 因为一张偏小的吻部在并排图上会被读成"脸太胖"而不是"嘴太小"。
  // 吻部尺寸必须**按角色分开**给。成年牛的吻部占头宽七成、几乎糊满下半张脸，
  // 而牛来（`04-image-83.png`）的吻部要小得多、两侧留着大片脸颊 ——
  // 一度共用一套尺寸，照成年牛把吻部放大之后，主角的正面特写立刻变成
  // 一张只剩一个大白嘴的脸，而这个退步只有主角那张剧照能发现。
  // 注意 `h` 是个陷阱名：胶囊的轴是局部 y，绕 x 转过 π/2 之后局部 y 变成世界 z，
  // 所以 `mz.h` 控制的是吻部的**进深（往前伸多远）**，不是高度；
  // 吻部的高度来自局部 z 半径。"侧面嘴巴太突出"要调的就是这个数，
  // 从 1.25 收到 1.02 —— 伸出头骨前表面的量从 0.22 降到 0.15，
  // 大约是头骨进深的四分之一，跟原片侧脸对得上。
  // 正面几乎不受影响（正面的高度只有 0.068 来自这段长度的倾角投影）。
  const mz = preset.muzzleScale ?? { w: 1.75, h: 1.02 };
  // 局部 z 半径（= 世界里的**高度**）从 0.95 拉到 1.55：整块浅色区由吻部一件
  // 做完，不再靠"吻部 + 一颗下巴球"去拼。见下方 chin 处的注释。
  muzzle.scale.set(mz.w, mz.h, 1.4);
  // π/2 把胶囊的轴从竖直扳成前后，多出来的那一点是**前端下垂**的角度。
  // 原片的吻部是明显朝斜下方伸的，做成水平前伸就成了猪的平吻。
  muzzle.rotation.x = Math.PI / 2 + 0.2;
  // z 是**独立于**正面尺寸的一个自由度，这一点之前一直没利用起来：
  // 侧脸上吻部要伸出头轮廓约头长的三成，而正面看到的是它的横截面，与 z 无关。
  // 所以"侧面伸得不够"和"正面占脸太大"不是一对矛盾，前者调 z、后者调半径。
  // 整块吻部（含下巴、嘴唇、鼻孔）要**下移**到离眼睛一段距离的位置。
  // 之前吻部上缘落在 -0.007、眼白下缘在 -0.002，两者几乎贴上，正面看浅色区
  // 一直顶到眼睛底下、占了大半张脸；原片眼与吻之间留着约半个眼高的体色。
  // z 从 0.56 收回 0.48：侧脸上吻部伸得太远，整块像一个另外插上去的鼻筒。
  // 之前一直在往前加 z，依据是"原片侧面吻部伸出头轮廓约头长的三成"，
  // 但那条是在吻部**变宽变高之前**定的 —— 吻部放大之后，同样的 z 会让它
  // 伸出去更多，两个参数是耦合的。收 z 的同时要把下巴、唇、嘴缝、鼻孔、鼻梁
  // 整组一起挪，只挪吻部会把这块拆成前后两层。
  //
  // y 由"上缘该落在哪"倒推：正面特写里浅色区的上缘在头顶往下 43% 头高处，
  // 也就是恰好贴在眼睛下方留出半个眼高的体色。压扁后半高 0.17，于是球心落在 -0.088。
  //
  // 高度由浅色区的**上下两个边界**倒推，而不是调"高度"和"位置"两个耦合的参数：
  // 实测浅色区上缘在头顶下 0.478 W、下缘在 1.083 W（头宽 W=0.857、头顶 y=0.42），
  // 即 y 从 0.010 到 -0.492 —— 半高 0.251、球心 -0.241。
  // 原来的半高是 0.17（scale.z 0.95），于是 scale.z = 0.95 × 0.251/0.17 = 1.40。
  muzzle.position.set(0, -0.241, 0.43);
  head.add(muzzle);
  // 吻部曲面查询器。定义在这里而不是嘴巴那一段，是因为鼻梁和鼻孔也要用它 ——
  // 它们比嘴巴更早摆上去。
  const contour = capsuleSurface(muzzle);

  // 下巴：**没有独立的下巴部件**，浅色区整块由上面那个吻部做完。
  //
  // 这一处返工过两轮，两轮都是同一个错：拿"吻部 + 一颗下巴球"去拼一块本该
  // 连续的浅色区。第一轮下巴球挂在吻部下方零重叠（吻部下缘 -0.285、
  // 下巴上缘 -0.284 刚好相切），下颌位置多出一块边界清晰的米白疙瘩；
  // 第二轮把下巴拉高到和吻部实重叠 0.13，浅色区连上了，但**两个球面相交处
  // 仍然是一道折边**，下面那半个球依旧读成第二个瘤。
  //
  // 两块凸面拼不出一块凸面：只要下面那块的表面在某处探出上面那块，
  // 它就会画出自己的一条轮廓线，无论重叠多少。y 上的重叠只能消掉"断开"，
  // 消不掉"折边"。
  //
  // 原片的浅色区是一整块吻部：侧脸上它的下缘往回收进体色脸颊，正面上它的底
  // 就是下颌底，任何一张里都找不到第二块浅色或者一道折边。所以正确做法是把
  // 吻部那个胶囊本身拉高到 1.083 W，一件做完。
  //
  // 这个错之前一直没被发现，是因为它只在**四分之三侧**露出来：
  // 正面看两块叠在一起连成一片，纯侧面看下面那块被吻部整个挡住。
  // 而配方图里恰好只有正面和纯侧面 —— 校验角度不全，等于没校验。

  // 吻部前表面的世界 z。这一行是"这头牛有没有鼻子"的关键：
  // 之前鼻梁和鼻孔都写死了一个 z，而吻部的深度是 `0.275 · mz.h` 跟着
  // muzzleScale 变的 —— 成年牛 mz.h=1.25 时前表面在 0.767，写死的 0.695 / 0.80
  // 全都落在吻部**里面**，两个鼻孔被自己的吻部包住，一颗也看不见。
  // 这就是"你画的牛没有鼻子"的全部原因，跟颜色和大小都无关。
  // 改成从吻部本身算出来，之后再调 muzzleScale 或者 z 都不会重犯。
  const muzzleFrontZ = muzzle.position.z + 0.275 * mz.h * Math.cos(0.2);

  // 鼻梁：吻部上半有一道**倒 V 形的隆起**，两条斜脊从鼻孔外侧往中间收。
  // 少了它整块吻部是个光溜溜的圆包，正面看"这头牛没有鼻子" ——
  // 鼻孔本身很小，真正让人读出"这是个鼻子"的是鼻梁这道脊。
  // 两段斜条对拼，比一整块隆起更接近原片那道有折角的脊。
  for (const side of [-1, 1]) {
    const ridge = capsule(0.024, 0.085, seg, mat(COLORS.chin, jank));
    ridge.rotation.z = Math.PI / 2 + side * 0.55;
    ridge.rotation.x = -0.35;
    // 鼻梁要比鼻孔**靠后靠上**。第一版两者同 z，浅色的鼻梁把深色的鼻孔挡了个严实，
    // 正面看吻部上只有一个浅色的 V，仍然读不出鼻子
    // 摆得比鼻孔高，那里的球面已经往回收了，所以 z 要再退一点才贴得住
    // z 从吻部曲面上**当地**取，不能用"前表面减一个常数"：
    // `muzzleFrontZ` 是轴线高度上的前表面，而鼻梁在轴线上方 0.2，
    // 那里的球面已经往回收了 0.1 以上，减 0.052 仍然整条戳出轮廓。
    // 这和"这头牛没有鼻子"是同一个 bug 的镜像 —— 那次是埋进去、这次是戳出来，
    // 根因同样是"拿一个高度上的 z 去用在另一个高度上"。
    const ry = -0.042;
    // 正好摆在曲面上（不再减一个常数）：减 0.022 时只露出 0.002，正面看那道倒 V
    // 凭空消失、又变回"这头牛没有鼻子"；减 0.008 时露出 0.016，
    // 在这种柔光下仍然读不出脊。摆在曲面上露出整个半径 0.024，
    // 而戳不出轮廓是因为 z 现在是**当地**曲面值，不是别处的曲面值。
    ridge.position.set(side * 0.046, ry, contour.front(side * 0.046, ry));
    head.add(ridge);
  }

  // 鼻孔是两个斜置的椭圆，开在吻部上半部而不是底下
  for (const side of [-1, 1]) {
    // 一只鼻孔约占吻部宽的一成半。之前给到两成四，正面特写里成了两个大圆点，
    // 把吻部读成了猪鼻。
    // 颜色要比吻部**深**：鼻孔是凹陷，之前给的 #D8A894 比吻部还浅，
    // 正面特写里成了吻部上贴的两块浅斑，读不出是孔。
    // 半径从 0.021 提到 0.032、颜色再压深一档：原片的鼻孔是两道明确的暗缝，
    // 而 0.021 配上偏浅的褐色，在中景里整个消失，观感就是"这头牛没有鼻子"
    const nostril = sphere(0.032, 10, mat(0x6d4438, jank));
    nostril.scale.set(1, 0.62, 0.4);
    nostril.rotation.z = side * 0.5;
    // 位置按正面特写重标：离中线 0.093 头宽、在头顶往下 60% 头高处。
    // 之前离中线只有 0.058 头宽且偏低，两个孔挤在吻部下半，
    // 加上尺寸偏大，读上去是猪鼻而不是牛的鼻孔
    const nx = side * 0.058 * (mz.w / 1.75);
    const ny = -0.078;
    nostril.position.set(nx, ny, contour.front(nx, ny) - 0.006);
    head.add(nostril);
  }

  // 嘴唇。这是这张脸最容易被漏掉、也最影响"像不像"的一件东西：
  // 放大 `09-image-88-edited.png` 看，原片的嘴不是一道刻在吻部上的缝，而是
  // **上下两片厚厚的卷边唇夹着一道很长的深色缝**，唇本身有明显的体积，
  // 还往两侧卷出去、把吻部的浅色区撑宽。
  // 之前只做了那道缝，于是吻部成了一个光溜溜的圆块，嘴像用笔画上去的。
  //
  // 嘴：上唇卷边 + 嘴缝 + 下唇卷边，三条都是**贴着吻部曲面的等高线**。
  //
  // 上一版三样东西都是写死 z 的直条/胶囊，结果三样都看不见：
  // 吻部前表面在中线处到 0.705，而唇摆在 0.618、缝摆在 0.585，整组埋在吻部里面
  // （曾经把缝的 z 调到 0.767 —— 中线上正好贴表面，但两端因为截面收小而戳出轮廓，
  // 于是又收回 0.715，整条又埋回去了。这一对取舍是无解的，见 capsuleSurface 的注释）。
  //
  // 下半张脸是**两条深线夹一条浅带**：嘴缝、浅色的下唇、再一道很宽的唇下暗影。
  // 唇不用单独做浅色部件 —— 那条浅带本来就是吻部自己的颜色，
  // 拿 COLORS.chin 再铺一条上去反而在吻部上多出一道横杠，三条平行线读成了条纹。
  //
  // 高度用比例给。原片量下来（以头宽 W 为单位、头顶往下计）：
  // 浅色区 0.478→1.083，嘴缝 0.828、暗影带 0.900→0.998，
  // 也就是缝在浅色区的 58% 处、暗影在 70%～86% 处。
  // 这里给 0.66 和 0.88 —— 比 58% 低一截，因为**这个模型的浅色区还不够长**：
  // 吻部加下巴只到 0.34，而原片是 0.52（0.605 W）。按 58% 摆缝会直接切过鼻孔。
  // 等下巴按原片补长（下唇/暗影/下巴三段共 0.22 都还没做出来），这两个数要回调。
  // reach 给到吻部半宽再多一点：多出来的那截扫不到表面会自动被丢掉，
  // 所以这个数只要"不小于吻部半宽"就行，不用跟着 muzzleScale 精确算
  const reach = 0.15 * mz.w + 0.06;
  // 颜色压深了一档 —— 原片正面里这道缝是下半张脸最抢眼的一笔，
  // 只比吻部深一档时在中景里会整条消失。但也不能用深褐：它毕竟是两片唇之间的
  // 一道阴影，太重就成了一条画在脸上的横线，比眉毛还抢眼。
  const mouthMat = mat(0x8a5748, jank);
  const lipScale = mz.w / 1.75;
  // 0.66 → 0.58：上一版的 0.66 是"浅色区偏短"时的迁就值（原注释里写着
  // 等下巴补长之后要回调）。现在浅色区由吻部一件做到实测长度，
  // 实测的 58% 就直接成立了。
  // trim 从 2 加到 3：吻部拉高之后，同一个 x 上二分能在更靠外的位置找到表面，
  // 于是两端又探出了四分之三侧视角下的轮廓。trim 是唯一能收两端的旋钮。
  const mouth = new THREE.CatmullRomCurve3(contour(0.58, reach, 4));
  head.add(taperedTube(mouth, 0.015 * lipScale, 0.015 * lipScale, 22, 6, mouthMat));
  // 唇下那道暗影比缝本身还宽，是下半脸第二抢眼的一笔；少了它下唇和下巴糊成一片。
  // 但它**不能和嘴缝同色**：两条一样深的等高线并排挂在吻部上，侧脸里读成两道条纹，
  // 整张脸像在龇牙。原片这里是一片柔和的阴影，不是第二道缝 ——
  // 缝是两片唇之间的开口（深），影是曲面转折处的明暗过渡（浅）。
  // 取吻部色和缝色之间偏浅的一档，并且比缝更细。
  const shadeMat = mat(0xbe9179, jank);
  const shade = new THREE.CatmullRomCurve3(contour(0.78, reach, 3));
  head.add(taperedTube(shade, 0.013 * lipScale, 0.013 * lipScale, 22, 6, shadeMat));

  // 耳朵：从眉毛高度的头两侧几乎水平伸出的大尖叶，耳面朝前，正面看是一整片浅粉。
  //
  // 这里错过两次，都是错在朝向而不是形状：第一版做成向头顶上翘的小叶片，
  // 第二版过度纠正成朝正前方伸的喇叭、正面直接看不见耳朵。
  // 正面特写（04-image-83）与侧面（05-image-84）合起来才定得住：
  // 耳朵主轴朝外、只带约 20 度朝前，耳尖略上翘。
  for (const side of [-1, 1]) {
    const earGroup = new THREE.Group();
    // 耳根要挪到头骨半宽（0.38）之外一点，否则大半只耳朵埋在脑袋里、只露出个尖
    // 耳根高度对齐眼睛而不是眉毛：架在额头两侧时整个头看着像戴了顶帽子
    earGroup.position.set(side * 0.44, 0.10, -0.10);
    // z 把主轴从朝上扳成朝外并留约 25 度上翘，y 再把它带向**后**方。
    // 这里的符号很容易搞反，而搞反了在正面图上几乎看不出来 —— 只有侧脸会露馅：
    // 朝前时侧脸上耳朵是一片正对镜头的粉色圆盘，
    // 朝后才是原片那样只露出耳背的轮廓（耳朵长在角的后下方、朝后外张开）。
    // -0.34 是正面和侧面两头拉扯下的平衡点：再朝后侧脸更干净，但正面耳朵会缩成一条边，
    // 而原片正面特写里耳朵是很显眼的两片。
    //
    // z 从 -1.15 抬到 -0.78：-1.15 是 66 度，只给耳朵留了 24 度的上翘，几乎是水平外伸。
    // 正面特写 `scene_31_milk_papa.jpg` 里量，耳根到耳尖的方向是朝外上约 50 度 ——
    // 耳朵和角一起在头顶两侧张成一个 V 字，这个 V 是成年牛最好认的剪影。
    // 水平外伸时那个 V 塌成了一条横线，剪影一下变成"戴了顶帽子"。
    // y 向从 0.22 转到 0.7 弧度：耳朵是压扁的旋转体，耳面几乎朝正前时，
    // 侧脸机位下只能看到一条薄边 —— 原片的侧脸里耳朵是一片很清楚的浅色尖叶。
    // 转到 40 度是两头兼顾：正面还剩八成宽度，侧面能露出六成
    // y 的 -0.45 是正面和侧面拉扯下的平衡点，两头都试到过头过：
    // -0.34 时侧脸上耳朵是一片正对镜头的粉盘（原片侧脸只露耳背轮廓）；
    // -0.70 时侧脸干净了，但正面特写里耳朵缩成两条边，而原片正面里它是很显眼的两片。
    // 这一个参数同时决定两张图，改它必须两张一起看。
    earGroup.rotation.set(0, side * -0.45, side * -0.78);
    head.add(earGroup);

    // 形状是圆钝的叶片而不是尖三角：锥体在特写下尖得像犬耳，原片的耳尖是圆的。
    // 扁球沿朝外的轴拉长、再压薄，就是这个形状。
    //
    // 尺寸按正面特写重新标定过：耳尖伸出头轮廓约头宽的 30%，之前做到了 55%，
    // 一对大耳朵扣在小脸上，整个头看着像戴了顶帽子
    // 形状必须**收成尖**。之前用压扁的球，正面看是两片浅色圆盘，
    // 而原片（`04-image-83.png` 正面、`scene_31_milk_papa.jpg` 正面特写）里
    // 牛耳是明显的尖叶：耳根宽、往上收成一个尖，边缘还微微外鼓。
    // 旋转体的轮廓自己带弧度，末端收到接近零就是那个尖，
    // 球体无论怎么缩放都只能得到钝头。
    // 耳廓要**比身体浅**，这点比形状更决定"侧面看不看得见耳朵"。
    // 之前直接复用身体的 skin，耳朵在侧脸机位下是橙色压在橙色上，
    // 尺寸再对也只能读成头上的一个小鼓包 —— 原片的牛耳明显是一片浅色。
    // 往白里提 30%（不是换一个固定颜色）：这样每个角色的耳朵都跟着各自的体色走，
    // 牛爸爸的棕、牛妈妈的金黄都不会串味。
    const earSkin = furMat(
      new THREE.Color(preset.body).lerp(new THREE.Color(0xffffff), 0.3).getHex(),
      jank,
      (preset.body % 97) + 5,
    );
    const shell = spindle(COW_EAR, earSkin, seg);
    shell.scale.set(1, 1, 0.42);
    earGroup.add(shell);

    // 内耳明显小于外壳，让耳朵边缘留出一圈体色包边 —— 原片正面看是"橙框粉心"，
    // 内耳做到几乎等大就成了两片薄粉纸。
    // 前移量要略大于外壳的半厚（0.16×0.42≈0.067）：小于它内耳会埋进壳里只剩一丝粉边，
    // 刚好等于它两个曲面互相穿插，粉边被啃出锯齿状的破洞
    // 内耳整体缩小而不是只缩半径：等高的话粉色会从耳尖顶出去，
    // 正面看是耳朵上插了一根粉刺。缩到七成高、并往前挪出外壳的半厚
    // 内耳要占满耳廓的绝大部分。缩到六成时侧脸机位下整只耳朵是橙色对橙色，
    // 跟身体糊成一片 —— 表现出来就是"侧面没有耳朵"。
    // 原片的牛耳是朝前外张开的，侧脸看到的主要就是耳内那片浅色，
    // 所以浅色区必须够大才读得出这是一只耳朵。
    // 留 0.86 而不是顶满：耳廓边缘要剩一圈橙色的厚度，否则耳朵变成一片贴上去的粉纸。
    const inner = spindle(COW_EAR, mat(COLORS.earInner, jank), seg);
    inner.scale.set(0.86, 0.88, 0.26);
    inner.position.set(0, 0.006, 0.042);
    earGroup.add(inner);
  }

  if (preset.horns) {
    const sharp = preset.hornStyle === 'sharp';
    const hornMat = new THREE.MeshLambertMaterial({
      map: sharp
        ? hornTexture(COLORS.hornPale, COLORS.hornPaleSpot)
        : hornTexture(COLORS.horn, COLORS.hornSpot),
      flatShading: jank.flatShading,
    });
    for (const side of [-1, 1]) {
      head.add(buildHorn(side, hornMat, seg, { sharp, lengthScale: sharp ? 1.5 : 1 }));
    }
  }

  // 眼睛与眉毛。眉毛是两条深灰粗斜线，看上去像直接画在脸上
  const eyes = [];
  const tears = [];
  for (const side of [-1, 1]) {
    // 眼睛长在头骨的前侧面并朝斜外方，而不是像贴纸一样拍在脸的正前方。
    // 这一条同时解决两个方向的毛病：摆正对前方时，斜侧机位下瞳孔会连着眼白
    // 整颗浮到脸轮廓外；而单纯往里塞，侧脸就只剩一个白点。
    // 顺着头骨侧面摆，两种机位才能同时成立
    // 主角常用正面特写，偏角给小一点，免得瞳孔一直斜看画外；
    // 成年牛多是斜侧和对话镜头，偏角大些更贴合头骨曲面
    const eyeStyle = preset.eyes ?? 'almond';
    const eye = buildEye(eyeStyle, jank, side);
    // z 要跟着头宽走：椭球在眼睛那个 x 上的表面高度随半宽变化，
    // 头一放宽表面就朝前推了约 0.03，正好等于眼白的半厚 —— 上一版头加宽后
    // 两只眼睛整个陷进头骨、正面只剩两道眉毛。
    //
    // y 从 0.04 抬到 0.168：在正面特写上量，眼睛中心落在**头顶往下 32% 头高**处，
    // 也就是明显偏上；之前落在 47%，几乎在脸的正中间，于是额头上方空出一大片，
    // 整个头读成了一颗光溜溜的球。眼睛的高度是全脸的第二基准（第一是头宽）：
    // 它一低，眉毛、吻部上缘、耳根会跟着一起被摆低，而每一处单独看都"差不多对"。
    // x 从 0.16 拉到 0.24：正面量下来单只眼睛中心离脸中线 0.29 头宽、两眼内缘相距
    // 0.33 头宽，之前两只眼睛挤在鼻梁上方、外侧空出半张脸。
    // z 不再手工试：直接从 skullFrontZ 取该处的头骨前表面，再退回眼白的半厚。
    // 这一项手工试过好几轮，因为"眼睛浮在脸外"和"眼睛陷进头骨"在并排图上
    // 都只表现为"眼睛不对"，而两者要往相反方向改；而且每次动头宽或头的方度
    // 都得整套重试一遍。
    const eyeX = side * 0.225;
    const eyeY = 0.108;
    eye.position.set(eyeX, eyeY, frontZ(eyeX, eyeY) - 0.016);
    eye.rotation.y = side * (eyeStyle === 'round' ? 0.24 : 0.4);
    // 外角高、内角低。原片的眼睛是斜着的，水平摆放时那股愠怒的神态就丢了一半，
    // 光靠眉毛补不回来 —— 眉和眼的倾斜要同向，否则表情会读成困惑。
    eye.rotation.z = side * -0.15;
    head.add(eye);
    eyes.push(eye);

    // 眉毛：内低外高的挑眉。斜的方向一度做反了，出来是耷拉的八字眉、
    // 表情从原片那种"愠怒中带着呆"变成了纯粹的委屈。
    // 粗细也收窄了一档：上一版在特写里像两条黑胶带
    // 细长而不是短粗：原片的眉毛是一道几乎和眼睛等长的细线，
    // 眉与眼之间空着一大段脸。做粗做短就成了两块黑胶带
    // 倾角是这张脸表情的全部：原片的挑眉有二十多度，正面特写上一眼就读得出"愠怒"。
    // 之前给到 0.24 弧度看似不小，配上眉毛本身的长度后在画面上只剩下十来度，
    // 远看是两条平的黑线，表情就从愠怒塌成了呆。
    // 眉毛是**弯的**，拆成内外两段折线来近似。
    //
    // 原片（`04-image-83.png`）的眉是一道内端低平、外端上挑的弧；用单根直条时
    // 无论倾角给多少都只能在"平"和"斜"之间选一个：给小了没表情，
    // 给大了成了两道 V 形的怒眉，那是另一种情绪。折成两段就能同时做到内平外挑。
    //
    // 粗细在两张图之间来回改过：正面特写上眉毛细，双牛中景（`09`）上却是一道很粗的
    // 深褐斜线。差别是距离 —— 中景那张才是成片里的常见景别，按它定。
    //
    // 长度按 `screenshots/scene_31_milk_papa.jpg` 重标过一次，翻了一倍多：
    // 眉长占头宽 35%，内端离脸的中线只有 0.10 头宽（几乎在鼻梁上方碰头），
    // 外端到 0.44 头宽（贴着头的侧轮廓）。之前外端只到 0.25 头宽，
    // 两条眉毛缩在脸中央、外侧空出一大片脸颊 —— 那对眉毛读上去是"皱着的眉心"，
    // 而原片是"从眉心一直挑到太阳穴"的两道长弧，气质完全不同。
    // 整体倾角 16 度（之前按中景图估的二十多度偏大了）。
    //
    // 折成两段那一版的毛病不在长度也不在倾角，在**接缝**：两段的倾角只差 0.06 弧度，
    // 拼接处仍然折出一个看得见的尖角，于是整条眉读成两把黑楔子而不是一道弧。
    // 把 `screenshots/scene_31_milk_papa.jpg` 的眉毛单独放大到 1140px 宽再量，
    // 原片是一条 **S 形**：内 1/3 近乎水平（0.088→0.163 头宽只升 0.012）、
    // 中段抬到 24 度、外 1/3 又转平。少一个拐点的两段直条无论怎么调都出不来这个形状，
    // 所以改成沿采样点走的一根管子。采样点见 research/hd-reference.md 的正面比例表，
    // 一律以头宽 W 为 1、从头顶往下计。
    //
    // z 不再逐个写死：从 skullFrontZ 算出该处的头骨前表面。头宽、方度或者头高一变，
    // 眉毛自动贴回脸上 —— 写死 z 的那一版，每次动基准量都要把眉毛重新试一遍，
    // 而"眉毛悬在脸外"和"眉毛埋进头骨"在并排图上都只表现为"眉毛不对"。
    const browMat = mat(COLORS.brow, jank);
    const W = halfW * 2;
    const brow = new THREE.CatmullRomCurve3(
      [
        [0.088, 0.280],
        [0.130, 0.276],
        [0.163, 0.268],
        [0.202, 0.251],
        [0.241, 0.229],
        [0.286, 0.213],
        [0.338, 0.204],
        [0.383, 0.202],
      ].map(([fx, fdown]) => {
        const x = fx * W;
        const y = SKULL_R - fdown * W;
        // 埋进表面 0.4 个自身半径：整根压在表面上时侧脸机位下眉毛会飘在轮廓外，
        // 完全埋进去又只剩一条虚线
        return new THREE.Vector3(side * x, y, frontZ(x, y) - 0.008);
      }),
    );
    // 内端粗 0.029 W、外端收到 0.016 W，末端是个尖（原片实测）
    head.add(taperedTube(brow, 0.0125 * (W / 0.857), 0.007 * (W / 0.857), 20, 6, browMat));

    const tear = buildTear(jank);
    tear.position.set(side * 0.17, -0.05, 0.44);
    tear.visible = false;
    head.add(tear);
    tears.push(tear);
  }

  const limbs = { arms: [], legs: [] };
  if (preset.bipedal) {
    // 直立形态长着一双人手 —— 原片最著名的违和点，必须保留
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      // 肩点挪到躯干轮廓之外：贴着躯干装的话手臂整条陷进身体，
      // 三视图里只能看到底下露出的两只手。
      // 躯干横向放宽到 1.3 之后这里必须跟着外移，否则又被躯干吞回去 ——
      // 躯干和手臂的尺寸是一对，改一个必须同时校另一个。
      // 阈值是躯干的实际半宽（0.5 × 1.3 = 0.65）加上手臂自身半径：
      // 第一次只挪到 0.6，还在 0.65 以内，三视图里依然只有两只手露在裙摆下面。
      arm.position.set(side * 0.72, 1.46, 0.04);
      const upper = capsule(0.105, 0.44, seg, skin);
      upper.position.y = -0.28;
      arm.add(upper);
      // 手是浅色的，与身体形成强对比，看着像戴了白手套
      const hand = sphere(0.13, seg, extremityMat);
      hand.position.y = -0.58;
      hand.scale.set(1, 0.85, 0.7);
      arm.add(hand);
      for (let f = 0; f < 4; f++) {
        const finger = capsule(0.028, 0.1, 6, extremityMat);
        finger.position.set(-0.06 + f * 0.04, -0.72, 0.02);
        arm.add(finger);
      }
      arm.rotation.z = side * 0.3;
      body.add(arm);
      limbs.arms.push(arm);
    }
    for (const side of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(side * 0.2, 0.77, 0);
      const thigh = capsule(0.13, 0.62, seg, skin);
      thigh.position.y = -0.34;
      leg.add(thigh);
      const hoof = sphere(0.15, seg, extremityMat);
      hoof.scale.set(1, 0.6, 1.25);
      hoof.position.y = -0.68;
      leg.add(hoof);
      body.add(leg);
      limbs.legs.push(leg);
    }
  } else {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Group();
        leg.position.set(sx * 0.26, 0.62, sz * 0.3);
        const shank = capsule(0.11, 0.42, seg, skin);
        shank.position.y = -0.28;
        leg.add(shank);
        const hoof = sphere(0.13, seg, extremityMat);
        hoof.scale.set(1, 0.55, 1.2);
        hoof.position.y = -0.56;
        leg.add(hoof);
        body.add(leg);
        limbs.legs.push(leg);
      }
    }
  }

  // 尾巴自然垂在身后。直立形态原来给的是 +0.3，等于把尾巴朝前上方翘起来，
  // 侧视图里成了从屁股后面竖起的一根棒
  const tail = capsule(0.045, 0.5, 8, skin);
  tail.position.set(0, preset.bipedal ? 0.85 : 0.82, preset.bipedal ? -0.42 : -0.52);
  tail.rotation.x = preset.bipedal ? -0.34 : -0.5;
  body.add(tail);

  root.scale.setScalar(preset.scale);
  return { root, body, head, eyes, tears, limbs, bipedal: preset.bipedal };
}

/**
 * 豹拉的耳朵轮廓：[沿耳轴位置, 半径]。根部埋进头骨，末端收成圆头而不是尖点。
 * 依据是 `06-image-85.png` 里两只耳朵的**圆钝耳尖**和微微外鼓的边。
 */
/**
 * 牛耳的旋转体轮廓：[沿耳轴的位置, 半径]。
 *
 * 耳根附近先鼓起来再一路收到几乎零，就是原片那种"宽根尖梢"的尖叶。
 * 末端留 0.004 而不是 0：收到整零会让端头的三角形退化，
 * computeVertexNormals 算出 NaN 法线，那一圈会渲成黑边。
 */
const COW_EAR = [
  [-0.075, 0.055],
  [-0.02, 0.105],
  [0.05, 0.115],
  [0.12, 0.098],
  [0.185, 0.068],
  [0.235, 0.032],
  [0.265, 0.004],
];

const LEOPARD_EAR = [
  [-0.06, 0.08],
  [0.0, 0.095],
  [0.06, 0.083],
  [0.11, 0.064],
  [0.15, 0.04],
  [0.175, 0.017],
  [0.185, 0.003],
];

/**
 * 豹拉。
 *
 * 依据 `research/zalora/06-image-85.png` 重做过一次，之前那版几乎每项都不对：
 * 圆脑袋配两只小圆耳、土黄配几十颗孤立的圆斑、胸口一块矩形白板、没有吻部也没有獠牙。
 *
 * 原片的豹拉是：方脑袋、头顶两只尖三角耳（耳内浅粉）、明亮的柠檬黄配深褐环状玫瑰斑、
 * 胸腹一整块浅灰白的长椭圆、脸中下部一小块粉褐吻部，嘴角还露着两颗白獠牙。
 */
export function buildLeopard(jank) {
  const seg = jank.geometrySegments;
  // 斑纹走贴图而不是几何体，斑点才会跟着表面走。
  // 躯干和头分两份材质：胶囊的 UV 在竖直方向拉得厉害，而立方体每个面都铺满一张，
  // 共用一份贴图的话身体上是竖条纹、头上是几颗巨斑，得各自调重复次数才能对齐斑点大小。
  const leopardSkin = (rx, ry) => {
    const map = leopardTexture();
    map.repeat.set(rx, ry);
    return new THREE.MeshLambertMaterial({ map, flatShading: jank.flatShading });
  };
  // 重复次数决定斑点在画面上的大小。原片的玫瑰斑又小又密，
  // 一圈直径大约只有头宽的十分之一，铺稀了看着像长了痘
  // 重复次数再提一档：原片的斑是又小又密的一层，4.6 时单颗斑在半身景里
  // 有指甲盖那么大，稀稀拉拉几十颗，读上去更像长了几块褐斑
  const skin = leopardSkin(6.0, 6.2);
  const headSkin = leopardSkin(2.5, 2.4);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // 躯干要粗：原片的豹拉是个敦实的圆桶，细腰会立刻变成拟人玩偶
  const torso = capsule(0.52, 0.66, seg, skin);
  torso.position.y = 1.14;
  body.add(torso);

  // 胸腹是一整块浅灰白的长椭圆，贴在躯干前面。矩形板太硬，原片是柔和的椭圆边界
  // 这块**不是平涂**：原片胸腹的浅灰白上带着和身上同样明显的毛流，
  // 用纯色渲出来是一枚贴在肚子上的塑料蛋。豹拉的毛质感比牛强得多，
  // 所以对比度给得比牛的 0.14~0.38 更高。
  const belly = sphere(0.3, seg, modulatedMaterial(
    COLORS.leopardBelly,
    furTexture(19, { contrast: 0.34 + 0.16 * jank.proportionError }),
    jank.flatShading,
  ));
  // z 要压过躯干半径（0.52）减去自身半深，否则这块板整个埋在躯干里、正面根本看不到
  // 原片这块是一片**窄而长**的椭圆，从胸口一直吊到腹下；
  // 做宽了就成了围在肚子上的一块围兜
  belly.scale.set(0.7, 1.62, 0.46);
  belly.position.set(0, 1.18, 0.44);
  body.add(belly);

  const head = new THREE.Group();
  // 头加高、五官按原片比例下移之后必须整体抬起来：
  // 躯干胶囊的顶在 y=1.99，头原来坐在 1.98，等于下半张脸一直泡在胸腔里。
  // 眼睛还露在外面（在头的六成高处），吻部和獠牙（八成半、九成五）却整块被吞掉 ——
  // 三视图里表现为"脸上只剩两只眼睛"，而在成片的中景里几乎看不出来
  head.position.y = 2.16;
  body.add(head);

  // 方脑袋，而且很大 —— 原片豹拉的头几乎和肩同宽，圆球会立刻变成泰迪熊。
  //
  // 但它不是个立方体：用四棱台（四段的圆柱）而不是 box，转 45 度让一个面正对镜头。
  // 纯 box 的四条竖直边会让脸读成一块贴了豹纹的板子。
  //
  // 关键是**最宽处在颧骨、上下都收**，要两段棱台才做得出来。
  // 上一版只有一段、而且是上宽下窄（顶 0.53、底 0.43），头顶就是整颗头最宽的地方，
  // 正面看是一个倒梯形的板子，耳朵直接长在两个尖角上。
  //
  // 在 `06-image-85.png` 上量：头高 390px、最宽（颧骨处）352px，高宽比 1.11；
  // 两耳之间的头顶宽只有最宽处的 0.71，耳根到颧骨之间是一段很明显的斜切。
  // 上一版的高宽比是 0.91 —— 差得不算离谱，但缺的就是这段斜切，
  // 所以侧上方的机位下整颗头是一块方板。
  //
  // 注意四棱柱转 45 度之后，正面轮廓宽是 √2·R 而不是 2R：
  // 按 2R 估会把头当成比实际宽一倍半，然后误判成"头太大"去砍别的尺寸。
  const cheekY = -0.058;
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.53, 0.5, 4), headSkin);
  crown.rotation.y = Math.PI / 4;
  crown.scale.z = 0.84;
  crown.position.y = cheekY + 0.25;
  head.add(crown);

  const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.53, 0.42, 0.33, 4), headSkin);
  jaw.rotation.y = Math.PI / 4;
  jaw.scale.z = 0.84;
  jaw.position.y = cheekY - 0.165;
  head.add(jaw);

  // 吻部：脸中下部一块粉褐，明显**凸出**脸面。
  // 之前中心正好压在头骨前表面上、进深又压到 0.7，等于是贴了一片粉色补丁，
  // 脸整体是平的。原片这块是鼓出来的一坨，脸的立体感一半来自它。
  // 尺寸按 `06-image-85.png` 重新标定：吻部投影 83×62px、头宽 352px，
  // 即宽占头宽的 0.24、高占 0.18。上一版做到 0.30×0.20，半身景里这块粉褐
  // 几乎顶到两只眼睛，整张脸成了猪脸
  const snout = sphere(0.125, seg, mat(COLORS.leopardMuzzle, jank));
  snout.scale.set(1.0, 0.72, 0.86);
  snout.position.set(0, -0.262, 0.3);
  head.add(snout);

  // 嘴：吻部下沿一道深色横缝。原片这道缝很显眼，是"这张脸在笑"的全部来源；
  // 少了它吻部下面是一片空白的黄
  const mouth = box(0.2, 0.022, 0.05, mat(0x4a3524, jank));
  mouth.position.set(0, -0.352, 0.35);
  mouth.rotation.z = -0.1;
  head.add(mouth);

  // 两颗朝下的白獠牙，从吻部下沿露出来 —— 这是豹拉最好认的一处。
  // 位置要落在吻部**下前方的表面之外**：摆在吻部中心深度上会被整颗吻部吞掉，
  // 之前只露出三分之一个尖，半身景里根本看不见。
  // 但尺寸给大了：原片獠牙只有 8×14px，是头宽的 0.04，而上一版做到 0.094 ——
  // 两倍多，半身景里像两根往下扎的钉子，把小豹读成了野猪
  for (const side of [-1, 1]) {
    const fang = cone(0.016, 0.05, 6, mat(0xf4f0e4, jank));
    fang.position.set(side * 0.042, -0.328, 0.37);
    fang.rotation.x = Math.PI;
    head.add(fang);
  }

  const eyes = [];
  for (const side of [-1, 1]) {
    // 三角耳立在头顶两侧，但**耳尖是圆钝的**。
    //
    // 用三棱锥做过一版，特写下是两根笔直的尖刺，像王冠上的角；
    // 而放大 `06-image-85.png` 的耳朵能看到耳尖明显是圆的、两条边还微微外鼓。
    // 所以改用旋转体：轮廓自己带弧度，末端收成一个圆头而不是一个点。
    //
    // 尺寸也砍了一大截：原片耳根宽 79px、耳高 62px，对头宽 352px 就是 0.22 和 0.18；
    // 上一版做到 0.51 和 0.40，是原片的两倍多，一对大耳朵扣在头上像猫咪头箍。
    // 耳根要贴着头顶（头顶在 y=0.442）而不是压到头骨中段：
    // 摆到 0.36 时耳朵有三分之二埋在脑袋里，只剩一个小尖露在外面
    const ear = spindle(LEOPARD_EAR, headSkin, seg);
    // spindle 默认把轴放倒到 z，这里要它立着，所以把那个 π/2 收回来
    // 尺寸上一版按"耳根宽 0.22 头宽、耳高 0.18"砍到了这里，结果在成片和半身景里
    // 整对耳朵只剩头顶两个几乎看不见的小凸起 —— 量出来的那两个数是**露在头轮廓外**
    // 的部分，而耳根有一大截是埋在脑袋里的，照着量出来的数做，露出来的就只有零头。
    // 放大到 1.55 倍并把耳根挪到头顶的两个角上，露出来的部分才对得上原片。
    ear.rotation.set(0, 0, side * 0.3);
    ear.scale.set(1.55, 1.55, 0.5);
    ear.position.set(side * 0.285, 0.4, -0.01);
    head.add(ear);

    // 内耳整体缩小，不是只缩半径：只把半径按 swell 收窄的话内耳和外耳一样高，
    // 粉色会从耳尖顶出来，侧视图上是头顶正中立着一根粉色的刺。
    // 缩到 0.72 高还不够 —— 耳朵是压扁的旋转体，越靠近耳尖越薄，
    // 内耳只要有一点点厚度就会从耳尖那一段的前面穿出来。
    // 收到半高、并且贴在耳根那一段（那里外壳最厚），粉色才只在耳朵下半部露出来，
    // 这也正是原片 `06-image-85.png` 里内耳的位置
    const earInner = spindle(LEOPARD_EAR, mat(COLORS.leopardEarInner, jank), seg);
    earInner.rotation.set(0, 0, side * 0.3);
    earInner.scale.set(0.78, 0.78, 0.24);
    earInner.position.set(side * 0.285, 0.4, 0.036);
    head.add(earInner);

    // 眼睛是黑色的横杏仁，内眼角露一小块白。
    // 尺寸按头宽（0.74）标定：原片一只眼横向只占头宽的一成半左右，
    // 之前做到两成三，配上那颗白点，半身景里两只眼睛像两颗贴上去的塑料纽扣。
    // 眼球要**鼓出脸面**，不是压成一片贴在脸上：原片豹拉的眼睛是两颗从脸上凸出来的
    // 黑球，内眼角带一块很显眼的白。之前 z 向压到 0.4 又埋在头骨表面里，
    // 五官全落在同一个平面上，整张脸像印上去的。
    const eye = new THREE.Group();
    // 眼白是**外**眼角的一牙月，不是眼球前面另贴的一颗白球。
    //
    // 之前错了两处，合起来把两只眼睛读成了两颗塑料纽扣：
    // 一是位置放在了内眼角（side * -0.043）—— 放大 `06-image-85.png` 看，
    //    左右两只眼的那片白都在**远离鼻子**的一侧；
    // 二是它顶在眼球前面（z=0.03，几乎与眼球最前点齐平），于是这块白离镜头最近、
    //    在半身景里被放得最大最亮。
    //
    // 改法不是把白球挪个位置就完事：小球贴在大球侧面，要么被吞掉、要么顶出来，
    // 两头都不对。这里反过来 —— **白的是整只眼的杏仁形底片**，
    // 深色眼球压在它上面并朝内眼角偏一点，露出来的那一牙就正好在外眼角。
    //
    // 颜色也不是纯白：原片实测 #bebba7，是带暖调的米灰。COLORS.eyeWhite（#fdfdfa）
    // 是给牛的眼白用的，直接拿来用会在黄脸上打出两个高光点
    const white = sphere(0.066, 16, mat(0xd8d3bd, jank));
    white.scale.set(1.22, 0.76, 0.3);
    white.rotation.z = side * 0.12;
    eye.add(white);

    const ball = sphere(0.058, 16, mat(COLORS.pupil, jank));
    ball.scale.set(1.16, 0.82, 0.62);
    ball.position.set(side * -0.016, 0.002, 0.014);
    eye.add(ball);
    // 两眼间距按原片量：瞳距 135px 对头宽 352px，即各偏离中线 0.19 个头宽。
    // 头宽 0.75 折下来是 ±0.143，之前的 ±0.16 稍宽了一点
    eye.position.set(side * 0.145, -0.05, 0.322);
    head.add(eye);
    eyes.push(eye);

    // 猎豹泪痕（原片把花豹斑纹和猎豹泪痕混在了一起，品种矛盾，照抄）。
    // 是脸上一道浅浅的深色纹路，不是挂在眼下的黑条 —— 做长做黑会变成两行眼泪。
    // 位置要在眼下、吻部**外**侧：压到吻部同一深度上会和吻部打架，
    // 在特写里看着像脸上插了根棕色的棍
    const streak = box(0.028, 0.12, 0.02, mat(0x6b5228, jank));
    streak.position.set(side * 0.185, -0.15, 0.285);
    streak.rotation.z = side * -0.16;
    head.add(streak);
  }

  const limbs = { arms: [], legs: [] };
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.5, 1.42, 0.02);
    const upper = capsule(0.095, 0.46, seg, skin);
    upper.position.y = -0.3;
    arm.add(upper);
    const paw = sphere(0.12, seg, skin);
    paw.position.y = -0.6;
    arm.add(paw);
    arm.rotation.z = side * 0.22;
    body.add(arm);
    limbs.arms.push(arm);

    const leg = new THREE.Group();
    leg.position.set(side * 0.24, 0.78, 0);
    const thigh = capsule(0.125, 0.58, seg, skin);
    thigh.position.y = -0.35;
    leg.add(thigh);
    const foot = sphere(0.14, seg, skin);
    foot.scale.set(1, 0.6, 1.3);
    foot.position.y = -0.66;
    leg.add(foot);
    body.add(leg);
    limbs.legs.push(leg);
  }

  const tail = capsule(0.05, 0.8, 8, skin);
  tail.position.set(0, 1.0, -0.45);
  tail.rotation.x = -0.4;
  body.add(tail);

  return { root, body, head, eyes, tears: [], limbs, bipedal: true };
}

/**
 * 草蛇（小绳头）。
 *
 * 依据 `research/zalora/08-image-87-edited.png` 重做：原片的蛇是一条**粉肉色的扁带**，
 * 横截面宽而薄、明显是被拉伸过的平面，背上压着一条深绿带白横纹的鳞带，
 * 前段高高立起呈 S 形。之前做的是一串橄榄绿小球，看着像毛毛虫。
 *
 * 爬行动作被观众吐槽像"黄鳝在陆地上无效挣扎"，所以身体分段保留，交给动画去扭。
 */
export function buildSnake(jank) {
  const seg = Math.max(6, Math.round(jank.geometrySegments / 2));
  const skin = mat(COLORS.snakeBody, jank);
  const scaleMat = mat(COLORS.snakeScale, jank);
  const stripeMat = mat(COLORS.snakeStripe, jank);
  const root = new THREE.Group();
  const segments = [];

  // 身体沿一条曲线铺，每一节都转向切线方向。
  // 只按等距摆放而不转向的话，抬头那几节的高度差会超过节本身的厚度，
  // 蛇就断成一串悬空的方块。
  // 抬头那一段要**近乎垂直**，而且要够高。
  // 原片（`08-image-87-edited.png`）的蛇是从贴地的身子上直挺挺竖起一根脖子、
  // 头悬在半空的；之前只抬到 0.58 且一路是缓坡，出来是一条趴在地上拱背的蛇，
  // 完全没有"立起来"的读感 —— 而立起来正是这个角色的全部辨识度。
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.3, 1.16, 0.44),
    new THREE.Vector3(0.3, 0.9, 0.42),
    new THREE.Vector3(0.28, 0.62, 0.36),
    new THREE.Vector3(0.2, 0.34, 0.22),
    new THREE.Vector3(0.06, 0.1, 0.02),
    // 贴地段的高度等于身体的半厚，蛇腹才刚好压在地面上而不是浮着
    new THREE.Vector3(-0.06, 0.036, -0.36),
    new THREE.Vector3(-0.22, 0.036, -0.76),
    new THREE.Vector3(-0.08, 0.036, -1.16),
    new THREE.Vector3(0.16, 0.036, -1.52),
    new THREE.Vector3(0.28, 0.036, -1.9),
    new THREE.Vector3(0.16, 0.036, -2.2),
  ]);

  const COUNT = 26;
  // 每节沿切线方向留 35% 余量，转弯处才不会裂开
  const nodeDepth = (curve.getLength() / COUNT) * 1.35;
  const tip = new THREE.Vector3();
  for (let i = 0; i < COUNT; i++) {
    const t = i / (COUNT - 1);
    const node = new THREE.Group();
    curve.getPointAt(t, node.position);
    node.lookAt(tip.copy(node.position).add(curve.getTangentAt(t)));

    const w = 0.23 * (1 - t * 0.5);
    node.add(box(w, 0.07, nodeDepth, skin));
    // 背上的鳞带比身体窄，两侧露出粉边。
    // 宽度按 `08-image-87-edited.png` 的贴地段重新量：绿带在体宽里占到七成上下，
    // 两侧各留一条约 0.15 体宽的粉边。之前给到 0.6，粉边宽得像给蛇镶了两道边
    const back = box(w * 0.7, 0.028, nodeDepth, scaleMat);
    back.position.y = 0.038;
    node.add(back);
    // 白横纹要**密**。原片贴地那一段上，浅色横纹的间距只有体宽的一半左右，
    // 一节一节几乎连成竹节；之前每三节才画一条、每条又占到节深的三成，
    // 出来是零星几块大白斑，读上去像蛇身上掉了漆。
    // 每节两条是按"间距 ≈ 半个体宽"反推的：节距约 0.16、体宽 0.23。
    for (const k of [-1, 1]) {
      const stripe = box(w * 0.72, 0.03, nodeDepth * 0.22, stripeMat);
      stripe.position.set(0, 0.04, k * nodeDepth * 0.25);
      node.add(stripe);
    }

    root.add(node);
    segments.push(node);
  }

  // 头是块深绿的扁板，顶上有白斑，两侧一对小黑眼
  // 曲线是从头画到尾的，所以 t=0 处的切线指向身体后方，
  // 直接拿它当朝向会让蛇头朝下扎进地里
  const head = new THREE.Group();
  curve.getPointAt(0, head.position);
  head.lookAt(tip.copy(head.position).sub(curve.getTangentAt(0)));
  head.translateZ(0.09);
  head.add(box(0.2, 0.085, 0.24, scaleMat));
  const blotch = box(0.08, 0.095, 0.1, stripeMat);
  blotch.position.set(0, 0.005, -0.02);
  head.add(blotch);
  for (const side of [-1, 1]) {
    const eye = sphere(0.024, 8, mat(COLORS.pupil, jank));
    eye.scale.set(1, 1, 0.7);
    eye.position.set(side * 0.075, 0.025, 0.1);
    head.add(eye);
  }
  root.add(head);

  // 原片里草蛇比牛小但绝不细弱，是一条相当粗的带子；不放大的话中景里只剩一小片粉色
  root.scale.setScalar(1.25);
  return { root, body: root, head, eyes: [], tears: [], limbs: { arms: [], legs: [] }, segments, bipedal: false };
}

/**
 * 云玎的侧视轮廓：[沿身体轴的位置, 半径]。
 *
 * 按 `03-image-82.png` 定：胸口最鼓、往尾部收成一个尖，前端也收窄接到脖子上。
 * 在那张图上量，身体投影约 240×320px，而单只翅膀伸出去 225px ——
 * 翅膀几乎和身体一样长，说明身体本身是**沿轴延伸**的纺锤而不是球。
 */
const LARK_PROFILE = [
  [-0.4, 0.011],
  [-0.3, 0.077],
  [-0.18, 0.147],
  [-0.055, 0.199],
  [0.055, 0.218],
  [0.165, 0.208],
  [0.265, 0.167],
  [0.34, 0.096],
  [0.385, 0.011],
];

/**
 * 翅膀的侧视轮廓。用旋转体而不是圆锥：
 * 圆锥的根部是一个直上直下的圆盘，插在身体上会在翼根切出一道生硬的角，
 * 三视图的侧面看是一片鱼鳍。原片的翼根是鼓的、往翼尖才慢慢收细。
 */
const LARK_WING = [
  [-0.03, 0.022],
  [0.03, 0.082],
  [0.14, 0.122],
  [0.3, 0.125],
  [0.45, 0.112],
  [0.6, 0.086],
  [0.73, 0.048],
  [0.82, 0.004],
];

const LARK_HEAD_R = 0.14;

/**
 * 云玎。
 *
 * 依据 `research/zalora/03-image-82.png`。上一版几乎每一项都不对，
 * 而且错的方式很有代表性 —— 它是照着"红色 + 小鸟"这个印象拼的，
 * 没有一个尺寸是从原片上量的：
 *
 * - 身体是一颗球，原片是横向延伸的纺锤；
 * - 喙只有 0.42 长还被压扁成 0.58 厚，原片的喙**比整颗头还长**，是这只鸟最好认的一处；
 * - 翅膀是两片朝两侧平摊的三角板，正面看像披了件斗篷，而原片是两根朝后掠的长锥；
 * - 眼睛做成了两个直径 0.124 的白圈（占头宽的 44%），配黑瞳读上去是卡通娃娃眼，
 *   原片是一大片浅色**眼罩**上开一只不大的灰紫色眼；
 * - 腿短到只有 0.16，原片的腿细而长，长度约到身高的三成。
 *
 * 颜色方向本身是对的（红身 + 浅紫灰腹 + 明黄喙 + 橙腿），
 * 那一条早先栽过：照"被吐槽像鸦科"的说法做成过灰褐色 ——
 * 观众吐槽的是**体型和神态**像乌鸦，不是颜色。
 */
export function buildLark(jank) {
  const seg = jank.geometrySegments;
  // 身体走毛皮贴图而不是纯色。原片的云玎表面是明显的颗粒质感（放大 `03-image-82.png`
  // 的红色部分能看到一格一格的低分辨率照片噪点），纯色 Lambert 会让它变成塑料玩具，
  // 站在同样带毛纹的牛旁边尤其突兀
  const skin = furMat(COLORS.larkBody, jank, 41);
  const pale = furMat(COLORS.larkBelly, jank, 53);
  // 喙和腿是光滑的：原片这两处明显比身体干净，是整只鸟仅有的两块"塑料面"
  const beakMat = mat(COLORS.larkBeak, jank);
  const legMat = mat(COLORS.larkLeg, jank);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // 身体前端上扬：原片的云玎不是直立站着，是身体斜向前上方、头再高一截的姿态。
  // 平放的话胸口顶不出来，浅色腹面会全部朝下、正面一点都看不见
  // 身体要比头大出一档：在原片上量，头（含眼罩）高约 200px、身体高约 320px，
  // 头只有身高的 0.63。第一版身体收得太小，读上去是"一颗大头带着一小截身子"
  const torso = spindle(LARK_PROFILE, skin, seg);
  torso.position.set(0, 0.625, 0.02);
  // 注意是在 spindle 已经给的 π/2 上再叠一个抬头角，不是直接赋值 ——
  // 直接写 rotation.x = -0.24 会把 spindle 放倒身体的那个 π/2 覆盖掉，
  // 身体重新立成一颗竖着的纺锤，而腹面浅色带会跟着转到胸前变成一条围兜。
  // 这个错误在成片和剧照里都不容易看出来（竖纺锤的侧影和横纺锤差不太多），
  // 只有把腹部色块摆上去之后才暴露
  torso.rotation.x = Math.PI / 2 - 0.24;
  // 横向略窄于纵向：原片正面身体 240px 宽、320px 高
  torso.scale.set(0.86, 1, 1.02);
  body.add(torso);

  // 腹面浅色带。用同一条 profile 只切出朝下的一个扇区，比另做一个椭球压上去可靠得多：
  // 椭球和纺锤是两个不同的曲面，交界处必然对不齐，浅色块会在腹侧翘起一条边。
  // 分界要硬 —— 原片胸腹那片浅灰紫和红身之间是一刀切的羽区界线，没有过渡。
  //
  // 首尾两个断面要**缩回身体里面**（系数 < 1），中段才浮出表面。
  // 第一版整条都按 1.035 外扩，两端的开口断面就露在体表上，
  // 肩前多出一块白色的直角缺口，像贴了张没裁好的纸。
  const bellyProfile = LARK_PROFILE.slice(1, 8).map(([z, r], i, a) => {
    const edge = Math.min(i, a.length - 1 - i) / 1.2;
    return [z, r * (0.985 + 0.05 * Math.min(1, edge))];
  });
  const belly = spindle(bellyProfile, pale, seg, {
    // phi=0 是正下方。给到 ±70 度：第一版开到 ±78 度、而且是等宽长带，
    // 浅色一路翻到侧腹接近水平线，俯视机位下几乎半只鸟都是白的；
    // 收到 ±60 度又变成身侧一条细白条。lobe 让它两头收尖之后才敢重新放宽
    phiStart: -1.35,
    phiLength: 2.7,
    lobe: true,
  });
  belly.position.copy(torso.position);
  belly.rotation.copy(torso.rotation);
  belly.scale.copy(torso.scale);
  body.add(belly);

  const head = new THREE.Group();
  // 头要高出躯干一截、还要往前送：原片的头和身体之间有明显的颈部凹口，
  // 头压回躯干里就成了一颗带喙的球。
  // 但也不能架得太高：第一版给到 y=0.9/z=0.32，侧视图上后脑和背之间挖出一个深凹口，
  // 头像装在潜望镜上，而原片那段脖子是被羽毛填满的、只留一道浅浅的折
  head.position.set(0, 0.86, 0.28);
  body.add(head);
  head.add(sphere(LARK_HEAD_R, seg, skin));

  // 喉部的浅色兜。原片喙根正下方是一大片浅灰紫，一直连到胸口 ——
  // 只做腹面色带的话，这一片会缺掉，脸和胸之间夹一圈红，正面看像围了条红领巾
  head.add(shellPatch(LARK_HEAD_R + 0.006, pale, seg, Math.PI / 2, 2.0, Math.PI / 2 + 0.62, 1.0));

  // 脖子：把头和躯干前端之间那段补上，而且要**粗**。
  // 少了它斜侧机位能看到头和身体之间的一道缝；细了则是一根插着头的杆
  const neck = capsule(0.125, 0.12, seg, skin);
  neck.position.set(0, 0.76, 0.2);
  neck.rotation.x = 0.8;
  body.add(neck);

  // 喙。这是整只鸟最好认、也是上一版差得最远的一处。
  //
  // 在 `03-image-82.png` 上量，黄色喙的投影是 220×170px，而头骨红色部分只有 200px 宽 ——
  // 而且喙还是朝斜后方（远离镜头）伸的、被透视压缩过，实长只会更长。
  // 这里做到露在头外 0.32，头直径 0.28，即**喙比整颗头还长一点**。
  // 上一版露出来的部分不到头直径的一半，远看就是麻雀的小尖嘴。
  //
  // 断面是**高大于宽**的（原片喙根几乎顶到眼睛下沿、却比脸窄），
  // 做成扁的会变成鸭嘴。
  const beakGroup = new THREE.Group();
  // 喙尖略朝下：原片喙的上缘是一条向前微微下垂的线，平着伸出去像一根胡萝卜。
  // 但 0.07 已经太多了 —— 原片那只喙整体是朝斜上方端着的，垂得明显就成了鹦鹉
  beakGroup.rotation.x = 0.03;
  head.add(beakGroup);

  // 锥底半径要按**露出头骨那一截**的粗细反推，不能按锥底本身：
  // 锥底埋在头心（z=0），到头骨表面（z=0.14）时半径已经收掉了三分之一。
  // 第一版按 0.088 给，出头的地方只剩 0.062，喙成了一根针。
  const beak = cone(0.15, 0.46, 12, beakMat);
  beak.rotation.x = Math.PI / 2;
  beak.scale.set(0.78, 1, 1);
  // 锥底埋进头骨里（z=-0.03 在头心之后），接缝才不会露在脸上
  beak.position.set(0, -0.012, 0.2);
  beakGroup.add(beak);

  // 嘴缝：一片沿着喙的锥形薄板，比喙本身略大一圈，于是在两侧各露出一条随喙收窄的深色线。
  // 用等宽的长条做过一版，喙尖那头会直接穿出黄色轮廓，看着像插了根牙签
  // 深色不能给太重：0x8a5a10 那一版在侧脸上把整只喙从中间切成了上下两截，
  // 而原片的嘴缝只是黄色里一条略暗的边
  const gape = cone(0.156, 0.45, 12, mat(0xc08a1a, jank));
  gape.rotation.x = Math.PI / 2;
  gape.scale.set(0.79, 1, 0.03);
  gape.position.set(0, -0.05, 0.195);
  beakGroup.add(gape);

  // 眼罩 + 眼睛。
  //
  // 原片的眼睛结构是「一大片浅色眼罩里嵌一只不大的眼」，不是「一只带白眼圈的大眼」。
  // 在 `03-image-82.png` 上量：眼罩 129×144px，而眼球本身只有 58×31px ——
  // 眼球占眼罩宽度不到一半、占高度只有五分之一，是一条压得很扁的缝。
  // 上一版把眼圈和眼球做成了同一个尺度（白圈 0.124、瞳孔 0.056），
  // 于是两只眼睛占掉大半张脸，读上去是卡通娃娃而不是原片那种呆滞的鸟。
  const eyes = [];
  const maskPhiOff = 0.46;
  const maskTheta = Math.PI / 2 - 0.14;
  for (const side of [-1, 1]) {
    // phi=0 指向 -x、phi=π/2 指向 +z，所以左右两侧的中心角要镜像着写。
    // 开窗 1.4 弦长约 0.18，正好是头直径的 0.64 —— 与原片量到的 129/200 一致。
    // 第一版开到 1.85×1.5，眼罩几乎裹住整颗头，正面看是一颗白蛋
    const phi = (side > 0 ? Math.PI : 0) - side * maskPhiOff;
    const dir = shellDir(phi, maskTheta);

    // 眼罩是**斜着的长椭圆**，不是圆。做成正圆时（phi/theta 都给 1.12）
    // 脸上是一颗白圆饼配一个小黑点，读上去就是卡通娃娃眼；
    // 而原片那片浅色是从喙根斜向后下方拉出去的一滴水珠形。
    const mask = shellPatch(LARK_HEAD_R + 0.006, pale, seg, phi, 1.5, maskTheta, 0.98);
    mask.quaternion.setFromAxisAngle(dir, side * 0.42);
    head.add(mask);

    const eye = new THREE.Group();
    eye.position.copy(dir).multiplyScalar(LARK_HEAD_R * 0.93);
    eye.quaternion.setFromUnitVectors(FORWARD, dir);
    // 眼球是灰紫色的，不是白的：原片实测眼球 #b0a8eb、眼罩 #a098de，两者只差一点点，
    // 真正读得出来的是里面那颗暗紫色的瞳。用纯白眼球会立刻变成卡通眼。
    // 尺寸按原片眼球/眼罩的比例定：眼球宽占眼罩的 45%、高只占 23%，
    // 而瞳孔又几乎填满眼球（44×27 对 58×33）—— 所以这只眼读上去是一道深色横痕，
    // 只在上缘留一线浅色。做成"小圆瞳配一圈浅眼白"就成了卡通鸟。
    //（这两个颜色暂时写在这里，palette.js 里还没有对应常量）
    const ball = sphere(0.038, 14, mat(0xb9b2d8, jank));
    ball.scale.set(1.05, 0.48, 0.5);
    eye.add(ball);
    const pupil = sphere(0.028, 12, mat(0x2a2033, jank));
    pupil.scale.set(1.05, 0.44, 0.5);
    pupil.position.set(side * 0.004, -0.007, 0.019);
    eye.add(pupil);
    // 眼罩和眼睛都要跟着眼罩的斜向转，否则一只斜的眼罩里嵌一只水平的眼，
    // 看着像眼珠掉出来了
    eye.rotateZ(side * 0.42);
    head.add(eye);
    eyes.push(eye);
  }

  // 头顶后方三根红色小冠羽。放大 `03-image-82.png` 的头顶能看到三片朝后上方翘的红尖片 ——
  // 面积很小但很显眼，少了它头顶就是一个光溜溜的球
  for (let i = 0; i < 3; i++) {
    const quill = cone(0.019, 0.085, 5, skin);
    quill.scale.set(1, 1, 0.45);
    quill.position.set(0, 0.118 - i * 0.012, -0.02 - i * 0.045);
    quill.rotation.x = -1.05;
    head.add(quill);
  }

  // 翅膀：从肩部朝**后外下**掠出去的长锥，翼尖是尖的。
  //
  // 上一版是两片朝两侧平摊的三角板，正面看像披了件斗篷 —— 那是"翅膀"这个词的
  // 通用印象，不是原片。原片（`03-image-82.png`）里翅膀是一根有厚度的长锥，
  // 从身侧一路掠到身体后方，投影长度 225px，和身体宽度 240px 相当。
  const wings = [];
  for (const side of [-1, 1]) {
    const wing = new THREE.Group();
    // 翼根要塞进躯干里（躯干在该处的半宽约 0.18），露在外面会看到一个断面
    wing.position.set(side * 0.105, 0.72, 0.14);
    // 外张 + 下垂：三个角一起给，只给外张会平举成飞机翼，只给下垂会贴在身侧看不见。
    // 外张角一度收到 0.22，翼整根缩进身体轮廓里，剪影上完全读不出翅膀 ——
    // 而原片（`03-image-82.png`）里翼是明显甩出体外的一根，占掉画面左半边。
    // 这个角度是"翼看得见"和"翼像两根断棒"之间的平衡点
    wing.rotation.set(0.16, side * 0.44, side * -0.2);
    body.add(wing);

    const plume = spindle(LARK_WING, skin, seg);
    // -PI/2 让旋转体的轴指向 -z（身体后方）；轴向朝 +z 的话翼会长到胸前
    plume.rotation.x = -Math.PI / 2;
    // 压到 0.62 时翼在俯视机位下只剩一条线。原片的翼是有厚度的一根，不是刀片
    plume.scale.set(1, 1, 0.7);
    wing.add(plume);
    wings.push(wing);
  }

  // 尾羽：压扁的长锥朝后伸。原片这张图里尾巴被身体挡住看不全，
  // 只能确定它比翅膀短、比身体窄。起点要压在躯干尾尖（0, 0.513, -0.336）附近，
  // 摆远了就成了一根飘在屁股后面的独立木棍
  const tail = cone(0.085, 0.34, 8, skin);
  tail.rotation.x = -Math.PI / 2 - 0.12;
  tail.scale.set(1, 1, 0.36);
  tail.position.set(0, 0.5, -0.44);
  body.add(tail);

  // 腿：细而长的橙黄棒。在原片上量，单腿长约 160px、粗 45px，而身体高 320px ——
  // 腿长约到身高的一半、粗只有身宽的五分之一。
  // 上一版腿只有 0.16 长、几乎贴着地，整只鸟像蹲着的球
  const legs = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.062, 0.4, 0.0);
    const shank = capsule(0.023, 0.28, 6, legMat);
    shank.position.y = -0.17;
    leg.add(shank);
    // 脚是三根朝前的短趾加一根朝后的，不是一块板 —— 板在俯视机位下会露成一个长方形
    for (let t = 0; t < 3; t++) {
      const toe = capsule(0.014, 0.07, 5, legMat);
      toe.rotation.x = Math.PI / 2;
      toe.rotation.y = (t - 1) * 0.42;
      toe.position.set((t - 1) * 0.022, -0.352, 0.045);
      leg.add(toe);
    }
    const spur = capsule(0.013, 0.045, 5, legMat);
    spur.rotation.x = Math.PI / 2;
    spur.position.set(0, -0.352, -0.03);
    leg.add(spur);
    body.add(leg);
    legs.push(leg);
  }

  return { root, body, head, eyes, tears: [], limbs: { arms: [], legs }, wings, bipedal: false };
}

export function buildCharacter(id, jank) {
  if (id === 'baola') return buildLeopard(jank);
  if (id === 'snake') return buildSnake(jank);
  if (id === 'yunding') return buildLark(jank);
  return buildCow(id, jank);
}
