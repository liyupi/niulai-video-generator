import * as THREE from 'three';

/** 浏览器端的确定性随机，与 src/util/rng.ts 同算法，保证贴图每次生成完全一致 */
export function createRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 灰度调制贴图：只描述明暗，不描述颜色。
 *
 * 为什么要把颜色和明暗拆开：贴图如果自带颜色，明暗调制就会把颜色一起改掉，
 * 而想补偿回来又会撞上通道截断（高饱和色乘大于 1 的系数时最高通道被 clamp，颜色发白）。
 * 拆开之后，贴图的平均值可以精确测量，再让材质的 color 除以这个平均值做补偿 ——
 * 补偿发生在 shader 内部的浮点运算里，不会被截断。
 *
 * 用线性色彩空间：这里的像素值是直接相乘的调制系数，不是需要 gamma 解码的颜色。
 */
function modulationTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, size, size);
  draw(g, size);

  const { data } = g.getImageData(0, 0, size, size);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += data[i];
  const avg = sum / (data.length / 4) / 255;

  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  // 各向异性过滤：地面和山坡都是大斜面，默认的 mipmap 会按最短边选层级，
  // 于是草叶在离镜头几米开外就被平均成一片纯色 —— 之前"纹理做了却看不见"多半是栽在这
  t.anisotropy = 8;
  return { texture: t, avg };
}

