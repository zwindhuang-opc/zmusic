/**
 * CaptionService - "AI 生词" 文案生成服务
 *
 * 三个 AI 页面（Muse / Suno / Melo）现在共用同一套「歌曲创作简报」结构：
 *
 *   歌名：{2~5 字短名}
 *   主题：{主题}｜场景：{场景}
 *   风格：{风格}｜配器：{配器}
 *   情绪：{起始情绪}→{落点情绪}
 *   画面：{意象1}、{意象2}
 *   结构：{段落结构建议}
 *   一句：{把场景/意象/情绪/落点合成一句画面感描述}
 *
 * 该结构综合了三个页面原有文案的优点：
 *   - Suno / Muse 原来的一句话画面感灵感
 *   - Melo 原来的主题 / 副歌意象 / 情绪走向 / 结构建议 等细分字段
 * 因此三个页面拿到的文案骨架一致，只是风格上下文各自不同。
 *
 * 覆盖的文案类型（kind）：
 *   - song | inspiration | lyrics : 统一的歌曲创作简报（三页面共用）
 *   - polish                      : 修饰/扩写用户已有的文字（AI 修饰按钮）
 *   - share                        : 发布分享文案（发布工坊的 Caption）
 *   - title                        : 短歌名候选（2~5 字，避免又怪又长）
 *
 * 分层策略（与 vision.service.js 保持一致的项目惯例）：
 *   Level 1: 若配置了 LLM Key（config.llmApiKey），调用 LLM 生成
 *   Level 2: 本地词池 + 模板组合（无需任何外部依赖，离线可用）
 *
 * 本地生成使用带种子的伪随机，保证同一 seed 结果稳定、点「换一批」有变化。
 *
 * @module services/caption.service
 * @version 2.0.0
 * @author ZMusic Team
 */

import config from "../config/index.js";
import Logger from "../utils/logger.js";

const logger = new Logger("CaptionService");

// ---------------------------------------------------------------------------
// 风格档案：让文案能贴合各页面下方列出的不同曲风
// aliases 用于把页面传入的风格字符串（中/英/标签串）归一到一个档案
// ---------------------------------------------------------------------------

const STYLE_PROFILES = [
  {
    key: "kpop",
    aliases: ["k-pop", "kpop", "韩"],
    zh: "K-Pop",
    en: "K-pop",
    zhInstruments: ["电子鼓", "抓耳合成器", "多层和声"],
    enInstruments: ["electronic drums", "hooky synth", "layered harmonies"],
  },
  {
    key: "pop",
    aliases: ["pop", "流行"],
    zh: "流行",
    en: "pop",
    zhInstruments: ["合成器", "电钢琴", "鼓机", "和声垫"],
    enInstruments: ["synth", "electric piano", "drum machine", "vocal pads"],
  },
  {
    key: "rock",
    aliases: ["rock", "摇滚"],
    zh: "摇滚",
    en: "rock",
    zhInstruments: ["失真吉他", "重鼓", "贝斯"],
    enInstruments: ["distorted guitar", "heavy drums", "bass"],
  },
  {
    key: "electronic",
    aliases: ["electronic", "edm", "电子", "synth", "synthwave", "house", "techno"],
    zh: "电子",
    en: "electronic",
    zhInstruments: ["琶音合成器", "电子鼓", "侧链压缩垫"],
    enInstruments: ["arpeggiated synth", "digital drums", "sidechain pads"],
  },
  {
    key: "hiphop",
    aliases: ["hip hop", "hip-hop", "rap", "嘻哈", "说唱", "trap", "陷阱"],
    zh: "嘻哈",
    en: "hip-hop",
    zhInstruments: ["808 低音", "鼓机", "采样切片"],
    enInstruments: ["808 bass", "drum machine", "sampled chops"],
  },
  {
    key: "rnb",
    aliases: ["rnb", "r&b", "灵魂乐", "soul", "放克", "funk"],
    zh: "R&B",
    en: "R&B",
    zhInstruments: ["丝滑贝斯", "电钢琴", "和声垫"],
    enInstruments: ["smooth bass", "electric piano", "vocal pads"],
  },
  {
    key: "ballad",
    aliases: ["ballad", "抒情", "情歌"],
    zh: "抒情",
    en: "ballad",
    zhInstruments: ["钢琴", "弦乐", "原声吉他"],
    enInstruments: ["piano", "strings", "acoustic guitar"],
  },
  {
    key: "jazz",
    aliases: ["jazz", "爵士"],
    zh: "爵士",
    en: "jazz",
    zhInstruments: ["萨克斯", "行走贝斯", "刷鼓"],
    enInstruments: ["saxophone", "walking bass", "brushed drums"],
  },
  {
    key: "classical",
    aliases: ["classical", "古典", "交响", "室内乐", "baroque", "巴洛克", "浪漫主义"],
    zh: "古典",
    en: "classical",
    zhInstruments: ["弦乐四重奏", "钢琴", "长笛"],
    enInstruments: ["string quartet", "piano", "flute"],
  },
  {
    key: "folk",
    aliases: ["folk", "民谣", "acoustic", "乡村", "country", "民歌"],
    zh: "民谣",
    en: "folk",
    zhInstruments: ["木吉他", "口琴", "手风琴"],
    enInstruments: ["acoustic guitar", "harmonica", "accordion"],
  },
  {
    key: "ancient",
    aliases: ["ancient", "古风", "中国风", "chinese"],
    zh: "古风",
    en: "ancient",
    zhInstruments: ["古筝", "竹笛", "琵琶", "二胡"],
    enInstruments: ["guzheng", "bamboo flute", "pipa"],
  },
  {
    key: "metal",
    aliases: ["metal", "金属", "punk", "朋克", "硬摇滚", "哥特"],
    zh: "金属",
    en: "metal",
    zhInstruments: ["双踩鼓", "失真吉他", "低吼"],
    enInstruments: ["double-kick drums", "distorted guitars", "growl vocals"],
  },
  {
    key: "ambient",
    aliases: ["ambient", "氛围", "环境", "meditation", "冥想", "chillout", "new age", "新世纪"],
    zh: "氛围",
    en: "ambient",
    zhInstruments: ["氛围垫音", "钢琴残响", "环境采样"],
    enInstruments: ["ambient pads", "reverbed piano", "field recordings"],
  },
  {
    key: "epic",
    aliases: ["epic", "史诗", "cinematic", "电影", "配乐"],
    zh: "史诗",
    en: "epic",
    zhInstruments: ["管弦乐团", "合唱", "定音鼓"],
    enInstruments: ["orchestra", "choir", "timpani"],
  },
  {
    key: "latin",
    aliases: ["latin", "拉丁", "tango", "探戈", "samba", "桑巴", "flamenco", "弗拉门戈", "reggae", "雷鬼"],
    zh: "拉丁",
    en: "latin",
    zhInstruments: ["尼龙弦吉他", "手鼓", "小号"],
    enInstruments: ["nylon guitar", "hand percussion", "trumpet"],
  },
];

