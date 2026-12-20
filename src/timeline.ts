// 史实模式：电脑执掌的势力不再自行开战扩张，而是照这份进程，在史实年月拿下史实上拿下的城邑。
// 你执掌的一方不受约束；进程里要打到你头上时，那一国会照史实向你宣战，城要靠它真刀真枪来夺。
import type { World } from './world';
import {
  type State, atWar, allied, declareWar, makeAlliance, hasClaim, log, transferProvs,
} from './sim';

export type TimelineStep =
  /** by 在 [m, until] 之间逐月吞并 target 的全部城邑（provs 给出时只取这些城，from 限定原主）。 */
  | { kind: 'take'; m: number; until: number; by: string; target?: string; provs?: string[]; from?: string; note: string }
  | { kind: 'ally'; m: number; a: string; b: string; note: string };

const Y = (bc: number, mo = 1) => (260 - bc) * 12 + mo - 1; // 战国：前260年起
const C = (bc: number, mo = 1) => (206 - bc) * 12 + mo - 1; // 楚汉：前206年起
const S = (y: number, mo = 1) => (y - 208) * 12 + mo - 1; // 三国：208年起
const T = (y: number, mo = 1) => (y - 617) * 12 + mo - 1; // 隋末：617年起

const JING = ['jiangling', 'dangyang', 'yiling', 'changsha', 'wuling', 'lingling', 'guiyang'];

