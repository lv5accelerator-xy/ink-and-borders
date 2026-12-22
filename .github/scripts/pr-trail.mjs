// 留痕检查：PR 说明要写清议题、执行者、测试和未验证项；AI 的每个提交要带标记。
// 规则见根目录 AGENTS.md。标记是执行者自己填的，这里只查有没有写，不证明内容属实。
import { execFileSync } from "node:child_process";

const body = (process.env.PR_BODY ?? "").replace(/\r/g, "").replace(/<!--[\s\S]*?-->/g, "");
const problems = [];

// 取「## 标题」到下一个二级标题之间的内容
function section(title) {
  const lines = body.split("\n");
  const start = lines.findIndex((l) => l.trim() === `## ${title}`);
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith("## "));
  return (end < 0 ? rest : rest.slice(0, end)).join("\n").replace(/^[\s\-*]+$/gm, "").trim();
}

if (!/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|refs?)[ \t]+#\d+/i.test(body) && !/^[ \t]*无议题[：:][ \t]*\S/m.test(body)) {
  problems.push("没有关联议题。写 Closes #编号 或 Refs #编号；小改动写「无议题：原因」。");
}
for (const title of ["改了什么", "执行者", "测试", "未验证"]) {
  if (!section(title)) problems.push(`「## ${title}」是空的或缺失。没有内容也要写明，例如「无」或「未跑：原因」。`);
}

const human = /^人工/.test(section("执行者"));
if (!human) {
  // 和目标分支的最新位置比，分支合并过新的 main 时不会把别人的提交算进来
  const range = `origin/${process.env.BASE_REF}..${process.env.HEAD_SHA}`;
  const out = execFileSync("git", ["log", "--no-merges", "--format=%h%x1f%s%x1f%B%x1e", range], { encoding: "utf8" });
  for (const record of out.split("\x1e")) {
    const [sha, subject, message] = record.trim().split("\x1f");
    if (!sha) continue;
    const missing = ["AI-Agent", "AI-Model"].filter((k) => !new RegExp(`^${k}:[ \\t]*\\S`, "m").test(message));
    if (missing.length) problems.push(`提交 ${sha}（${subject}）缺少 ${missing.join("、")}。`);
  }
}

if (problems.length) {
  for (const p of problems) console.log(`::error title=留痕检查::${p}`);
  process.exit(1);
}
console.log("留痕检查通过。");