const FALLBACK_INSTRUMENTS_ZH = ["钢琴", "吉他", "弦乐", "合成器", "贝斯"];
const FALLBACK_INSTRUMENTS_EN = ["piano", "guitar", "strings", "synth", "bass"];

// ---------------------------------------------------------------------------
// 主题池：给「主题」一行提供大量现实语境，避免每批都千篇一律
// ---------------------------------------------------------------------------

const ZH_TOPICS = [
  "城市夜归", "久别重逢", "无疾而终", "单向暗恋", "三十岁的焦虑",
  "毕业告别", "异地恋", "亲情陪伴", "故乡变迁", "与自我和解",
  "重新出发", "孤独与自由", "夏日限定", "冬日暖阳", "春日迁徙",
  "秋日思念", "初入职场", "深夜加班", "通勤日常", "周末逃离",
  "旧友重逢", "错过与遗憾", "承诺与守候", "追梦路上", "平行人生",
  "独居生活", "分手后的雨", "暗夜微光", "少年心事", "老去的父母",
  "漂泊他乡", "治愈自己", "学会告别", "第一次心动", "说不出口的喜欢",
];

const EN_TOPICS = [
  "coming home late", "meeting again after years", "a love that quietly ended",
  "a one-sided crush", "late-twenties anxiety", "graduation farewell",
  "long-distance love", "family and care", "a hometown that changed",
  "making peace with yourself", "starting over", "loneliness and freedom",
  "a summer that felt endless", "warmth in winter", "spring migration",
  "autumn longing", "first-job nerves", "working past midnight",
  "the daily commute", "a weekend escape", "old friends reunited",
  "the one that got away", "a promise kept", "chasing a dream",
  "parallel lives", "living alone", "rain after a breakup",
  "a light in the dark", "boyhood worries", "parents growing older",
  "a stranger far from home", "healing yourself", "learning to let go",
];

// ---------------------------------------------------------------------------
// 场景池 —— 都带具体画面，便于直接当灵感描述使用
// ---------------------------------------------------------------------------

const ZH_SCENES = [
  "夏夜的海边", "清晨的地铁站", "深夜的录音棚", "城市的天台", "回乡的老街",
  "雨天的公交车", "雪山的营地", "校园的走廊", "加班到深夜的办公室", "黄昏的球场",
  "清晨的豆浆铺", "江边的长椅", "livehouse 的舞台", "高铁的车窗旁", "老城区的小巷",
  "海岛的码头", "山顶的日出", "夜市的烟火气", "图书馆的窗边", "老家的院子",
  "深夜的地铁末班车", "24 小时便利店", "空旷的地下停车场", "医院的走廊", "出租屋的窗边",
  "胡同口的路灯", "海边的公路", "山间的小路", "机场候机厅", "火车站站台",
  "校园天台", "图书馆自习室", "街角咖啡馆", "雨中的电话亭", "城市天桥",
  "夏夜的烧烤摊", "老家的灶台边", "古镇的石板路", "音乐节的草坪", "出租车后排",
  "宿舍的窗台", "冬天结霜的玻璃窗", "清晨的菜市场", "傍晚的操场", "录音棚的控制室",
  "婚礼的角落", "凌晨的网吧", "高架桥下的空地", "临街的洗衣店", "港口边的仓库",
];