export const TIMELINE: Record<string, TimelineStep[]> = {
  warring: [
    { kind: 'take', m: Y(260, 4), until: Y(260, 10), by: 'qin', provs: ['changping'], note: '长平之役，白起坑赵卒四十万，秦得上党。' },
    { kind: 'take', m: Y(256), until: Y(256, 6), by: 'qin', target: 'zhou', note: '秦灭东西周，九鼎入秦。' },
    { kind: 'take', m: Y(256), until: Y(256, 8), by: 'chu', target: 'lu', note: '楚灭鲁。' },
    { kind: 'take', m: Y(249), until: Y(249, 6), by: 'qin', provs: ['chenggao', 'yangcheng'], from: 'han', note: '秦取韩成皋、荥阳，置三川郡。' },
    { kind: 'take', m: Y(247), until: Y(247, 8), by: 'qin', provs: ['jinyang', 'yuyu'], from: 'zhao', note: '秦取赵太原，置太原郡。' },
    { kind: 'take', m: Y(242), until: Y(241), by: 'qin', provs: ['puyang', 'zhaoge', 'tao'], note: '秦拔魏二十城，置东郡，卫君迁野王。' },
    { kind: 'take', m: Y(231), until: Y(230, 12), by: 'qin', target: 'han', note: '内史腾攻韩，虏韩王安，韩亡。' },
    { kind: 'take', m: Y(229), until: Y(228, 12), by: 'qin', target: 'zhao', note: '王翦破赵，虏赵王迁，赵亡。' },
    { kind: 'take', m: Y(226), until: Y(222, 6), by: 'qin', target: 'yan', note: '荆轲刺秦王不中，王翦伐燕，燕亡。' },
    { kind: 'take', m: Y(225), until: Y(225, 8), by: 'qin', target: 'wei', note: '王贲引河沟灌大梁，魏王假降，魏亡。' },
    { kind: 'take', m: Y(225), until: Y(223, 12), by: 'qin', target: 'chu', note: '王翦以六十万众伐楚，项燕兵败，楚亡。' },
    { kind: 'take', m: Y(221), until: Y(221, 6), by: 'qin', target: 'qi', note: '王贲自燕南攻齐，齐王建降，秦并天下。' },
  ],
  chuhan: [
    { kind: 'take', m: C(206, 8), until: C(206, 10), by: 'han', target: 'sai', note: '汉还定三秦，塞王司马欣降。' },
    { kind: 'take', m: C(206, 8), until: C(206, 10), by: 'han', target: 'di', note: '翟王董翳降汉。' },
    { kind: 'take', m: C(206, 8), until: C(205, 6), by: 'han', target: 'yong', note: '汉引水灌废丘，章邯自杀，雍亡。' },
    { kind: 'take', m: C(205, 1), until: C(205, 3), by: 'han', target: 'henan', note: '河南王申阳降汉。' },
    { kind: 'take', m: C(205, 1), until: C(205, 4), by: 'han', target: 'hann', note: '韩王信略定韩地。' },
    { kind: 'take', m: C(205, 3), until: C(205, 4), by: 'han', target: 'yin', note: '汉王渡平阴津，虏殷王司马卬。' },
    { kind: 'take', m: C(205, 9), until: C(205, 10), by: 'han', target: 'wei', note: '韩信木罂渡河，虏魏王豹。' },
    { kind: 'take', m: C(204, 1), until: C(204, 4), by: 'han', target: 'zhao', note: '井陉背水一战，韩信破赵，斩成安君。' },
    { kind: 'take', m: C(204, 6), until: C(204, 9), by: 'chu', target: 'jiujiang', note: '项声、龙且攻九江，英布兵败走汉。' },
    { kind: 'ally', m: C(204, 5), a: 'han', b: 'yan', note: '燕王臧荼降汉。' },
    { kind: 'take', m: C(203, 1), until: C(203, 5), by: 'han', target: 'qi', note: '韩信破齐，潍水斩龙且。' },
    { kind: 'take', m: C(203, 6), until: C(202, 12), by: 'han', target: 'chu', note: '垓下之围，四面楚歌，项羽自刎乌江。' },
    { kind: 'ally', m: C(202, 2), a: 'han', b: 'hengshan', note: '衡山王吴芮徙为长沙王，附汉。' },
    { kind: 'take', m: C(202, 12), until: C(201, 3), by: 'han', target: 'linjiang', note: '汉虏临江王共尉。' },
    { kind: 'take', m: C(201, 7), until: C(201, 10), by: 'han', target: 'yan', note: '燕王臧荼反，汉王亲征虏之。' },
  ],
  sanguo: [
    { kind: 'take', m: S(209), until: S(209, 12), by: 'wu', provs: ['jiangling', 'yiling'], from: 'wei', note: '周瑜围江陵一年，曹仁弃城北走。' },
    { kind: 'take', m: S(209), until: S(209, 6), by: 'shu', target: 'jingnan', note: '武陵、长沙、桂阳、零陵四郡太守皆降刘备。' },
    { kind: 'take', m: S(210, 3), until: S(210, 9), by: 'wu', target: 'jiao', note: '步骘南下，士燮率交州归附孙权。' },
    { kind: 'take', m: S(211, 9), until: S(214), by: 'wei', target: 'liang', note: '曹操破马超、韩遂于潼关，凉州渐平。' },
    { kind: 'take', m: S(212, 12), until: S(214, 5), by: 'shu', target: 'yi', note: '刘备围成都，刘璋出降。' },
    { kind: 'take', m: S(215, 3), until: S(215, 7), by: 'wei', target: 'zhang', note: '曹操征汉中，张鲁降。' },
    { kind: 'take', m: S(219), until: S(219, 5), by: 'shu', provs: ['dingjunshan', 'nanzheng', 'xicheng'], from: 'wei', note: '定军山斩夏侯渊，刘备取汉中，称汉中王。' },
    { kind: 'take', m: S(219, 11), until: S(219, 12), by: 'wu', provs: JING, from: 'shu', note: '吕蒙白衣渡江，关羽败走麦城，荆州尽归东吴。' },
    { kind: 'take', m: S(238), until: S(238, 8), by: 'wei', target: 'liao', note: '司马懿灭公孙渊，辽东平。' },
  ],
  suimo: [
    { kind: 'take', m: T(617, 8), until: T(617, 11), by: 'tang', provs: ['huoyi', 'linfen', 'jiangjun', 'hedong', 'pingyi', 'daxing', 'fufeng'], from: 'sui', note: '李渊破霍邑，渡河入关，克长安。' },
    { kind: 'take', m: T(618, 6), until: T(618, 9), by: 'wu', provs: ['jiangdu', 'danyang', 'piling', 'zhongli'], from: 'sui', note: '宇文化及挟骁果北走，杜伏威据有江淮。' },
    { kind: 'take', m: T(618, 9), until: T(618, 10), by: 'sui', provs: ['luokou', 'hulao', 'yingchuan', 'dongjun'], from: 'wagang', note: '邙山之战，王世充大破李密。' },
    { kind: 'take', m: T(618, 8), until: T(618, 11), by: 'tang', target: 'qinxue', note: '浅水原之战，秦王破薛仁杲。' },
    { kind: 'take', m: T(618, 11), until: T(619, 3), by: 'tang', target: 'wagang', note: '瓦岗旧部徐世勣等以所部归唐。' },
    { kind: 'take', m: T(619, 5), until: T(619, 6), by: 'tang', target: 'lianglg', note: '李轨为部下所执，河西归唐。' },
    { kind: 'ally', m: T(619, 9), a: 'tang', b: 'wu', note: '杜伏威遣使降唐，受封吴王。' },
    { kind: 'take', m: T(620, 4), until: T(620, 6), by: 'tang', target: 'dingyang', note: '秦王破宋金刚，刘武周北逃突厥。' },
    { kind: 'take', m: T(620, 10), until: T(620, 12), by: 'tang', target: 'yan', note: '罗艺以幽州归唐。' },
    { kind: 'take', m: T(618), until: T(621, 6), by: 'tang', target: 'sui', note: '唐军四出收取隋室州郡；虎牢之战后王世充出降，隋亡。' },
    { kind: 'take', m: T(621, 5), until: T(621, 6), by: 'tang', target: 'xia', note: '虎牢之战，秦王擒窦建德。' },
    { kind: 'take', m: T(621, 10), until: T(621, 11), by: 'tang', target: 'liangxiao', note: '李靖下江陵，萧铣出降。' },
    { kind: 'take', m: T(622), until: T(622, 9), by: 'tang', target: 'chu', note: '林士弘败亡，江西归唐。' },
    { kind: 'take', m: T(624), until: T(624, 4), by: 'tang', target: 'wu', note: '辅公祏反于丹阳，唐平江淮。' },
    { kind: 'take', m: T(628, 4), until: T(628, 5), by: 'tang', target: 'shuo', note: '梁师都为部下所杀，天下一统。' },
  ],
};

