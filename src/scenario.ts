// 剧本：秦灭六国（前260年起）。坐标为近似今址，游戏化处理，不用于学术考证。

export type Personality = 'exp' | 'opp' | 'cau';

export interface NationDef {
  id: string;
  name: string; // 单字国名，地图大字
  full: string;
  color: string;
  capital: string; // province id
  ai: Personality;
  minor: boolean;
  blurb: string;
}

export const NATIONS: NationDef[] = [
  { id: 'qin', name: '秦', full: '秦国', color: '#3b3d5c', capital: 'xianyang', ai: 'exp', minor: false,
    blurb: '据关中之险，兵强马壮，巴蜀与南郡已入版图。长平前线正与赵军相持。' },
  { id: 'zhao', name: '赵', full: '赵国', color: '#d4a12f', capital: 'handan', ai: 'exp', minor: false,
    blurb: '胡服骑射之后，北控代与云中。长平一线与秦对峙，胜负未分。' },
  { id: 'chu', name: '楚', full: '楚国', color: '#c23b33', capital: 'chen', ai: 'opp', minor: false,
    blurb: '地方五千里，郢都新失，迁都于陈。地广而兵散，江东与湘中待整。' },
  { id: 'qi', name: '齐', full: '齐国', color: '#2c8db5', capital: 'linzi', ai: 'cau', minor: false,
    blurb: '东方大国，临淄富甲天下。五国伐齐之后元气渐复，少与秦争。' },
  { id: 'wei', name: '魏', full: '魏国', color: '#8a5fbf', capital: 'daliang', ai: 'cau', minor: false,
    blurb: '居中原四战之地，河西尽失，大梁城坚。东有宋地可图。' },
  { id: 'han', name: '韩', full: '韩国', color: '#d76a9c', capital: 'xinzheng', ai: 'cau', minor: false,
    blurb: '七雄中最弱，地狭民寡，夹在秦、魏、楚之间。上党已归赵。' },
  { id: 'yan', name: '燕', full: '燕国', color: '#4f9a3e', capital: 'ji', ai: 'opp', minor: false,
    blurb: '僻处北方，西邻赵，南望齐。辽东与东胡之地可以开拓。' },
  { id: 'zhou', name: '周', full: '东周', color: '#e9d7a2', capital: 'luoyi', ai: 'cau', minor: true, blurb: '' },
  { id: 'lu', name: '鲁', full: '鲁国', color: '#79b9a2', capital: 'qufu', ai: 'cau', minor: true, blurb: '' },
  { id: 'wey', name: '卫', full: '卫国', color: '#b6895c', capital: 'puyang', ai: 'cau', minor: true, blurb: '' },
];

export const PLAYABLE = NATIONS.filter((n) => !n.minor).map((n) => n.id);

/** 国策：某国独有的长处。电脑执掌时效果减半。 */
export interface Trait {
  name: string;
  lines: string[];     // 开局与面板里给玩家看的说明
  attack: number;      // 攻城推进速度倍数
  infamy: number;      // 侵略扩张恶名倍数
  coreMonths: number;  // 新得之地化为本土所需月数
  allyWill: number;    // 被它攻打的国家，其盟友出兵援救的意愿修正（负数为更不愿来）
}

export const TRAITS: Record<string, Trait> = {
  qin: {
    name: '商鞅变法',
    lines: ['攻城快三成', '扩张恶名少四成', '新地一年化为本土', '敌国盟友更不敢来援'],
    attack: 1.3, infamy: 0.6, coreMonths: 12, allyWill: -30,
  },
};

// [id, 名称, 经度, 纬度, 归属（null 为蛮荒）, 发展度]
export type SeedRow = [string, string, number, number, string | null, number];

