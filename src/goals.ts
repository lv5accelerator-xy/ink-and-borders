// 历史目标：每个剧本每个可选势力五到七条，照史实进程排，完成后一次性奖励。只给玩家执掌之国用。

export interface Reward { gold?: number; stability?: number; infamy?: number; troops?: number; tech?: 'arms' | 'walls' | 'levy' | 'farm' | 'post' }
export interface GoalDef { title: string; take?: string[]; share?: number; reward: Reward }

const R1: Reward = { gold: 200, stability: 8 };
const R2: Reward = { tech: 'arms', troops: 1500 };
const R3: Reward = { gold: 300, infamy: -20, stability: 10 };
const R4: Reward = { troops: 2000, stability: 5 };
const R5: Reward = { tech: 'walls', gold: 150 };
const R6: Reward = { tech: 'levy', gold: 200 };
const R7: Reward = { tech: 'farm', infamy: -10 };
const g = (title: string, take: string[] | number, reward: Reward): GoalDef =>
  typeof take === 'number' ? { title, share: take, reward } : { title, take, reward };

export const GOALS: Record<string, GoalDef[]> = {
  // 战国
  'warring:qin': [g('长平之后，兵围邯郸', ['handan'], R1), g('东出函谷', ['daliang', 'xinzheng'], R2), g('天下过半', 0.5, R3), g('灭东周，迁九鼎', ['luoyi'], R4), g('王翦灭楚，取寿春', ['shouchun'], R5), g('王贲平燕，取辽东', ['liaodong'], R6), g('齐王建降，下临淄', ['linzi'], R7)],
  'warring:zhao': [g('北夺上党，西逼野王', ['yewang'], R1), g('渡河取安邑', ['anyi'], R2), g('赵并三晋', 0.3, R3), g('廉颇破燕，围蓟', ['ji'], R4), g('李牧北却匈奴', ['linhu', 'loufan'], R5), g('合纵攻秦，西取宜阳', ['yiyang'], R6)],
  'warring:chu': [g('北上宛邓', ['wan', 'deng'], R1), g('收复郢都江陵', ['nanjun'], R2), g('楚地千里', 0.4, R3), g('灭鲁，取曲阜', ['qufu'], R4), g('收复黔中', ['qianzhong'], R5), g('庄蹻入滇', ['dian'], R6)],
  'warring:qi': [g('西取陶与睢阳', ['tao', 'suiyang'], R1), g('北据河间平原', ['hejian', 'pingyuan'], R2), g('东帝复兴', 0.25, R3), g('并鲁，取曲阜', ['qufu'], R4), g('报乐毅之仇，取蓟', ['ji'], R5), g('西取卫地濮阳', ['puyang'], R6)],
  'warring:wei': [g('并韩取新郑', ['xinzheng'], R1), g('收复故都安邑', ['anyi'], R2), g('魏武卒再起', 0.15, R3), g('灭卫，取濮阳', ['puyang'], R4), g('信陵君合纵，取成皋', ['chenggao'], R5), g('收复河内野王', ['yewang'], R6)],
  'warring:han': [g('挟周室，取洛邑', ['luoyi'], R1), g('南取宛城', ['wan'], R2), g('劲韩', 0.12, R3), g('冯亭之地，收复长平', ['changping'], R4), g('收复野王', ['yewang'], R5), g('东并魏都大梁', ['daliang'], R6)],
  'warring:yan': [g('南下河间', ['hejian'], R1), g('乐毅伐齐，下临淄', ['linzi'], R2), g('燕地广袤', 0.2, R3), g('栗腹伐赵，取代', ['dai'], R4), g('秦开却东胡', ['donghu'], R5), g('东取朝鲜', ['chaoxian'], R6)],
  // 楚汉
  'chuhan:han': [g('暗度陈仓，还定三秦', ['feiqiu', 'yueyang'], R1), g('东出函谷，据洛阳荥阳', ['luoyang', 'xingyang'], R2), g('垓下，取彭城', ['pengcheng'], R3), g('韩信破魏，取安邑', ['anyi'], R4), g('背水一战，破井陉', ['jingxing'], R5), g('潍水破齐，取临淄', ['linzi'], R6), g('英布归汉，取六', ['liu'], R7)],
  'chuhan:chu': [g('北伐田荣，下临淄', ['linzi'], R1), g('西争荥阳', ['xingyang'], R2), g('霸王之业', 0.35, R3), g('巨鹿余威，北取巨鹿', ['julu'], R4), g('西入洛阳', ['luoyang'], R5), g('入汉中，擒刘邦', ['nanzheng'], R6)],
  'chuhan:qi': [g('南取薛与郯', ['xue', 'tan'], R1), g('西进定陶', ['tao'], R2), g('三齐之地', 0.2, R3), g('助陈馀复赵，取襄国', ['xiangguo'], R4), g('西击楚都彭城', ['pengcheng'], R5)],
  'chuhan:zhao': [g('西取上党', ['shangdang'], R1), g('北并燕蓟', ['ji'], R2), g('河北之主', 0.2, R3), g('西取晋阳', ['jinyang'], R4), g('南取朝歌', ['zhaoge'], R5)],
  'chuhan:yan': [g('南下巨鹿', ['julu'], R1), g('取邯郸', ['handan'], R2), g('燕赵之地', 0.18, R3), g('东取朝鲜', ['chaoxian'], R4), g('西取代地', ['dai'], R5)],
  'chuhan:wei': [g('东取洛阳', ['luoyang'], R1), g('西取栎阳', ['yueyang'], R2), g('西魏复振', 0.12, R3), g('东取荥阳', ['xingyang'], R4), g('取河内朝歌', ['zhaoge'], R5)],
  'chuhan:jiujiang': [g('南取邾与豫章', ['zhu', 'yuzhang'], R1), g('北取陈', ['chen'], R2), g('淮南之王', 0.1, R3), g('西取江陵', ['jiangling'], R4), g('东取吴', ['wu'], R5)],
  // 三国
  'sanguo:wei': [g('赤壁再战，取夏口', ['xiakou'], R1), g('平定江东，下吴', ['wu'], R2), g('西入成都', ['chengdu'], R3), g('汉中之战，取南郑', ['nanzheng'], R4), g('平定关陇，取金城', ['jincheng'], R5), g('远征辽东，取襄平', ['xiangping'], R6)],
  'sanguo:wu': [g('周瑜取江陵', ['jiangling'], R1), g('北上合肥', ['hefei'], R2), g('全据长江，取寿春', ['shouchun'], R3), g('湘水划界，取长沙桂阳', ['changsha', 'guiyang'], R4), g('步骘南下，取交州广信', ['guangxin'], R5), g('夷陵之战，取夷陵', ['yiling'], R6)],
  'sanguo:shu': [g('南征荆南四郡', ['changsha', 'wuling', 'lingling', 'guiyang'], R1), g('入蜀，取成都', ['chengdu'], R2), g('北伐，克长安', ['changan'], R3), g('定军山，取汉中', ['dingjunshan', 'nanzheng'], R4), g('襄樊之战，取襄阳', ['xiangyang'], R5), g('南征南中', ['nanzhong'], R6)],
  'sanguo:yi': [g('北取汉中南郑', ['nanzheng'], R1), g('东出三峡取江陵', ['jiangling'], R2), g('益州之外', 0.2, R3), g('东取上庸', ['shangyong'], R4), g('平定南中', ['nanzhong'], R5)],
  'sanguo:liang': [g('东取长安', ['changan'], R1), g('南下汉中', ['nanzheng'], R2), g('关陇之主', 0.15, R3), g('渡河取河东', ['hedong'], R4), g('东出洛阳', ['luoyang'], R5)],
  // 隋末
  'suimo:tang': [g('霍邑破宋老生，取河东', ['huoyi', 'hedong'], R1), g('入关取大兴', ['daxing'], R2), g('虎牢之后，取洛阳', ['luoyang'], R3), g('浅水原破薛仁杲，取秦州', ['tianshui'], R4), g('平刘武周，取马邑', ['mayi'], R5), g('李靖灭萧铣，取江陵', ['jiangling'], R6), g('擒窦建德，取乐寿', ['leshou'], R7)],
  'suimo:sui': [g('夺回洛口仓', ['luokou'], R1), g('北取晋阳', ['jinyang'], R2), g('平定河北，取乐寿', ['leshou'], R3), g('夺回黎阳仓', ['liyang'], R4), g('东出虎牢', ['hulao'], R5)],
  'suimo:wagang': [g('攻下东都洛阳', ['luoyang'], R1), g('南下江都', ['jiangdu'], R2), g('瓦岗称雄', 0.25, R3), g('北取魏郡', ['weijun'], R4), g('西入关中，取大兴', ['daxing'], R5)],
  'suimo:xia': [g('南取魏郡', ['weijun'], R1), g('援郑西进，取虎牢', ['hulao'], R2), g('入洛阳', ['luoyang'], R3), g('北取涿郡', ['zhuojun'], R4), g('东取齐郡', ['qijun'], R5)],
  'suimo:qinxue': [g('浅水原，东取扶风', ['qianshuiyuan', 'fufeng'], R1), g('入关取大兴', ['daxing'], R2), g('陇右关中', 0.15, R3), g('南取汉川', ['hanchuan'], R4), g('西并李轨，取武威', ['wuwei'], R5)],
  'suimo:liangxiao': [g('北取襄阳', ['xiangyang'], R1), g('西取巴蜀成都', ['chengdu'], R2), g('江汉之主', 0.2, R3), g('东取江夏', ['jiangxia'], R4), g('北上南阳', ['nanyang'], R5)],
  'suimo:wu': [g('渡江取江都', ['jiangdu'], R1), g('南取丹阳', ['danyang'], R2), g('江淮之主', 0.12, R3), g('东取吴郡', ['wujun'], R4), g('南取会稽', ['kuaiji'], R5)],
};

/** 奖励说明，如“200 金、稳定 +8”。 */
export function rewardText(r: Reward) {
  const names: Record<string, string> = { arms: '军械', walls: '城防', levy: '征募', farm: '屯田', post: '驿传' };
  return [r.gold && `${r.gold} 金`, r.stability && `稳定 +${r.stability}`, r.infamy && `恶名 ${r.infamy}`, r.troops && `援兵 ${r.troops}`, r.tech && `${names[r.tech]}升一级`].filter(Boolean).join('、');
}