const EN_SCENES = [
  "a seaside night in midsummer", "an empty subway car at dawn", "the studio at 3 a.m.",
  "a rooftop above the city", "the old street back home", "a rainy bus ride",
  "a camp under the snow mountain", "a school corridor after class", "a late-night office",
  "a bench by the river", "a small venue stage", "the window seat of a night train",
  "the last subway train", "a 24-hour convenience store", "an empty parking garage",
  "a hospital corridor", "the window of a rented room", "a streetlight at the alley mouth",
  "a coastal highway", "a mountain trail", "an airport waiting hall", "a train platform",
  "a school rooftop", "a quiet library", "a corner cafe", "a phone booth in the rain",
  "a city overpass", "a summer night food stall", "a kitchen back home", "an old town lane",
  "the lawn of a music festival", "the back seat of a taxi", "a dorm window",
  "frost on a winter window", "a morning wet market", "a playground at dusk",
  "a recording control room", "a corner at a wedding", "an all-night internet cafe",
  "a laundromat by the street",
];

// ---------------------------------------------------------------------------
// 情绪池
// ---------------------------------------------------------------------------

const ZH_MOODS = [
  "温柔", "倔强", "释然", "心动", "孤独", "热烈", "安静", "思念", "勇敢", "怅然",
  "期待", "治愈", "澎湃", "慵懒", "笃定", "清醒", "失落", "雀跃", "克制", "坦然",
  "怀念", "迷茫", "坚定", "柔软", "洒脱", "隐忍", "疲惫", "轻盈", "滚烫", "平静",
];

const EN_MOODS = [
  "tender", "stubborn", "relieved", "fluttering", "lonely", "fiery", "quiet", "longing",
  "brave", "wistful", "hopeful", "healing", "restless", "laid-back", "certain", "clear",
  "lost", "excited", "restrained", "at peace", "nostalgic", "confused", "resolute",
  "soft", "free", "patient", "weary", "light", "burning", "calm",
];

// ---------------------------------------------------------------------------
// 意象池 —— 具体的物件/细节，比抽象形容词更容易让模型出好歌
// ---------------------------------------------------------------------------

const ZH_IMAGERY = [
  "一把旧吉他", "半杯没喝完的咖啡", "循环播放的老歌", "路灯下被拉长的影子",
  "耳机里漏出的一首歌", "写满字的笔记本", "凌晨三点的窗外", "一张褪色的照片",
  "风里的口哨声", "没寄出的信", "车窗外的雨线", "掌心里的一点温度",
  "便利店的关东煮", "背包上的旧徽章", "桌角那盏小台灯", "没吃完的一碗泡面",
  "晾在阳台的白衬衫", "楼道的声控灯", "冰箱上贴着的便签", "一张用旧的公交卡",
  "皱掉的情书", "褪色的电影票", "窗台上那盆仙人掌", "戴坏的耳机",
  "背包里绕成一团的耳机线", "空了的矿泉水瓶", "便利店的热咖啡", "走廊尽头的灯",
  "楼梯间的水泥墙", "沙发上睡着的猫", "墙上泛黄的旧海报", "抽屉里的日记本",
  "一通未接来电", "正在加载的对话框", "凌晨准时响的闹钟", "被风吹动的窗帘",
  "落灰的自行车", "门口的旧球鞋", "磨旧的琴弦", "手机里没删的语音",
];

const EN_IMAGERY = [
  "an old guitar", "a half-finished cup of coffee", "a song on repeat",
  "a shadow stretched under a streetlight", "a faded photograph", "an unsent letter",
  "rain on the window", "a small desk lamp", "a worn badge on a backpack",
  "a cold bowl of noodles", "a white shirt drying on the balcony", "a motion-sensor hallway light",
  "a note stuck to the fridge", "a scuffed transit card", "a crumpled love letter",
  "a faded movie ticket", "a cactus on the windowsill", "a broken earphone",
  "tangled earphone wires in a bag", "an empty water bottle", "a warm coffee from the store",
  "the light at the end of the hallway", "a bare concrete stairwell wall",
  "a cat asleep on the sofa", "a yellowing poster on the wall", "a diary in the drawer",
  "a missed call", "a message still loading", "an alarm at midnight",
  "a curtain moving in the wind", "a dusty bicycle", "old sneakers by the door",
  "worn-out guitar strings", "a voice message never deleted",
];

// ---------------------------------------------------------------------------
// 收束句 / 结构建议 / 短歌名词库
// ---------------------------------------------------------------------------