export const SEEDS: SeedRow[] = [
  // 秦
  ['xianyang', '咸阳', 108.71, 34.33, 'qin', 10],
  ['yong', '雍', 107.4, 34.5, 'qin', 5],
  ['gui', '邽', 105.7, 34.58, 'qin', 3],
  ['longxi', '陇西', 103.9, 35.4, 'qin', 3],
  ['beidi', '北地', 107.6, 35.8, 'qin', 3],
  ['shangjun', '上郡', 109.5, 37.6, 'qin', 3],
  ['hanzhong', '汉中', 107.03, 33.07, 'qin', 5],
  ['jiameng', '葭萌', 105.8, 32.4, 'qin', 2],
  ['shu', '成都', 104.06, 30.66, 'qin', 7],
  ['bodao', '僰道', 104.6, 28.77, 'qin', 2],
  ['ba', '江州', 106.55, 29.56, 'qin', 4],
  ['wu_', '巫', 109.9, 31.07, 'qin', 2],
  ['shang', '商', 110.0, 33.85, 'qin', 3],
  ['wan', '宛', 112.53, 33.0, 'qin', 6],
  ['deng', '邓', 112.1, 32.05, 'qin', 3],
  ['nanjun', '江陵', 112.2, 30.35, 'qin', 6],
  ['qianzhong', '黔中', 110.4, 28.45, 'qin', 2],
  ['anyi', '安邑', 111.0, 35.1, 'qin', 6],
  ['yewang', '野王', 112.95, 35.08, 'qin', 3],
  // 赵
  ['handan', '邯郸', 114.48, 36.6, 'zhao', 9],
  ['jinyang', '晋阳', 112.55, 37.87, 'zhao', 6],
  ['changping', '长平', 112.9, 35.8, 'zhao', 4],
  ['yuyu', '阏与', 113.4, 37.1, 'zhao', 3],
  ['lishi', '离石', 111.13, 37.5, 'zhao', 2],
  ['yanmen', '雁门', 112.5, 39.4, 'zhao', 3],
  ['dai', '代', 114.6, 39.84, 'zhao', 4],
  ['yunzhong', '云中', 111.65, 40.6, 'zhao', 3],
  ['jiuyuan', '九原', 109.8, 40.65, 'zhao', 2],
  ['zhongshan', '灵寿', 114.38, 38.3, 'zhao', 4],
  ['hejian', '河间', 116.1, 38.4, 'zhao', 3],
  ['pingyuan', '平原', 116.43, 37.17, 'zhao', 3],
  // 魏
  ['daliang', '大梁', 114.35, 34.8, 'wei', 9],
  ['zhaoge', '朝歌', 114.2, 35.6, 'wei', 3],
  ['tao', '陶', 115.55, 35.07, 'wei', 4],
  ['suiyang', '睢阳', 115.65, 34.42, 'wei', 5],
  ['xu', '许', 113.85, 34.03, 'wei', 3],
  // 韩
  ['xinzheng', '新郑', 113.73, 34.4, 'han', 8],
  ['yiyang', '宜阳', 112.05, 34.48, 'han', 4],
  ['yangcheng', '阳城', 113.05, 34.4, 'han', 3],
  ['chenggao', '成皋', 113.3, 34.85, 'han', 3],
  ['pingyang', '平阳', 111.5, 36.08, 'han', 3],
  // 周、鲁、卫
  ['luoyi', '洛邑', 112.62, 34.72, 'zhou', 5],
  ['qufu', '曲阜', 116.99, 35.6, 'lu', 4],
  ['puyang', '濮阳', 115.03, 35.76, 'wey', 3],
  // 齐
  ['linzi', '临淄', 118.3, 36.85, 'qi', 10],
  ['jimo', '即墨', 120.45, 36.39, 'qi', 5],
  ['ju', '莒', 118.83, 35.58, 'qi', 4],
  ['donge', '东阿', 116.25, 36.33, 'qi', 4],
  ['lixia', '历下', 117.0, 36.67, 'qi', 4],
  ['xue', '薛', 117.25, 35.1, 'qi', 3],
  ['langya', '琅琊', 119.6, 35.8, 'qi', 3],
  ['raoan', '饶安', 117.4, 38.0, 'qi', 3],
  // 燕
  ['ji', '蓟', 116.38, 39.9, 'yan', 8],
  ['xiadu', '武阳', 115.5, 39.35, 'yan', 5],
  ['shanggu', '上谷', 115.6, 40.4, 'yan', 3],
  ['yuyang', '渔阳', 116.85, 40.38, 'yan', 3],
  ['lingzhi', '令支', 118.9, 39.9, 'yan', 2],
  ['youbeiping', '右北平', 118.6, 41.2, 'yan', 2],
  ['liaoxi', '辽西', 121.2, 41.5, 'yan', 2],
  ['liaodong', '辽东', 123.2, 41.27, 'yan', 3],
  // 楚
  ['chen', '陈', 114.88, 33.73, 'chu', 8],
  ['shouchun', '寿春', 116.78, 32.58, 'chu', 6],
  ['shangcai', '上蔡', 114.26, 33.26, 'chu', 3],
  ['chengyang', '城阳', 114.07, 32.13, 'chu', 3],
  ['qisi', '期思', 115.4, 32.2, 'chu', 3],
  ['hefei', '合肥', 117.27, 31.86, 'chu', 3],
  ['pengcheng', '彭城', 117.18, 34.26, 'chu', 5],
  ['xiapi', '下邳', 117.96, 34.32, 'chu', 4],
  ['lanling', '兰陵', 118.05, 34.85, 'chu', 3],
  ['guangling', '广陵', 119.42, 32.4, 'chu', 4],
  ['wu', '吴', 120.6, 31.3, 'chu', 6],
  ['kuaiji', '会稽', 120.58, 30.0, 'chu', 3],
  ['danyang', '丹阳', 118.75, 30.95, 'chu', 2],
  ['zhu', '邾', 114.87, 30.45, 'chu', 2],
  ['dongting', '洞庭', 113.1, 29.37, 'chu', 2],
  ['changsha', '长沙', 112.98, 28.2, 'chu', 4],
  ['yuzhang', '豫章', 115.9, 28.68, 'chu', 2],
  ['lingling', '零陵', 111.6, 26.2, 'chu', 2],
  ['chenxian', '郴', 113.0, 25.8, 'chu', 2],
  // 蛮荒之地（无主，可以开拓）
  ['qiang', '羌', 101.8, 36.6, null, 1],
  ['yuezhi', '月氏', 101.0, 38.6, null, 1],
  ['baiyang', '白羊', 106.5, 38.0, null, 1],
  ['loufan', '楼烦', 108.0, 39.4, null, 1],
  ['linhu', '林胡', 112.0, 41.6, null, 1],
  ['donghu', '东胡', 119.0, 42.0, null, 1],
  ['chaoxian', '朝鲜', 124.5, 40.2, null, 1],
  ['di', '氐', 105.0, 33.4, null, 1],
  ['ranmang', '冉駹', 103.0, 31.7, null, 1],
  ['zuodu', '筰都', 102.5, 29.9, null, 1],
  ['qiongdu', '邛都', 102.27, 27.9, null, 1],
  ['yelang', '夜郎', 105.9, 26.4, null, 1],
  ['qielan', '且兰', 107.6, 26.6, null, 1],
  ['dian', '滇', 102.7, 25.0, null, 1],
  ['kunming', '昆明', 100.6, 25.6, null, 1],
  ['xiou', '西瓯', 110.3, 25.27, null, 1],
  ['cangwu', '苍梧', 111.3, 23.6, null, 1],
  ['luoyue', '骆越', 108.35, 22.9, null, 1],
  ['nanyue', '南越', 113.27, 23.13, null, 1],
  ['yangyue', '扬越', 114.93, 25.83, null, 1],
  ['minyue', '闽越', 119.3, 26.08, null, 1],
  ['dongou', '东瓯', 120.65, 28.0, null, 1],
];