/** 每月按史实进程推进一次（只在史实模式下）。 */
export function runTimeline(s: State, w: World) {
  if (!s.historical) return;
  const steps = TIMELINE[s.scenario] ?? [];
  s.timeline ??= {};
  steps.forEach((st, k) => {
    const key = `${k}`;
    if (s.timeline![key] === -1 || s.month < st.m) return;
    if (st.kind === 'ally') {
      if (s.timeline![key] !== undefined) return;
      s.timeline![key] = -1;
      const { a, b } = st;
      if (!s.nations[a]?.alive || !s.nations[b]?.alive || a === s.player || b === s.player || atWar(s, a, b) || allied(s, a, b)) return;
      makeAlliance(s, a, b);
      log(s, `史实：${st.note}`, 'diplo');
      return;
    }
    const by = st.by;
    if (!s.nations[by]?.alive || by === s.player) { s.timeline![key] = -1; return; }
    const ids = st.provs ? st.provs.map((id) => w.byId.get(id)).filter((i): i is number => i !== undefined) : null;
    const left = (ids ?? s.provs.map((_, i) => i)).filter((i) => {
      const o = s.provs[i].owner;
      if (!o || o === by) return false;
      if (st.target) return o === st.target;
      return st.from ? o === st.from : true;
    });
    // 打到你头上：照史实向你宣战（有宣称，不涨恶名），城要它自己来打
    const mine = left.filter((i) => s.provs[i].owner === s.player);
    if (mine.length && !atWar(s, by, s.player)) {
      for (const p of mine) if (!hasClaim(s, by, p)) s.claims.push({ by, prov: p, ready: s.month });
      declareWar(s, w, by, s.player);
    }
    const ai = left.filter((i) => s.provs[i].owner !== s.player);
    if (!ai.length) { if (!mine.length || s.month > st.until) s.timeline![key] = -1; return; }
    // 本月该拿几座：剩下的平摊到余下月份，先拿与自家接壤的，都城放最后；过了期限一并拿完
    const monthsLeft = Math.max(1, st.until - s.month + 1);
    let k2 = s.month >= st.until ? ai.length : Math.ceil(ai.length / monthsLeft);
    const taken: number[] = [];
    const touches = (i: number) => w.provs[i].neighbors.some((x) => s.provs[x].owner === by || taken.includes(x));
    const isCapital = (i: number) => Object.values(s.nations).some((n) => n.capital === i && n.alive && n.id !== by);
    while (k2 > 0) {
      const rest = ai.filter((i) => !taken.includes(i));
      if (!rest.length) break;
      const pick = rest.filter(touches).sort((a, b) => Number(isCapital(a)) - Number(isCapital(b)))[0]
        ?? (s.month >= st.until ? rest[0] : undefined);
      if (pick === undefined) break;
      taken.push(pick); k2--;
    }
    if (!taken.length) return;
    s.timeline![key] = s.month;
    // 这一步拿完了才记一句史实（史实多写的是结局）
    const last = taken.length === ai.length;
    if (last) log(s, `史实：${st.note}`, 'war');
    transferProvs(s, taken, by);
    if (last && !mine.length) s.timeline![key] = -1;
  });
}

/** 史实模式下，电脑与电脑之间不自行开战、议和、攻城。 */
export function aiFree(s: State, a: string, b: string | null) {
  if (!s.historical) return true;
  return a === s.player || b === s.player;
}