const ZH_ENDINGS = [
  "听见自己的影子", "找到勇气的形状", "想起某个很久没联系的人", "允许自己慢下来",
  "相信明天会更好", "把遗憾轻轻放下", "发现原来一直都在", "学会和过去握手言和",
  "在人群里认出自己", "重新喜欢上生活", "把没说出口的话讲完", "安心地睡着",
];

const EN_ENDINGS = [
  "hear their own shadow", "find the shape of courage", "think of someone they lost touch with",
  "let themselves slow down", "believe tomorrow is kinder", "set the regret down gently",
  "realize it was always there", "make peace with the past", "recognize themselves in a crowd",
  "fall back in love with living", "finish the sentence they never said", "sleep without worry",
];

const ZH_STRUCTURES = [
  "主歌铺陈场景 → 预副歌转情绪 → 副歌点题 → 尾句留白",
  "主歌叙事细节 → 副歌重复金句 → 桥段反转 → 尾奏回首",
  "前奏氛围 → 主歌低语 → 副歌爆发 → 间奏留白 → 尾段收束",
  "A 段写景 → B 段写心 → 副歌写愿 → 结尾不点破",
  "主歌日常 → 预副歌提问 → 副歌回答 → 尾句自嘲",
  "第一人称独白 → 副歌集体合唱 → 桥段质问 → 安静收尾",
];

const EN_STRUCTURES = [
  "verse sets the scene -> pre-chorus turns inward -> chorus lands the hook -> a quiet last line",
  "verse tells details -> chorus repeats the hook -> bridge flips it -> outro looks back",
  "ambient intro -> whispered verse -> explosive chorus -> breathing interlude -> soft ending",
  "A-section paints the place -> B-section paints the heart -> chorus makes a wish -> no easy answer",
  "everyday verse -> questioning pre-chorus -> answering chorus -> self-mocking last line",
  "first-person monologue -> communal chorus -> accusing bridge -> quiet close",
];

/** 短歌名词库（2~3 字），组合后控制在 2~5 字，避免又怪又长。 */
const ZH_TITLE_NOUNS = [
  "晚风", "逆光", "旧巷", "潮汐", "星河", "烟火", "候鸟", "归途", "微光", "雨后",
  "远方", "清晨", "长街", "海风", "月光", "少年", "旅人", "站台", "枕边", "信封",
  "窗台", "落日", "夜航", "余温", "白昼", "夏夜", "冬雪", "旧梦", "山海", "街灯",
  "天桥", "南方", "北方", "风铃", "深海", "耳边", "巷口", "渡口", "晚霞", "雨后",
];

const EN_TITLE_NOUNS = [
  "Afterglow", "Sidewalk", "Harbor", "Ember", "Midnight", "Paper Planes",
  "Northbound", "Undertow", "Quiet Hours", "Open Roads", "Neon", "Letters",
  "Seabird", "Dust", "Blue Hour", "Slow Motion", "Aurora", "Tide",
];

// ---------------------------------------------------------------------------
// 分享文案模板（发布工坊 Caption）
// ---------------------------------------------------------------------------

const ZH_SHARE_PATTERNS = [
  (title, scene, imagery) =>
    `《${title}》上线了。\n灵感来自${scene}——${imagery}，还有一点没说出口的心情。\n如果你也在这样的时刻停留过，这首歌也许属于你。`,
  (title, scene, imagery) =>
    `写《${title}》的时候，脑子里一直是${scene}的画面。\n${imagery}，和那些没来得及说完的话，都写进副歌里了。\n戴上耳机听一遍吧。`,
  (title, scene, imagery) =>
    `新歌《${title}》。\n从${scene}开始，到${imagery}结束，中间是很多人的日常。\n希望它在你的某个深夜，刚好响起。`,
];

const EN_SHARE_PATTERNS = [
  (title, scene, imagery) =>
    `"${title}" is out now.\nIt started with ${scene} — ${imagery}, and a feeling I couldn't quite name.\nIf you've stood in a moment like that, this one is for you.`,
  (title, scene, imagery) =>
    `I kept seeing ${scene} while writing "${title}".\n${imagery} and the words I never got to say ended up in the chorus.\nPut your headphones on for this one.`,
];

// ---------------------------------------------------------------------------
// 带种子的伪随机
// ---------------------------------------------------------------------------

/**
 * mulberry32 —— 轻量确定性伪随机数生成器。
 * @param {number} a 种子
 * @returns {() => number} 返回 0~1 的随机函数
 */