// 经典战役：所在城邑第一次在战争中易手时提示，并在城邑信息里显示。
export const BATTLES: Record<string, string> = {
  changping: '长平之战（前260年）：秦将白起大破赵括，赵军四十余万降卒被坑杀，赵国从此元气大伤。',
  handan: '邯郸之战（前259—前257年）：秦军围邯郸，魏信陵君窃符救赵，楚春申君发兵，三国合力解围。',
  jinyang: '晋阳之战（前455—前453年）：赵襄子据晋阳死守，联合韩、魏反攻智伯，奠定三家分晋。',
  yuyu: '阏与之战（前269年）：赵奢言“其道远险狭，譬之犹两鼠斗于穴中，将勇者胜”，于阏与大破秦军。',
  nanjun: '鄢郢之战（前279—前278年）：白起引水灌鄢，攻破楚都郢，楚国被迫迁都于陈。',
  jimo: '即墨之战（前279年）：田单以火牛阵夜袭燕军，尽复齐国七十余城。',
  yiyang: '伊阙之战（前293年）：白起于伊阙大破韩魏联军，斩首二十四万。',
  puyang: '马陵之战（前342年）：孙膑减灶诱敌，庞涓兵败马陵，魏国霸业由此中衰。',
  daliang: '桂陵之战（前354年）：齐军“围魏救赵”，孙膑于桂陵截击回援的魏军。',
  linzi: '济西之战（前284年）：乐毅率五国联军大破齐军，攻入临淄，齐国几近亡国。',
};

// 开局时的国家间好感（对称写一次即可）。
export const OPINIONS: [string, string, number][] = [
  ['qin', 'zhao', -60], ['qin', 'chu', -40], ['qin', 'han', -35], ['qin', 'wei', -30],
  ['qin', 'yan', 0], ['qin', 'qi', 10], ['qi', 'yan', -40], ['zhao', 'wei', 15],
  ['zhao', 'chu', 10], ['chu', 'lu', -20], ['wei', 'wey', 20], ['han', 'wei', 10],
  ['zhao', 'yan', -15],
];

export const INITIAL_INFAMY: Record<string, number> = { qin: 20 };

// 开局战争：前260年，秦赵相持于长平。
export const INITIAL_WARS: { att: string[]; def: string[]; name: string }[] = [
  { att: ['qin'], def: ['zhao'], name: '长平之役' },
];

export const START_YEAR_BC = 260; // 公元前
export const END_YEAR_BC = 221;