/** 灰度调制值 → CSS 颜色。1 为原样，0 为全黑 */
function gray(v) {
  const n = Math.max(0, Math.min(255, Math.round(v * 255)));
  return `rgb(${n},${n},${n})`;
}

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  // canvas 画出来的像素值是 sRGB，不声明的话 Three.js 会按线性值处理、输出时再转一次 sRGB，
  // 结果所有贴图材质都被系统性地推亮并去饱和 —— 纯色材质却正常，因为 Color 走的是另一条路径。
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** 两个颜色之间插值，返回 CSS 串。画贴图时要频繁从 palette 的基色派生明暗档 */
function mix(a, b, t) {
  return `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
}

/**
 * 彩色贴图，画完之后把整张图的均值精确拉回目标色。
 *
 * 有些质感不只是明暗差：树冠受光的那一片片叶子明显更黄，背光处近乎黑绿，
 * 灰度调制做不出这个色相位移。但彩色贴图一上手就丢掉了 palette 里量出来的平均色，
 * 整棵树的色调会跟着作画时的随手取色跑掉。
 *
 * 所以画完之后按通道整体缩放，让实测均值落回目标色。缩放会被 255 截断，
 * 单次不一定准，迭代几轮就收敛了 —— 比在作画阶段手工凑配色可靠得多。
 */
function normalizedColorTexture(size, targetHex, draw) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true });
  draw(g, size);

  // 直接拆 hex 的字节，不要走 THREE.Color：它会把 hex 当 sRGB 解码成线性值，
  // 而这里要比对的是 canvas 里未解码的 sRGB 像素字节，混用会把目标色压暗到五分之一
  const want = [(targetHex >> 16) & 255, (targetHex >> 8) & 255, targetHex & 255];
  const img = g.getImageData(0, 0, size, size);
  const { data } = img;
  const px = data.length / 4;

  for (let pass = 0; pass < 3; pass++) {
    const sum = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      sum[0] += data[i];
      sum[1] += data[i + 1];
      sum[2] += data[i + 2];
    }
    const k = [0, 1, 2].map((ch) => want[ch] / Math.max(1, sum[ch] / px));
    if (k.every((v) => Math.abs(v - 1) < 0.01)) break;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = Math.min(255, data[i] * k[0]);
      data[i + 1] = Math.min(255, data[i + 1] * k[1]);
      data[i + 2] = Math.min(255, data[i + 2] * k[2]);
    }
  }
  g.putImageData(img, 0, 0);

  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * 集成电路板贴图。
 *
 * 这不是玩笑：真实剧照 scene_21_bandaoti.jpg 里那块把牛来绊倒的「石头」，
 * 表面贴的就是一张电路板照片。所以「绊倒体 = 半导体」的谐音梗在画面上本来就有视觉暗示，
 * 复刻这一幕必须还原这张贴图。
 */
export function circuitTexture(seed = 7) {
  return canvasTexture(256, (g, s) => {
    const rnd = createRng(seed);
    // 底色是中灰绿而不是近黑：原片那块石头在草地上是能看清纹路的，
    // 深底色渲出来只是一坨黑，电路板这个梗就白做了
    g.fillStyle = '#59685f';
    g.fillRect(0, 0, s, s);

    g.strokeStyle = '#9db9a6';
    g.lineWidth = 2;
    for (let i = 0; i < 46; i++) {
      const x = Math.floor(rnd() * s);
      const y = Math.floor(rnd() * s);
      const len = 20 + rnd() * 90;
      g.beginPath();
      g.moveTo(x, y);
      if (rnd() < 0.5) {
        g.lineTo(x + len, y);
        g.lineTo(x + len, y + (rnd() < 0.5 ? len * 0.4 : -len * 0.4));
      } else {
        g.lineTo(x, y + len);
        g.lineTo(x + (rnd() < 0.5 ? len * 0.4 : -len * 0.4), y + len);
      }
      g.stroke();
    }

    // 黑色 IC 芯片方块 + 两侧引脚
    for (let i = 0; i < 9; i++) {
      const w = 22 + rnd() * 34;
      const h = 16 + rnd() * 24;
      const x = rnd() * (s - w);
      const y = rnd() * (s - h);
      g.fillStyle = '#242c2a';
      g.fillRect(x, y, w, h);
      g.fillStyle = '#cfcfc0';
      const pins = Math.max(3, Math.floor(w / 7));
      for (let p = 0; p < pins; p++) {
        const px = x + 3 + p * (w / pins);
        g.fillRect(px, y - 3, 3, 3);
        g.fillRect(px, y + h, 3, 3);
      }
    }

    // 焊盘
    for (let i = 0; i < 60; i++) {
      g.fillStyle = '#c8c0a0';
      g.beginPath();
      g.arc(rnd() * s, rnd() * s, 1.6 + rnd() * 1.8, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/**
 * 斑驳贴图，用在山体和岩石上。
 *
 * 原片的山是一张长满苔藓的岩壁照片（`07-image-86-edited.png` 的夜山最清楚），
 * 它的斑驳是**多尺度**的：整面山坡级别的大块明暗区、灌木苔斑级别的团块、
 * 再压一层碎石级别的高频细点，三层叠起来才有照片的厚度。
 *
 * 早先只是往白底上均匀撒小方块，缺的既是层次也是对比 ——
 * 单一尺度的噪点在任何距离下看都是一层薄薄的脏，而不是地貌。
 *
 * 从中灰起画而不是从白起画：只往下压会得到一张"脏白布"，
 * 双向作画才能同时有受光的亮岩面和阴影里的暗坑，亮度由 avg 补偿兜回来。
 */
export function mottleTexture(seed = 11, contrast = 0.3, repeat = 1) {
  const r = modulationTexture(256, (g, s) => {
    const rnd = createRng(seed);
    const dark = Math.max(0.06, 1 - contrast * 2.1);
    const base = 1 - contrast * 0.75;
    g.fillStyle = gray(base);
    g.fillRect(0, 0, s, s);

    // 低频：山坡级别的明暗区
    g.globalAlpha = 0.55;
    for (let i = 0; i < 16; i++) {
      g.fillStyle = gray(rnd() < 0.5 ? dark + rnd() * 0.12 : 1 - rnd() * 0.06);
      g.beginPath();
      g.ellipse(
        rnd() * s, rnd() * s,
        s * (0.16 + rnd() * 0.34), s * (0.12 + rnd() * 0.3),
        rnd() * Math.PI, 0, Math.PI * 2,
      );
      g.fill();
    }

    // 中频：苔斑与灌丛团块
    g.globalAlpha = 0.5;
    for (let i = 0; i < 190; i++) {
      g.fillStyle = gray(rnd() < 0.58 ? dark + rnd() * 0.26 : base + rnd() * (1 - base));
      const rr = s * (0.015 + rnd() * 0.065);
      g.beginPath();
      g.ellipse(rnd() * s, rnd() * s, rr, rr * (0.45 + rnd() * 0.9), rnd() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;

    // 高频：碎石与叶隙，"照片感"来自它。数量比中频层多一个数量级但要压住幅度 ——
    // 撒满整张图的硬噪点会把下面几层全盖掉，结果又回到单一尺度
    g.globalAlpha = 0.75;
    for (let i = 0; i < 4200; i++) {
      const bright = rnd() < 0.44;
      g.fillStyle = gray(bright ? Math.min(1, base + 0.08 + rnd() * 0.36) : dark + rnd() * 0.32);
      const w = 1 + rnd() * 2.6;
      g.fillRect(rnd() * s, rnd() * s, w, w * (0.5 + rnd() * 1.2));
    }

    // 裂纹网，画在最上层。放大 `10-ZALORA-HK-7.png` 的远山会发现它不是噪点，
    // 而是一层**皱纸般的角状裂纹** —— 深色折线把山壁切成大小不一的多边形面。
    // 这层是山体最值得抄的特征，而且它是结构性的线条：
    // 山离镜头四五十个单位、再挨一层浓雾之后，细噪点全没了，只有它还读得出来。
    // 压在噪点下面画过一版，等于白画
    g.globalAlpha = 0.8;
    g.lineJoin = 'miter';
    g.lineCap = 'butt';
    // 数量从 170 提到 260：原片豹拉身上的斑又密又满，
    // 铺 170 颗时躯干上半和四肢是大片的空黄，只有肚子周围有几撮
    for (let i = 0; i < 260; i++) {
      g.strokeStyle = gray(dark * (0.6 + rnd() * 0.5));
      g.lineWidth = 1 + rnd() * 2.6;
      let x = rnd() * s;
      let y = rnd() * s;
      g.beginPath();
      g.moveTo(x, y);
      const segs = 2 + Math.floor(rnd() * 4);
      for (let k = 0; k < segs; k++) {
        const a = rnd() * Math.PI * 2;
        const len = s * (0.035 + rnd() * 0.11);
        x += Math.cos(a) * len;
        y += Math.sin(a) * len;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // 裂纹之间的受光面：亮一档的小多边形。光有裂纹没有面就只是一堆划痕
    g.globalAlpha = 0.4;
    for (let i = 0; i < 150; i++) {
      const cx = rnd() * s;
      const cy = rnd() * s;
      const rr = s * (0.025 + rnd() * 0.07);
      g.fillStyle = gray(Math.min(1, base + 0.18 + rnd() * 0.3));
      g.beginPath();
      const n = 4 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + rnd() * 0.6;
        const d = rr * (0.5 + rnd() * 0.9);
        const px = cx + Math.cos(a) * d;
        const py = cy + Math.sin(a) * d;
        if (k === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fill();
    }
    g.globalAlpha = 1;
  });
  // repeat 允许给一对值：锥体和球体的 UV 是严重非等比的（一座山的周长能有高度的十几倍），
  // 用等比 repeat 贴上去，纹理会被纵向压扁十几倍，mipmap 顺手把它抹成一道道横向的糊痕 ——
  // "贴图画了却看不见"的第二个坑就在这
  const [ru, rv] = Array.isArray(repeat) ? repeat : [repeat, repeat];
  r.texture.repeat.set(ru, rv);
  return r;
}

const foliageCache = new Map();

/**
 * 树冠的叶片贴图。
 *
 * 放大 `10-ZALORA-HK-7.png` 的树冠看，那不是噪点，是密密麻麻一片片**短叶子**：
 * 近黑的绿底上排着无数条带弧度的亮黄绿短划，走向大体竖直但各自散开，
 * 远看像西兰花/苔藓球。明暗跨度极大 —— 最暗处几乎是黑的，最亮处已经偏柠檬黄。
 *
 * 用彩色贴图而不是灰度调制，正是因为这个"亮处偏黄"的色相位移：
 * 灰度只能把深绿调亮成浅绿，出不来原片那种阳光晒透叶面的黄。
 */
export function foliageTexture(baseHex, seed = 5) {
  const key = `${baseHex}-${seed}`;
  const cached = foliageCache.get(key);
  if (cached) return cached;

  const t = normalizedColorTexture(512, baseHex, (g, s) => {
    const rnd = createRng(seed);
    const deep = mix(baseHex, 0x000000, 0.82);
    const shade = mix(baseHex, 0x000000, 0.5);
    const midTone = mix(baseHex, 0x7d8c30, 0.5);
    const lit = mix(baseHex, 0xc2cf52, 0.85);
    const hot = mix(baseHex, 0xe6ec96, 0.95);

    g.fillStyle = deep;
    g.fillRect(0, 0, s, s);

    // 中频：一簇簇叶子各有自己的受光面，整个球均匀撒叶会退回成噪点
    for (let i = 0; i < 90; i++) {
      g.globalAlpha = 0.3 + rnd() * 0.35;
      g.fillStyle = rnd() < 0.55 ? shade : deep;
      const rr = s * (0.03 + rnd() * 0.1);
      g.beginPath();
      g.ellipse(rnd() * s, rnd() * s, rr, rr * (0.5 + rnd() * 0.9), rnd() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;

    // 叶片本体：短而略带弧度的划线。成簇下笔（一个落点撒 5~9 片）才有叶丛的疏密，
    // 完全均匀分布出来是一层绒毛
    g.lineCap = 'round';
    for (let c = 0; c < 900; c++) {
      const cx = rnd() * s;
      const cy = rnd() * s;
      const spread = 9 + rnd() * 20;
      // 同一簇共用色档：叶丛是整簇朝光或整簇背光的
      const roll = rnd();
      const tone = roll < 0.32 ? hot : roll < 0.74 ? lit : midTone;
      const n = 6 + Math.floor(rnd() * 6);
      for (let i = 0; i < n; i++) {
        const x = cx + (rnd() - 0.5) * spread * 2;
        const y = cy + (rnd() - 0.5) * spread * 2;
        const len = 9 + rnd() * 18;
        const a = -Math.PI / 2 + (rnd() - 0.5) * 1.5;
        const bend = (rnd() - 0.5) * 9;
        g.strokeStyle = tone;
        g.lineWidth = 2.6 + rnd() * 4;
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(
          x + Math.cos(a) * len * 0.5 + bend, y + Math.sin(a) * len * 0.5,
          x + Math.cos(a) * len, y + Math.sin(a) * len,
        );
        g.stroke();
      }
    }

    // 叶隙：黑色的洞。原片树冠里能看穿到背后的暗处，全填满就成了一颗光滑的绿球。
    // 洞要够大 —— 小于叶片本身的洞在缩小后只会变成一层灰，抵消掉好不容易做出来的对比
    for (let i = 0; i < 700; i++) {
      g.fillStyle = deep;
      const rr = 3 + rnd() * 9;
      g.beginPath();
      g.ellipse(rnd() * s, rnd() * s, rr, rr * (0.5 + rnd() * 1.3), rnd() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  });
  // 一整张图差不多正好裹住一个叶球：原片里单片叶子能占到球径的百分之四五，
  // 铺得再密一点，缩小到画面尺寸后所有细节都会被 mipmap 平均成一颗光滑的绿球。
  // u 方向给两倍是因为球面 UV 的周长是经线长的两倍，等比贴上去叶片会被横向拉长一倍
  t.repeat.set(2.1, 1.05);
  foliageCache.set(key, t);
  return t;
}

const barkCache = new Map();

/**
 * 树皮贴图（灰度调制，颜色仍由 palette 的 treeTrunk 决定）。
 *
 * `06-image-85.png` 左侧那根树干是整片参考里纹理最狠的一处：
 * 灰褐底上一道道近黑的**竖向深裂纹**，裂纹之间是被挤出来的树皮板块，
 * 板块自身还有横向的短断口。`hd-01-00060.png` 的树干细得多、暗得多，
 * 但竖纹依然清晰可辨 —— 纯色圆柱在任何机位下都只是一根塑料棍。
 *
 * 圆柱的 UV 是 u 绕周长、v 沿高度，所以裂纹画成 canvas 上的竖线正好沿树干方向。
 */
export function barkTexture(seed = 13, { contrast = 0.42 } = {}) {
  const key = `${seed}-${contrast}`;
  const cached = barkCache.get(key);
  if (cached) return cached;

  const result = modulationTexture(512, (g, s) => {
    const rnd = createRng(seed);
    const dark = Math.max(0.05, 1 - contrast * 1.75);
    const base = 1 - contrast * 0.4;
    g.fillStyle = gray(dark);
    g.fillRect(0, 0, s, s);

    // 树皮板块：一列一列铺、每列再切成有限高度的块。
    // 早先画的是通天到底的竖条，出来是条形码 —— 真实树皮是被裂纹切碎的鳞片，
    // 上下相邻的两块也要有明暗差，否则纹理只有横向信息
    g.lineJoin = 'round';
    for (let x = -6; x < s; ) {
      const w = 10 + rnd() * 34;
      let y = -rnd() * 60;
      while (y < s) {
        const h = 30 + rnd() * 120;
        g.fillStyle = gray(dark + 0.14 + rnd() * (1 - dark - 0.2));
        // 块的左右边缘各自内缩一点，缝隙就是裂纹本身
        const pad = 1 + rnd() * 2.5;
        g.beginPath();
        g.moveTo(x + pad + (rnd() - 0.5) * 3, y + 2);
        g.lineTo(x + w - pad + (rnd() - 0.5) * 3, y + 1 + rnd() * 4);
        g.lineTo(x + w - pad + (rnd() - 0.5) * 3, y + h - 2);
        g.lineTo(x + pad + (rnd() - 0.5) * 3, y + h - 1 - rnd() * 4);
        g.closePath();
        g.fill();
        y += h;
      }
      x += w;
    }

    // 深裂纹：贯穿整根树干的几道主缝，会左右游走。笔直的竖线看着像刷上去的漆
    g.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = gray(dark * (0.35 + rnd() * 0.5));
      g.lineWidth = 1.5 + rnd() * 4;
      let x = rnd() * s;
      g.beginPath();
      g.moveTo(x, -10);
      for (let y = 0; y <= s + 10; y += 18 + rnd() * 26) {
        x += (rnd() - 0.5) * 11;
        g.lineTo(x, y);
      }
      g.stroke();
    }

    // 高频颗粒：只做很轻的一层。树皮的信息量在板块和裂纹上，
    // 颗粒一重就变成撒了盐的墙面
    g.globalAlpha = 0.5;
    for (let i = 0; i < 4000; i++) {
      g.fillStyle = gray(rnd() < 0.62 ? dark + rnd() * 0.35 : Math.min(1, base + rnd() * 0.3));
      g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 1.6, 1 + rnd() * 4);
    }
    g.globalAlpha = 1;
  });
  // 沿高度多铺几遍：树干细而高，一比一贴上去裂纹会被横向压扁成一根根粗棍
  result.texture.repeat.set(1, 2.6);
  barkCache.set(key, result);
  return result;
}

/**
 * 天空渐变贴图（一维竖向渐变，贴在天空球内壁）。
 *
 * 原片的天空不是纯色：三张高清图量出来都是上深下浅，
 * 08 里天顶 #99A6BD、靠地平线 #A7B4CA，差了大约一档明度。
 * 纯色天空会让远景显得像贴了张色纸，渐变一加上远山才"退"得进去。
 */
export function skyTexture(topHex, horizonHex) {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d');
  const top = new THREE.Color(topHex);
  const horizon = new THREE.Color(horizonHex);
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, `#${top.getHexString()}`);
  // 渐变的转折压在偏下的位置：原片天空大部分是均匀的，只在贴近地平线那一段变亮
  grad.addColorStop(0.62, `#${top.clone().lerp(horizon, 0.45).getHexString()}`);
  grad.addColorStop(1, `#${horizon.getHexString()}`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 128);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/**
 * 草地贴图。
 *
 * 原片草地贴的是真实草丛照片，而且贴图坐标被拉伸得很厉害：
 * 06 和 08 里草地是一道道明显的**竖向深浅条纹**，条纹宽度不一，
 * 近处才能看出条纹里还有一根根草叶。早先只画了随机短划线，
 * 出来是均匀的绒面，缺的正是这层被拉伸出来的粗条纹。
 */
export function groundTexture(seed = 23) {
  const r = modulationTexture(512, (g, s) => {
    const rnd = createRng(seed);
    // 从中灰起画。之前从白底往下压，草叶只能是"比周围暗"的划痕，
    // 而原片草地的读法恰恰相反：亮草叶从近黑的缝隙里挑出来，明暗跨度接近满量程
    g.fillStyle = gray(0.6);
    g.fillRect(0, 0, s, s);

    // 低频：整片草皮的明暗块。`06-image-85.png` 的草坡上有大片闷进去的暗区，
    // 少了这层，草地在中远景就退化成一块均匀的绿绒布。
    // 但块不能又大又实：一版做到 alpha 0.5、直径过半张图，近景地面就成了迷彩服，
    // 原片草地的大尺度变化是很轻的一层薄雾状起伏
    g.globalAlpha = 0.26;
    for (let i = 0; i < 90; i++) {
      g.fillStyle = gray(rnd() < 0.55 ? 0.14 + rnd() * 0.26 : 0.86 + rnd() * 0.14);
      g.beginPath();
      g.ellipse(
        rnd() * s, rnd() * s,
        s * (0.04 + rnd() * 0.13), s * (0.03 + rnd() * 0.1),
        rnd() * Math.PI, 0, Math.PI * 2,
      );
      g.fill();
    }
    g.globalAlpha = 1;

    // 被拉伸的竖向粗条纹：这是原片草地最显著的特征。
    // 条纹宽度跨度做大（细到 3px、粗到 26px），等宽的条纹一看就是程序生成的
    for (let x = 0; x < s; ) {
      const w = 3 + rnd() * 23;
      g.globalAlpha = 0.22 + rnd() * 0.22;
      g.fillStyle = gray(rnd() < 0.5 ? 0.16 + rnd() * 0.3 : 0.88 + rnd() * 0.12);
      g.fillRect(x, 0, w, s);
      x += w;
    }
    g.globalAlpha = 1;

    // 一根根草叶。亮草叶要多于暗草叶：照片里草尖是受光的一侧，
    // 只画暗划线出来是"被踩过的草皮"而不是"立着的草"
    g.lineCap = 'round';
    for (let i = 0; i < 16000; i++) {
      const bright = rnd() < 0.58;
      g.strokeStyle = gray(bright ? Math.min(1, 0.74 + rnd() * 0.26) : 0.1 + rnd() * 0.32);
      g.lineWidth = rnd() < 0.22 ? 1.8 : 1;
      const x = rnd() * s;
      const y = rnd() * s;
      const len = 3 + rnd() * 8;
      const a = -Math.PI / 2 + (rnd() - 0.5) * 0.9;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      g.stroke();
    }

    // 散落的浅色小草簇与灰色小石子（`10-ZALORA-HK-7.png` 的草地上到处都是），
    // 它们给出尺度参照，草地才不会像一张放大的地毯照片
    for (let i = 0; i < 260; i++) {
      const x = rnd() * s;
      const y = rnd() * s;
      if (rnd() < 0.55) {
        g.strokeStyle = gray(0.95);
        g.lineWidth = 1;
        for (let k = 0; k < 5; k++) {
          const a = -Math.PI / 2 + (rnd() - 0.5) * 1.6;
          const len = 4 + rnd() * 7;
          g.beginPath();
          g.moveTo(x + (rnd() - 0.5) * 5, y + (rnd() - 0.5) * 5);
          g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
          g.stroke();
        }
      } else {
        g.fillStyle = gray(0.3 + rnd() * 0.12);
        g.beginPath();
        g.ellipse(x, y, 1.5 + rnd() * 3, 1 + rnd() * 2, rnd() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
  // 铺密一档：512 的图配 18 次重复，近景一格草叶落在 5~6 像素上，
  // 正好是原片里能数出草叶但数不清的那个尺度
  r.texture.repeat.set(18, 18);
  return r;
}

/**
 * 豹拉的皮毛贴图：明黄底 + 深褐环状玫瑰斑 + 竖向毛流。
 *
 * 原片（`06-image-85.png`）的斑点是一张贴图而不是几何体，形状是中空的环、
 * 环心还常带一两个小点，密度相当高。早先用三十几个小扁球贴在身体表面来做斑点，
 * 数量、形状、跟面走向全不对，远看就是一头长了痘的黄熊。
 *
 * 这里直接出彩色贴图而不是灰度调制：斑点与底色的差别不只是明暗，还有色相。
 */
export function leopardTexture(seed = 71) {
  return canvasTexture(256, (g, s) => {
    const rnd = createRng(seed);
    g.fillStyle = '#d8c828';
    g.fillRect(0, 0, s, s);

    // 竖向毛流，原片的毛质感非常强，几乎是织物
    for (let i = 0; i < 2600; i++) {
      g.strokeStyle = rnd() < 0.5 ? 'rgba(150,132,30,0.5)' : 'rgba(232,222,120,0.45)';
      g.lineWidth = 1;
      const x = rnd() * s;
      const y = rnd() * s;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rnd() - 0.5) * 2, y + 4 + rnd() * 9);
      g.stroke();
    }

    // 斑点以**实心**为主。把豹纹一律画成中空的玫瑰环是个想当然的错误：
    // 放大 `06-image-85.png` 看，原片豹拉身上绝大多数是实心的深褐小块和短条，
    // 只有少数几个带一圈淡边。全画成环、再铺得稀，远看是一身泡泡。
    for (let i = 0; i < 170; i++) {
      const x = rnd() * s;
      const y = rnd() * s;
      const r = 2.6 + rnd() * 4.4;
      // 斑点是**横着**的。之前 rot 取整个 π 的随机值，斑点朝向四面八方，
      // 远看是一身杂乱的碎点；原片豹拉身上的斑是一道道横向的短条，
      // 顺着躯干绕圈走，这个走向本身就是豹纹的一半。
      // 只留 ±0.35 弧度的抖动，保住手工感又不丢方向。
      const rot = (rnd() - 0.5) * 0.7;
      // 横向拉长：长轴（r）在 x、短轴压到三到六成，才是"条"而不是"点"
      const ry = r * (0.3 + rnd() * 0.3);
      if (rnd() < 0.74) {
        g.fillStyle = '#6b5228';
        g.beginPath();
        g.ellipse(x, y, r, ry, rot, 0, Math.PI * 2);
        g.fill();
      } else {
        g.strokeStyle = '#6b5228';
        g.lineWidth = 1.6 + rnd() * 1.6;
        g.beginPath();
        g.ellipse(x, y, r * 1.3, ry * 1.3, rot, 0, Math.PI * 2);
        g.stroke();
      }
      // 主斑旁边缀一两个更小的点，斑群才不会显得像整齐盖上去的图章
      if (rnd() < 0.55) {
        g.fillStyle = '#6b5228';
        g.beginPath();
        g.arc(x + (rnd() - 0.5) * r * 2.4, y + (rnd() - 0.5) * r * 2.4, 0.9 + rnd() * 1.5, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
}

/** 水面：极轻的横向波纹条，没有反射也没有法线扰动 —— 原片的水就是一块贴了条纹的蓝色平面 */
export function waterTexture(seed = 61) {
  const r = modulationTexture(128, (g, s) => {
    const rnd = createRng(seed);
    for (let y = 0; y < s; ) {
      const h = 1 + rnd() * 5;
      g.fillStyle = gray(1 - rnd() * 0.12);
      g.fillRect(0, y, s, h);
      y += h;
    }
  });
  r.texture.repeat.set(1, 6);
  return r;
}

const furCache = new Map();

/**
 * 毛皮贴图。
 *
 * 原片角色身上不是纯色，而是一张低分辨率的毛皮照片被拉伸上去：
 * 底层是大块的污渍状明暗不均，表层是细密的竖向毛流，接缝和拉伸痕迹都看得见。
 * 纯色 Lambert 会让角色像干净的塑料玩具 —— 这是与原片差距最大的一项。
 */
export function furTexture(seed = 3, { contrast = 0.26, strands = 4200 } = {}) {
  const key = `${seed}-${contrast}-${strands}`;
  const cached = furCache.get(key);
  if (cached) return cached;

  const result = modulationTexture(512, (g, s) => {
    const rnd = createRng(seed);
    // 同样从中灰起画：`06-image-85.png` 里豹拉的毛是一根根挑亮的丝，
    // 只往暗里画只能得到"脏"，得不到"毛"
    const base = 1 - contrast * 0.55;
    g.fillStyle = gray(base);
    g.fillRect(0, 0, s, s);

    // 基底是**规则点阵**，这是原片毛皮质感的真正来源。
    //
    // 把 `09-image-88-edited.png` 的牛身放大看，那不是云雾状的明暗，而是密密麻麻
    // 一格一格的细点，还带着蓝紫和红的杂点 —— 那是一张低分辨率照片被拉伸上去后
    // 每个源像素变成一个可见方块、再叠上视频压缩噪点的结果。
    // 随机撒椭圆画不出这个：随机点没有网格结构，糊出来是磨砂玻璃。
    const cell = 4;
    for (let y = 0; y < s; y += cell) {
      for (let x = 0; x < s; x += cell) {
        g.fillStyle = gray(base + contrast * (rnd() - 0.5) * 1.5);
        g.fillRect(x, y, cell, cell);
      }
    }

    // 低频：大块污渍状明暗不均，来自原始照片本身的脏。
    // 数量和不透明度都压到很低：这层一强就盖住上面的点阵、把质感打回磨砂玻璃，
    // 而原片（`09-image-88-edited.png`）的脏是均匀弥散在整张皮上的，
    // 靠的是点阵本身的随机，不是几十个大斑。
    g.globalAlpha = 0.13;
    for (let i = 0; i < 55; i++) {
      g.fillStyle = gray(rnd() < 0.6 ? base - contrast * (0.5 + rnd()) : 1 - rnd() * 0.05);
      g.beginPath();
      g.ellipse(rnd() * s, rnd() * s, 18 + rnd() * 60, 15 + rnd() * 46, rnd() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }

    // 中频：成缕的毛。毛不是均匀铺开的，是一绺一绺分岔的，
    // 这层决定了远景里能不能看出"毛"而不是"噪点"。
    // 拉长比例要克制：椭圆一细长，牛身上就挂出一条条面条
    g.globalAlpha = 0.26;
    for (let i = 0; i < 520; i++) {
      g.fillStyle = gray(rnd() < 0.5 ? base - contrast * (0.4 + rnd() * 0.7) : Math.min(1, base + contrast * 0.8));
      const w = 4 + rnd() * 11;
      g.beginPath();
      g.ellipse(rnd() * s, rnd() * s, w, w * (1.6 + rnd() * 2.4), (rnd() - 0.5) * 0.5, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;

    // 高频：一根根毛。双向 —— 亮毛丝压在暗底上才是毛皮的读法，
    // 只往暗里画得到的是"脏"不是"毛"。宽度掺入 2px 的粗毛，
    // 全是 1px 细毛在远景里会糊成一片均匀噪点
    for (let i = 0; i < strands * 2; i++) {
      const bright = rnd() < 0.45;
      g.fillStyle = gray(
        bright ? Math.min(1, base + contrast * (0.4 + rnd() * 0.9)) : base - contrast * (0.35 + rnd() * 1.2),
      );
      const h = 3 + rnd() * 10;
      g.fillRect(rnd() * s, rnd() * s, rnd() < 0.28 ? 2 : 1, h);
    }
  });
  // 重复次数管的是**近景**的毛丝粗细。别指望靠它把点阵留到中远景：
  // 贴图里的高频细节一定会随距离被 mipmap 抹平，而原片那层细点在远近所有景别里
  // 密度都一样 —— 因为它根本不是贴图，是成片编码的噪点，加在屏幕空间。
  // 那一层由 compose.ts 的 noise 滤镜负责，这里只管毛本身。
  result.texture.repeat.set(3.2, 3.2);
  furCache.set(key, result);
  return result;
}

/**
 * 建材质：贴图只管明暗，颜色由 color 提供，并按贴图实测均值补偿。
 * 这样渲染出来的平均颜色就等于调用方给的目标色，不需要靠经验公式估算衰减。
 */
export function modulatedMaterial(baseHex, { texture, avg }, flatShading) {
  return new THREE.MeshLambertMaterial({
    color: new THREE.Color(baseHex).multiplyScalar(1 / Math.max(0.05, avg)),
    map: texture,
    flatShading,
  });
}

/**
 * 角的斑点贴图。
 *
 * 早先做的是纵向条纹，依据是屏摄剧照里角上那些模糊的明暗带。高清图里看得很清楚：
 * 那是一颗颗边界分明的深褐斑点，大小不一地撒在浅沙色底上，
 * 像石头而不像牛角 —— 这种材质错位本身就是原片的味道，所以要照抄斑点而不是条纹。
 */
export function hornTexture(baseHex, spotHex, seed = 31) {
  const base = new THREE.Color(baseHex);
  const spot = new THREE.Color(spotHex ?? 0x6a5138);
  const t = canvasTexture(128, (g, s) => {
    const rnd = createRng(seed);
    g.fillStyle = `#${base.getHexString()}`;
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 46; i++) {
      // 斑点深浅不一，纯一色会显得像印上去的图案
      const c = spot.clone().lerp(base, rnd() * 0.45);
      g.fillStyle = `#${c.getHexString()}`;
      g.beginPath();
      const r = 1.5 + rnd() * 5;
      g.ellipse(rnd() * s, rnd() * s, r, r * (0.6 + rnd() * 0.7), rnd() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  });
  t.repeat.set(2, 1);
  return t;
}
