const test = require("node:test");
const assert = require("node:assert/strict");
const { Writable } = require("node:stream");
const {
  activitySopPdf,
  formatActivitySopHtml,
  buildRecruitmentCopy,
  buildMethodologyPoints,
  splitChecklistItems
} = require("../server/sop-pdf");

async function renderPdfBytes(activity) {
  const chunks = [];
  const output = new Writable({ write(chunk, _, done) { chunks.push(chunk); done(); } });
  const finished = new Promise((resolve, reject) => { output.on("finish", resolve); output.on("error", reject); });
  const pdf = activitySopPdf(activity);
  pdf.pipe(output);
  pdf.end();
  await finished;
  return Buffer.concat(chunks);
}

test("中文活动方案生成标准 PDF 文件，含长篇多页流程与签到免责页", async () => {
  const bytes = await renderPdfBytes({
    title: "复古国潮肖像美拍活动",
    intro: "银发社群活动执行方案",
    category: "摄影",
    city: "北京",
    featured: true,
    methodology: "先用低门槛体验建立信任\n现场出片后 24 小时私聊承接",
    highlights: ["体验民国风格造型", "拍摄个人肖像"],
    schedule: [{ time: "09:00", item: "签到与破冰" }, { time: "10:00", item: "造型与拍摄" }],
    plan: {
      target: "完成现场体验与活动后回访。".repeat(200),
      materials: "服装、相机与灯光、签到笔",
      staffing: "主理人、摄影师、现场执行",
      conversion: "24 小时内私聊",
      risk: "现场安全预案"
    }
  });
  assert.equal(bytes.subarray(0, 8).toString(), "%PDF-1.3");
  assert.ok(bytes.length > 10000);
  assert.ok((bytes.toString("latin1").match(/\/Type \/Page\b/g) || []).length >= 3);
});

test("B2B 工具包辅助函数：提炼方法论、拼装群招募文案、拆解勾选清单", () => {
  const copy = buildRecruitmentCopy({
    title: "春日茶话会",
    intro: "老友相聚轻松聊天",
    highlights: ["手冲茶品鉴", "拍立得留念"],
    location: "社区文化站",
    duration: "2小时",
    capacity: "20人",
    price: "39元/人"
  });
  assert.match(copy, /【活动招募】春日茶话会/);
  assert.match(copy, /手冲茶品鉴/);
  assert.match(copy, /📍 活动地点：社区文化站/);
  assert.match(copy, /💰 参与费用：39元\/人/);

  const explicit = buildMethodologyPoints({ methodology: "要点一\n要点二" });
  assert.deepEqual(explicit, ["要点一", "要点二"]);

  const synthesized = buildMethodologyPoints({
    highlights: ["亮点A", "亮点B"],
    plan: { target: "拉新破冰", conversion: "邀约下场", risk: "防滑倒" }
  });
  assert.equal(synthesized.length, 4);
  assert.match(synthesized[0], /活动定位：拉新破冰/);
  assert.match(synthesized[1], /核心抓手：亮点A；亮点B/);

  assert.deepEqual(splitChecklistItems("茶具、茶叶，签到表；应急箱"), ["茶具", "茶叶", "签到表", "应急箱"]);
  assert.deepEqual(splitChecklistItems("", ["默认项"]), ["默认项"]);
});

test("formatActivitySopHtml 输出完整 B2B 执行工具包并转义用户输入", () => {
  const html = formatActivitySopHtml({
    title: "银发声乐沙龙<script>alert(1)</script>",
    intro: "轻松学唱经典老歌",
    featured: true,
    category: "声乐",
    city: "上海",
    price: "59元/人",
    capacity: "25人",
    duration: "2.5小时",
    location: "街道活动中心",
    highlights: ["专业老师带唱", "集体大合唱录制"],
    schedule: [{ time: "14:00", item: "签到领歌单" }, { time: "14:30", item: "发声练习" }],
    plan: {
      target: "活跃社群氛围",
      materials: "音响、话筒、打印歌单",
      staffing: "主理人、声乐老师",
      conversion: "邀请加入声乐兴趣班",
      risk: "准备温水与座椅"
    }
  });
  assert.match(html, /精选必做/);
  assert.match(html, /主理人思考与方法论/);
  assert.match(html, /微信群招募文案/);
  assert.match(html, /当日活动时间轴（Runsheet）/);
  assert.match(html, /物料准备与人员分工勾选清单/);
  assert.match(html, /type="checkbox"/);
  assert.match(html, /银发活动签到与安全免责告知书/);
  assert.match(html, /waiver-table/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});