function mulberry32(a) {
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 把任意字符串转成 32 位整数种子。
 * @param {string} str
 * @returns {number}
 */
function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 从数组中随机取一项。
 * @template T
 * @param {() => number} rand
 * @param {T[]} arr
 * @returns {T}
 */
const pick = (rand, arr) => arr[Math.floor(rand() * arr.length)];

/**
 * 把页面传入的风格字符串（可能是中文名、英文标签或一段标签串）归一到风格档案。
 * @param {string} style
 * @returns {object|null} 命中的 STYLE_PROFILES 项，未命中返回 null
 */
function resolveStyleProfile(style) {
  const s = String(style || "").toLowerCase();
  if (!s) return null;
  return (
    STYLE_PROFILES.find((p) => p.aliases.some((a) => s.includes(a.toLowerCase()))) || null
  );
}

/**
 * 生成用于展示的简短风格标签：
 *   - 优先保留页面已选的风格（取前两个标签，避免过长标签串撑爆文案）
 *   - 未选风格时用档案名或随机风格名
 * @param {() => number} rand
 * @param {string} style
 * @param {object|null} profile
 * @param {boolean} isZh
 * @returns {string}
 */
function shortStyleLabel(rand, style, profile, isZh) {
  const raw = String(style || "").trim();
  if (raw) {
    const parts = raw.split(/[,/，、|｜]/).map((x) => x.trim()).filter(Boolean);
    const label = parts.slice(0, 2).join(" / ") || raw;
    return label.slice(0, 30);
  }
  if (profile) return isZh ? profile.zh : profile.en;
  return pick(rand, STYLE_PROFILES)[isZh ? "zh" : "en"];
}

/**
 * 生成 2~5 字的自然短歌名，替代旧的「前缀 + 器乐后缀」拼接。
 * @param {() => number} rand
 * @param {boolean} isZh
 * @returns {string}
 */
function makeShortTitle(rand, isZh) {
  const noun = pick(rand, isZh ? ZH_TITLE_NOUNS : EN_TITLE_NOUNS);
  if (!isZh) {
    const patterns = [
      () => noun,
      () => `${noun} Again`,
      () => `All About ${noun}`,
      () => `${noun} & You`,
      () => `Letters to ${noun}`,
    ];
    return pick(rand, patterns)();
  }
  const patterns = [
    () => noun,
    () => `${noun}未眠`,
    () => `${noun}如故`,
    () => `${noun}与你`,
    () => `写给${noun}`,
    () => `${noun}以后`,
    () => `关于${noun}`,
  ];
  return pick(rand, patterns)();
}

/**
 * 统一「歌曲创作简报」：三个 AI 页面共用的文案骨架。
 * @param {() => number} rand
 * @param {boolean} isZh
 * @param {{ style?: string, seed?: string }} ctx
 * @returns {string}
 */
function buildSongBrief(rand, isZh, { style = "", seed = "" } = {}) {
  const profile = resolveStyleProfile(style);
  const topics = isZh ? ZH_TOPICS : EN_TOPICS;
  const scenes = isZh ? ZH_SCENES : EN_SCENES;
  const moods = isZh ? ZH_MOODS : EN_MOODS;
  const imageryPool = isZh ? ZH_IMAGERY : EN_IMAGERY;
  const endings = isZh ? ZH_ENDINGS : EN_ENDINGS;
  const structures = isZh ? ZH_STRUCTURES : EN_STRUCTURES;

  const topic = pick(rand, topics);
  const scene = pick(rand, scenes);
  const imagery1 = pick(rand, imageryPool);
  let imagery2 = pick(rand, imageryPool);
  for (let i = 0; i < 6 && imagery2 === imagery1; i += 1) imagery2 = pick(rand, imageryPool);
  const moodFrom = pick(rand, moods);
  let moodTo = pick(rand, moods);
  for (let i = 0; i < 6 && moodTo === moodFrom; i += 1) moodTo = pick(rand, moods);
  const ending = pick(rand, endings);
  const structure = pick(rand, structures);

  const styleLabel = shortStyleLabel(rand, style, profile, isZh);
  const instruments = profile
    ? isZh
      ? profile.zhInstruments
      : profile.enInstruments
    : isZh
      ? FALLBACK_INSTRUMENTS_ZH
      : FALLBACK_INSTRUMENTS_EN;
  const instr = pick(rand, instruments);
  const title = makeShortTitle(rand, isZh);

  const lines = isZh
    ? [
      `歌名：${title}`,
      `主题：${topic}｜场景：${scene}`,
      `风格：${styleLabel}｜配器：${instr}`,
      `情绪：${moodFrom}→${moodTo}`,
      `画面：${imagery1}、${imagery2}`,
      `结构：${structure}`,
      `一句：${scene}，${imagery1}，${moodTo}的声音，让听众${ending}。`,
    ]
    : [
      `Title: ${title}`,
      `Theme: ${topic} | Scene: ${scene}`,
      `Style: ${styleLabel} | Instruments: ${instr}`,
      `Mood: ${moodFrom} -> ${moodTo}`,
      `Imagery: ${imagery1}, ${imagery2}`,
      `Structure: ${structure}`,
      `Hook: ${scene}, ${imagery1}, a ${moodTo} voice — so they ${ending}.`,
    ];

  // 用户已有输入时保留原意（截断避免撑爆 200 字输入框）
  if (seed && seed.trim()) {
    const trimmed = seed.trim().slice(0, 40);
    lines.push(isZh ? `原始想法：${trimmed}` : `From your idea: ${trimmed}`);
  }

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// 本地模板生成
// ---------------------------------------------------------------------------

/**
 * 用本地词池生成候选文案。
 *
 * @param {object} opts
 * @param {string} opts.kind - song | inspiration | lyrics | share | title
 * @param {string} opts.seed - 用户当前输入（作为上下文/种子，可为空）
 * @param {string} opts.title - 歌曲标题（share/title 用）
 * @param {string} opts.style - 音乐风格（如「流行」「摇滚」或标签串）
 * @param {string} opts.lang - zh | en
 * @param {number} opts.count - 候选数量
 * @returns {string[]} 候选文案列表
 */
/**
 * polish 模式两阶段流程：
 *
 * Phase 1 — 补全（complete）：把零散 seed 变成完整可感知的句子。
 *   seed 可能是：零散词（"雨夜"）、短语（"好人與壞人"）、残缺句
 *   → 补成：完整的主谓宾 + 场景/时间/情绪 的一句话。
 *   → 如果 seed 本身已经是完整句就复用，只加氛围前缀。
 *
 * Phase 2 — 修饰（decorate）：基于补全后的完整句，做多维度联想扩展。
 *   覆盖 6 个维度，每条候选选 1~2 个维度叠加，产出 3 个风格各异的修饰版本。
 *   每个候选必须保留 seed 的核心语义，不能跑题。
 *
 * 核心约束：不凭空造歌——只修饰用户给的核心，让它有画面感、有情绪、适合做歌词。
 */

// Phase 1 — 补全模板（把 seed 变成完整句）
const ZH_COMPLETE_PATTERNS = [
  (seed, rand) => `我想起了${seed}，那让我感到${pick(rand, ZH_MOODS)}。`,
  (seed, rand) => `在${pick(rand, ZH_SCENES)}，有人在${seed}，周围飘着${pick(rand, ZH_IMAGERY)}。`,
  (seed, rand) => `${seed}的时候，时间好像停住了，连${pick(rand, ZH_IMAGERY)}都变得${pick(rand, ZH_MOODS)}。`,
  (seed, rand) => `${seed}，像一场${pick(rand, ZH_MOODS)}的梦，醒来只剩${pick(rand, ZH_IMAGERY)}。`,
  (seed, rand) => `${pick(rand, ZH_SCENES)}里的${seed}，让${pick(rand, ZH_MOODS)}的人想起${pick(rand, ZH_IMAGERY)}。`,
  (seed, rand) => `${seed}从${pick(rand, ZH_SCENES)}走来，带着${pick(rand, ZH_IMAGERY)}和${pick(rand, ZH_MOODS)}。`,
];
const EN_COMPLETE_PATTERNS = [
  (seed, rand) => `I thought about ${seed}, and it made me feel ${pick(rand, EN_MOODS)}.`,
  (seed, rand) => `In ${pick(rand, EN_SCENES)}, someone is ${seed}, surrounded by ${pick(rand, EN_IMAGERY)}.`,
  (seed, rand) => `When ${seed}, time seems to stop — even ${pick(rand, EN_IMAGERY)} feels ${pick(rand, EN_MOODS)}.`,
  (seed, rand) => `${seed}, like a ${pick(rand, EN_MOODS)} dream — waking up left only ${pick(rand, EN_IMAGERY)}.`,
  (seed, rand) => `${seed} in ${pick(rand, EN_SCENES)} makes ${pick(rand, EN_MOODS)} people think of ${pick(rand, EN_IMAGERY)}.`,
  (seed, rand) => `${seed} walked in from ${pick(rand, EN_SCENES)}, carrying ${pick(rand, EN_IMAGERY)} and feeling ${pick(rand, EN_MOODS)}.`,
];

// Phase 2 — 修饰维度（每个维度对补全后的句子做一层增强）
const ZH_DECORATE_DIMS = [
  (full, coreSeed, rand) => `${full} 耳边还能听见${pick(rand, ZH_IMAGERY)}的声音，空气里混着${pick(rand, ZH_SCENES)}的气息。`,
  (full, coreSeed, rand) => `${full} 先是${pick(rand, ZH_MOODS)}，然后慢慢${pick(rand, ZH_MOODS)}，最后只剩${pick(rand, ZH_MOODS)}。`,
  (full, coreSeed, rand) => `${full} 这一切像${pick(rand, ZH_IMAGERY)}，在${pick(rand, ZH_SCENES)}里慢慢化开。`,
  (full, coreSeed, rand) => `${full} 站在远处看，它像${pick(rand, ZH_IMAGERY)}；走进去才发现，${coreSeed}本来就属于这里。`,
  (full, coreSeed, rand) => `${full} 那一瞬${pick(rand, ZH_MOODS)}得像过了一整年，连${pick(rand, ZH_IMAGERY)}都记住了${coreSeed}。`,
  (full, coreSeed, rand) => `${full} 连${pick(rand, ZH_IMAGERY)}都停下了，它静静地看着${coreSeed}，也变得${pick(rand, ZH_MOODS)}起来。`,
];
const EN_DECORATE_DIMS = [
  (full, coreSeed, rand) => `${full} You can hear ${pick(rand, EN_IMAGERY)}, the air smells of ${pick(rand, EN_SCENES)}.`,
  (full, coreSeed, rand) => `${full} First feeling ${pick(rand, EN_MOODS)}, then slowly ${pick(rand, EN_MOODS)}, finally just ${pick(rand, EN_MOODS)}.`,
  (full, coreSeed, rand) => `${full} It's all like ${pick(rand, EN_IMAGERY)}, dissolving softly in ${pick(rand, EN_SCENES)}.`,
  (full, coreSeed, rand) => `${full} From afar it looked like ${pick(rand, EN_IMAGERY)} — up close, ${coreSeed} was always part of this.`,
  (full, coreSeed, rand) => `${full} That ${pick(rand, EN_MOODS)} moment lasted a whole year — even ${pick(rand, EN_IMAGERY)} remembers ${coreSeed}.`,
  (full, coreSeed, rand) => `${full} Even ${pick(rand, EN_IMAGERY)} stopped, watching ${coreSeed}, and became ${pick(rand, EN_MOODS)} too.`,
];

function isCompleteSentence(seed, isZh) {
  const s = seed.trim();
  if (!s) return false;
  if (/[。！？.!?…]$/.test(s)) return true;
  if (isZh) {
    return /[我他她它人们心爱生命]/.test(s) && /[想爱过在是走听见看见感觉记得忘记等待遇见失去拥有]/.test(s);
  }
  const hasSubj = /^(I|You|He|She|It|We|They|The|This|That|A|An|My|Your|His|Her|Our|Their|Things|People|Time|Love|Life|Death|Hope|Dream)/;
  const hasVerb = /\b(is|are|was|were|have|has|had|do|does|did|feel|felt|think|thought|see|saw|love|loved|miss|missed|remember|remembered|go|went|come|came)\b/i;
  return hasSubj.test(s) && hasVerb.test(s);
}

function extractCore(seed, isZh) {
  if (isZh) return seed.trim();
  return seed.trim().split(/\s+/).slice(0, 4).join(' ');
}

function buildPolishCaptions(rand, seed, style, isZh) {
  const trimmed = String(seed || "").trim();
  if (!trimmed) return [];

  const completePats = isZh ? ZH_COMPLETE_PATTERNS : EN_COMPLETE_PATTERNS;
  const decorateDims = isZh ? ZH_DECORATE_DIMS : EN_DECORATE_DIMS;
  const coreSeed = extractCore(trimmed, isZh);
  const alreadyComplete = isCompleteSentence(trimmed, isZh);

  const out = [];
  const used = new Set();

  for (let round = 0; round < 20 && out.length < 3; round += 1) {
    // Phase 1: 补全
    let fullSentence;
    if (alreadyComplete) {
      fullSentence = isZh
        ? `关于${coreSeed}——` + trimmed
        : `About ${coreSeed} — ` + trimmed;
    } else {
      fullSentence = completePats[round % completePats.length](trimmed, rand);
    }

    // Phase 2: 选 1 个修饰维度叠加
    const dim = decorateDims[round % decorateDims.length];
    const text = dim(fullSentence, coreSeed, rand);

    // 必须包含 coreSeed（防止跑题）
    if (!text.includes(coreSeed)) continue;
    if (!text || text.trim().length < 5) continue;
    if (used.has(text)) continue;

    used.add(text);
    out.push(text);
  }

  // Fallback：如果多轮后还是不够，直接用补全模板产出
  while (out.length < 3) {
    const fb = completePats[out.length % completePats.length](trimmed, rand);
    if (!used.has(fb) && fb.includes(coreSeed) && fb.trim().length >= 5) {
      used.add(fb);
      out.push(fb);
    } else break;
  }

  return out;
}

function buildLocalCaptions({
  kind = "song",
  seed = "",
  title = "",
  style = "",
  lang = "zh",
  count = 3,
}) {
  // 候选数量统一夹紧在 1~5（generateCaptions 之外的直接调用者也生效）
  count = Math.max(1, Math.min(5, Number(count) || 3));
  const isZh = lang !== "en";
  // 混入 Date.now() 让「换一批」确实产生变化
  const rand = mulberry32(hashSeed(`${kind}|${seed}|${title}|${style}|${Date.now()}`));

  // polish 是「修饰已有文字」，策略与其他 kind 不同——单独处理
  if (kind === "polish") {
    return buildPolishCaptions(rand, seed, style, isZh).slice(0, count);
  }

  const out = [];
  const used = new Set();

  for (let i = 0; i < count * 6 && out.length < count; i += 1) {
    let text = "";

    if (kind === "title") {
      text = makeShortTitle(rand, isZh);
      const existing = String(title || "").trim();
      if (existing && text === existing) continue;
    } else if (kind === "share") {
      const scene = pick(rand, isZh ? ZH_SCENES : EN_SCENES);
      const imagery = pick(rand, isZh ? ZH_IMAGERY : EN_IMAGERY);
      const patterns = isZh ? ZH_SHARE_PATTERNS : EN_SHARE_PATTERNS;
      text = pick(rand, patterns)(
        title || (isZh ? "这首新歌" : "this new song"),
        scene,
        imagery,
      );
      text += isZh
        ? `\n\n#ZMusic #原创音乐${style ? ` #${style}` : ""}`
        : `\n\n#ZMusic #OriginalMusic${style ? ` #${style.replace(/\s+/g, "")}` : ""}`;
    } else {
      // song / inspiration / lyrics：三页面统一的歌曲创作简报
      text = buildSongBrief(rand, isZh, { style, seed });
    }

    if (!used.has(text)) {
      used.add(text);
      out.push(text);
    }
  }

  return out;
}

/**
 * 生成候选文案（对外主入口）。
 *
 * @param {object} params
 * @param {string} [params.kind='song'] 文案类型
 * @param {string} [params.seed=''] 用户当前输入
 * @param {string} [params.title=''] 歌曲标题
 * @param {string} [params.style=''] 音乐风格
 * @param {string} [params.lang='zh'] 语言
 * @param {number} [params.count=3] 候选数量（1~5）
 * @returns {Promise<{captions: string[], source: 'llm'|'local'}>}
 */
async function generateCaptions({
  kind = "song",
  engine = "",
  seed = "",
  title = "",
  style = "",
  lang = "zh",
  count = 3,
} = {}) {
  const safeCount = Math.max(1, Math.min(5, Number(count) || 3));

  // Level 1：配置了 LLM 时优先使用（当前项目默认未配置，自动落到 Level 2）
  if (config.llmApiKey && config.llmBaseUrl) {
    try {
      const llmCaptions = await requestLlmCaptions({
        kind,
        engine,
        seed,
        title,
        style,
        lang,
        count: safeCount,
      });
      if (llmCaptions.length) return { captions: llmCaptions, source: "llm" };
    } catch (e) {
      logger.warn(`[AI 生词] LLM 生成失败，回退本地词池：${e.message}`);
    }
  }

  return {
    captions: buildLocalCaptions({
      kind,
      seed,
      title,
      style,
      lang,
      count: safeCount,
    }),
    source: "local",
  };
}

/**
 * 调用 OpenAI 兼容的 LLM 接口生成文案（Level 1，需配置 Key）。
 *
 * @param {object} opts 同 generateCaptions
 * @returns {Promise<string[]>}
 */
async function requestLlmCaptions({ kind, engine, seed, title, style, lang, count }) {
  const briefHint =
    "歌曲创作简报。严格按以下字段逐行输出（每行一个字段，不要编号、不要多余说明）：\n" +
    "歌名：（2~5 字，简洁自然，不要生僻词或长短语）\n" +
    "主题：<主题>｜场景：<具体场景>\n" +
    "风格：<曲风>｜配器：<主奏乐器>\n" +
    "情绪：<起始情绪>→<落点情绪>\n" +
    "画面：<具体意象 1>、<具体意象 2>\n" +
    "结构：<段落结构建议>\n" +
    "一句：<把场景、意象、情绪合成一句有画面感的话>";

  const kindHint =
    {
      song: briefHint,
      inspiration: briefHint,
      lyrics: briefHint,
      polish:
        "基于用户提供的文字做修饰/扩写。不要改变原意，保留核心主题，但让它更有画面感——可以加具体意象、情绪词、感官细节、比喻或不同视角。每条候选是一句话，适合做歌曲 prompt 或歌词开头。",
      share: "社交平台发布文案（有故事感，结尾带 3 个话题标签）",
      title: "歌曲标题（2~5 个字，简洁自然，不要生僻词或过长短语）",
    }[kind] || "歌曲相关文案";

  const prompt = `你是 ZMusic 的音乐文案助手。请生成 ${count} 条${kindHint}，语言：${lang === "en" ? "English" : "简体中文"}。
${engine ? `目标生成引擎：${engine}（Muse / Suno / Melo），请让文案贴合该平台常见曲风。` : ""}
${seed ? `用户的原始想法：${seed}` : "用户还没写任何想法，请自由发挥一个音乐场景。"}
${title ? `歌曲标题：${title}` : ""}
${style ? `音乐风格：${style}` : ""}
只输出文案，每条之间用单独一行 "---" 分隔，不要编号。`;

  const res = await fetch(
    `${config.llmBaseUrl.replace(/\/+$/, "")}/chat/completions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.llmApiKey}`,
      },
      body: JSON.stringify({
        model: config.llmModel || "gpt-4o-mini",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.9,
      }),
    },
  );

  if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || "";
  return text
    .split(/\n---\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, count);
}

export default {
  generateCaptions,
  buildLocalCaptions,
};
