// 历史目标：每个剧本每个可选势力三条，完成后一次性奖励。只给玩家执掌之国用。

export interface Reward { gold?: number; stability?: number; infamy?: number; troops?: number; tech?: 'arms' | 'walls' | 'levy' | 'farm' | 'post' }
export interface GoalDef { title: string; take?: string[]; share?: number; reward: Reward }

const R1: Reward = { gold: 200, stability: 8 };
const R2: Reward = { tech: 'arms', troops: 1500 };
const R3: Reward = { gold: 300, infamy: -20, stability: 10 };
const g = (title: string, take: string[] | number, reward: Reward): GoalDef =>
  typeof take === 'number' ? { title, share: take, reward } : { title, take, reward };

export const GOALS: Record<string, GoalDef[]> = {
  // 战国
  'warring:qin': [g('长平之后，兵围邯郸', ['handan'], R1), g('东出函谷', ['daliang', 'xinzheng'], R2), g('天下过半', 0.5, R3)],
  'warring:zhao': [g('北夺上党，西逼野王', ['yewang'], R1), g('渡河取安邑', ['anyi'], R2), g('赵并三晋', 0.3, R3)],
  'warring:chu': [g('北上宛邓', ['wan', 'deng'], R1), g('收复郢都江陵', ['nanjun'], R2), g('楚地千里', 0.4, R3)],
  'warring:qi': [g('西取陶与睢阳', ['tao', 'suiyang'], R1), g('北据河间平原', ['hejian', 'pingyuan'], R2), g('东帝复兴', 0.25, R3)],
  'warring:wei': [g('并韩取新郑', ['xinzheng'], R1), g('收复故都安邑', ['anyi'], R2), g('魏武卒再起', 0.15, R3)],
  'warring:han': [g('挟周室，取洛邑', ['luoyi'], R1), g('南取宛城', ['wan'], R2), g('劲韩', 0.12, R3)],
  'warring:yan': [g('南下河间', ['hejian'], R1), g('乐毅伐齐，下临淄', ['linzi'], R2), g('燕地广袤', 0.2, R3)],
  // 楚汉
  'chuhan:han': [g('暗度陈仓，还定三秦', ['feiqiu', 'yueyang'], R1), g('东出函谷，据洛阳荥阳', ['luoyang', 'xingyang'], R2), g('垓下，取彭城', ['pengcheng'], R3)],
  'chuhan:chu': [g('北伐田荣，下临淄', ['linzi'], R1), g('西争荥阳', ['xingyang'], R2), g('霸王之业', 0.35, R3)],
  'chuhan:qi': [g('南取薛与郯', ['xue', 'tan'], R1), g('西进定陶', ['tao'], R2), g('三齐之地', 0.2, R3)],
  'chuhan:zhao': [g('西取上党', ['shangdang'], R1), g('北并燕蓟', ['ji'], R2), g('河北之主', 0.2, R3)],
  'chuhan:yan': [g('南下巨鹿', ['julu'], R1), g('取邯郸', ['handan'], R2), g('燕赵之地', 0.18, R3)],
  'chuhan:wei': [g('东取洛阳', ['luoyang'], R1), g('西取栎阳', ['yueyang'], R2), g('西魏复振', 0.12, R3)],
  'chuhan:jiujiang': [g('南取邾与豫章', ['zhu', 'yuzhang'], R1), g('北取陈', ['chen'], R2), g('淮南之王', 0.1, R3)],
  // 三国
  'sanguo:wei': [g('赤壁再战，取夏口', ['xiakou'], R1), g('平定江东，下吴', ['wu'], R2), g('西入成都', ['chengdu'], R3)],
  'sanguo:wu': [g('周瑜取江陵', ['jiangling'], R1), g('北上合肥', ['hefei'], R2), g('全据长江，取寿春', ['shouchun'], R3)],
  'sanguo:shu': [g('南征荆南四郡', ['changsha', 'wuling', 'lingling', 'guiyang'], R1), g('入蜀，取成都', ['chengdu'], R2), g('北伐，克长安', ['changan'], R3)],
  'sanguo:yi': [g('北取汉中南郑', ['nanzheng'], R1), g('东出三峡取江陵', ['jiangling'], R2), g('益州之外', 0.2, R3)],
  'sanguo:liang': [g('东取长安', ['changan'], R1), g('南下汉中', ['nanzheng'], R2), g('关陇之主', 0.15, R3)],
  // 隋末
  'suimo:tang': [g('霍邑破宋老生，取河东', ['huoyi', 'hedong'], R1), g('入关取大兴', ['daxing'], R2), g('虎牢之后，取洛阳', ['luoyang'], R3)],
  'suimo:sui': [g('夺回洛口仓', ['luokou'], R1), g('北取晋阳', ['jinyang'], R2), g('平定河北，取乐寿', ['leshou'], R3)],
  'suimo:wagang': [g('攻下东都洛阳', ['luoyang'], R1), g('南下江都', ['jiangdu'], R2), g('瓦岗称雄', 0.25, R3)],
  'suimo:xia': [g('南取魏郡', ['weijun'], R1), g('援郑西进，取虎牢', ['hulao'], R2), g('入洛阳', ['luoyang'], R3)],
  'suimo:qinxue': [g('浅水原，东取扶风', ['qianshuiyuan', 'fufeng'], R1), g('入关取大兴', ['daxing'], R2), g('陇右关中', 0.15, R3)],
  'suimo:liangxiao': [g('北取襄阳', ['xiangyang'], R1), g('西取巴蜀成都', ['chengdu'], R2), g('江汉之主', 0.2, R3)],
  'suimo:wu': [g('渡江取江都', ['jiangdu'], R1), g('南取丹阳', ['danyang'], R2), g('江淮之主', 0.12, R3)],
};

/** 奖励说明，如“200 金、稳定 +8”。 */
export function rewardText(r: Reward) {
  const names: Record<string, string> = { arms: '军械', walls: '城防', levy: '征募', farm: '屯田', post: '驿传' };
  return [r.gold && `${r.gold} 金`, r.stability && `稳定 +${r.stability}`, r.infamy && `恶名 ${r.infamy}`, r.troops && `援兵 ${r.troops}`, r.tech && `${names[r.tech]}升一级`].filter(Boolean).join('、');
}
