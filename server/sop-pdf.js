const path = require("node:path");
const PDFDocument = require("pdfkit");

const FONT_PATH = path.join(__dirname, "fonts", "NotoSansCJKsc-Regular.otf");
const INK = "#2c2723";
const MUTED = "#6f665f";
const ACCENT = "#b9502e";
const LINE = "#e5d5c9";
const PAPER = "#faf5ef";

function value(input) {
  return String(input == null || input === "" ? "待补充" : input);
}

function splitChecklistItems(text, fallbackItems = []) {
  const items = String(text || "")
    .split(/[\n、，,;；]+/)
    .map(item => item.trim().replace(/^[□☐✓\-\d.、\s]+/, "").replace(/[。.]$/, ""))
    .filter(Boolean);
  return items.length ? items : fallbackItems;
}

function buildMethodologyPoints(activity) {
  const explicit = String(activity?.methodology || "")
    .split(/\n+/)
    .map(line => line.trim())
    .filter(Boolean);
  if (explicit.length) return explicit;

  const plan = activity?.plan || {};
  const points = [];
  if (plan.target) points.push(`活动定位：${String(plan.target).trim()}`);
  const highlights = (Array.isArray(activity?.highlights) ? activity.highlights : []).filter(Boolean).slice(0, 3);
  if (highlights.length) points.push(`核心抓手：${highlights.join("；")}`);
  if (plan.conversion) points.push(`承接思路：${String(plan.conversion).trim()}`);
  if (plan.risk) points.push(`风控底线：${String(plan.risk).trim()}`);
  return points.length ? points : ["先用低门槛体验建立信任，再通过现场高光记录与 24 小时回访完成社群沉淀。"];
}

function buildRecruitmentCopy(activity) {
  const title = String(activity?.title || "银发社群主题活动").trim();
  const intro = String(activity?.intro || "").trim();
  const highlights = (Array.isArray(activity?.highlights) ? activity.highlights : []).filter(Boolean).slice(0, 4);
  const lines = [`【活动招募】${title}`];
  if (intro) lines.push(intro);
  if (highlights.length) {
    lines.push("", "✨ 活动亮点：");
    highlights.forEach(item => lines.push(`- ${item}`));
  }
  const meta = [
    ["📍 活动地点", activity?.location],
    ["🕒 活动时长", activity?.duration],
    ["👥 招募人数", activity?.capacity],
    ["💰 参与费用", activity?.price]
  ].filter(([, val]) => String(val || "").trim());
  if (meta.length) {
    lines.push("");
    meta.forEach(([label, val]) => lines.push(`${label}：${String(val).trim()}`));
  }
  const contact = String(activity?.contact || "").trim() || "群内接龙或私信主理人报名";
  lines.push("", `📩 报名方式：${contact}`);
  return lines.join("\n");
}

function room(doc, height = 52) {
  if (doc.y + height > doc.page.height - doc.page.margins.bottom) doc.addPage();
}

function section(doc, title, content) {
  const body = value(content);
  const fullHeight = doc.fontSize(10.5).heightOfString(body, { lineGap: 4 }) + 50;
  const pageHeight = doc.page.height - doc.page.margins.top - doc.page.margins.bottom;
  room(doc, Math.min(fullHeight, pageHeight));
  doc.moveDown(0.65).fillColor(ACCENT).fontSize(13.5).text(title, { lineBreak: true });
  doc.moveDown(0.28).fillColor(INK).fontSize(10.5).text(body, { lineGap: 4 });
}

function numbered(values) {
  return (Array.isArray(values) ? values : []).filter(Boolean)
    .map((item, index) => `${index + 1}. ${item}`).join("\n") || "待补充";
}

function checklistText(items) {
  return items.map(item => `□ ${item}`).join("\n");
}

function drawWaiverSignInPage(doc, activity) {
  doc.addPage();
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

  doc.fillColor(ACCENT).fontSize(10).text("开开华彩 · 现场执行打印页");
  doc.moveDown(0.25).fillColor(INK).fontSize(17).text("银发活动签到与安全免责告知书");
  doc.moveDown(0.4).fillColor(MUTED).fontSize(9.5).text(
    `活动名称：${value(activity?.title)}    举办日期：____年__月__日    场地：____________    主理人：________`,
    { lineGap: 3 }
  );
  doc.moveDown(0.35);
  doc.fillColor(INK).fontSize(9.5).text([
    "安全与免责提示（请参与人签到前阅读并确认）：",
    "1. 本人确认自身健康状况适合参与本次活动；如有高血压、心脏病、骨关节不适等情况，已提前告知主理人并量力而行。",
    "2. 活动期间请遵守现场指引与动线安排，妥善保管个人随身及贵重物品；若感身体不适请立即向工作人员示意。",
    "3. 活动现场可能进行花絮拍照或短视频记录，用于活动相册分享与社群展示；如有不便入镜请提前告知现场人员。",
    "4. 签到即视为了解并同意上述安全提示，配合主办方完成当日活动安排。"
  ].join("\n"), { lineGap: 3 });

  doc.moveDown(0.55);
  const cols = [
    { label: "序号", w: 38 },
    { label: "姓名", w: 86 },
    { label: "联系电话", w: 118 },
    { label: "紧急联系人及电话", w: 146 },
    { label: "本人签字确认", w: width - 388 }
  ];
  const rowH = 25;
  let y = doc.y;

  const drawRow = (cells, isHeader = false) => {
    let x = left;
    if (isHeader) {
      doc.save().rect(left, y, width, rowH).fill(PAPER).restore();
    }
    cols.forEach((col, idx) => {
      doc.rect(x, y, col.w, rowH).strokeColor(LINE).lineWidth(0.7).stroke();
      doc.fillColor(isHeader ? ACCENT : INK).fontSize(isHeader ? 9 : 9.5)
        .text(cells[idx] || "", x + 5, y + 7, { width: col.w - 10, height: rowH - 8, ellipsis: true });
      x += col.w;
    });
    y += rowH;
  };

  drawRow(cols.map(c => c.label), true);
  const availableRows = Math.min(12, Math.max(6, Math.floor((doc.page.height - doc.page.margins.bottom - y - 16) / rowH)));
  for (let i = 1; i <= availableRows; i += 1) {
    drawRow([String(i), "", "", "", ""], false);
  }
}

function activitySopPdf(activity = {}) {
  const doc = new PDFDocument({ size: "A4", margin: 52, compress: true });
  doc.info.Title = `${activity.title || "活动"}｜B2B 活动执行工具包`;
  doc.info.Author = "开开华彩";
  doc.font(FONT_PATH);
  doc.on("pageAdded", () => {
    doc.font(FONT_PATH).fillColor(MUTED).fontSize(9).text("开开华彩 · 活动执行 B2B 工具包");
    doc.moveDown(0.55);
  });

  const badge = activity.featured ? "【精选必做】" : "";
  doc.fillColor(ACCENT).fontSize(11).text(`开开华彩 · 活动执行 B2B 工具包 ${badge}`.trim());
  doc.moveDown(0.4).fillColor(INK).fontSize(21).text(value(activity.title), { lineGap: 4 });
  doc.moveDown(0.35).fillColor(MUTED).fontSize(10).text(value(activity.intro), { lineGap: 3 });
  doc.moveDown(0.65);

  const info = [
    ["活动类型", [activity.category, activity.activityType].filter(Boolean).join(" · ")],
    ["城市/地区", [activity.city, activity.region].filter(Boolean).join(" / ")],
    ["参考价格", activity.price],
    ["适合人数", activity.capacity],
    ["活动时长", activity.duration],
    ["推荐地点", activity.location]
  ];
  for (const [label, detail] of info) {
    room(doc, 22);
    doc.fillColor(MUTED).fontSize(10).text(`${label}：${value(detail)}`, { lineGap: 2 });
  }
  doc.moveDown(0.45);
  doc.moveTo(doc.x, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y)
    .strokeColor(LINE).stroke();

  section(doc, "一、活动亮点与主理人方法论", [
    "【活动亮点】",
    numbered(activity.highlights),
    "",
    "【主理人思考与方法要点】",
    numbered(buildMethodologyPoints(activity))
  ].join("\n"));

  section(doc, "二、现成可用：微信群招募文案（可直接复制发送）", buildRecruitmentCopy(activity));

  const schedule = (Array.isArray(activity.schedule) ? activity.schedule : [])
    .filter(row => row && (row.time || row.item))
    .map((row, index) => `${index + 1}. [${row.time || "活动节点"}] ${row.item || "待补充"}`)
    .join("\n");
  section(doc, "三、当日活动时间轴（Runsheet）", schedule);

  const plan = activity.plan || {};
  const materialItems = splitChecklistItems(plan.materials, ["签到表与笔", "活动主题物料", "饮用水与应急物资"]);
  const staffingItems = splitChecklistItems(plan.staffing, ["主理人（总控场）", "专业老师/嘉宾", "现场执行与摄影"]);
  const executionItems = [
    "活动前 1 天确认场地动线、报名人数、天气/应急物料",
    "签到后先破冰分组，照顾新客融入避免冷场",
    "现场拍摄高光照片/短视频并记录高意向用户",
    "活动后 24 小时内建相册分享、群内互动并私聊回访"
  ];
  section(doc, "四、物料准备与人员分工勾选清单", [
    "【所需物料勾选】",
    checklistText(materialItems),
    "",
    "【人员分工勾选】",
    checklistText(staffingItems),
    "",
    "【执行与复盘核查】",
    checklistText(executionItems)
  ].join("\n"));

  section(doc, "五、话术承接、风险预案与参考素材", [
    `【话术与转化承接】${value(plan.conversion)}`,
    `【注意事项与风险预案】${value(plan.risk)}`,
    `【参考素材】图片 ${(activity.images || []).length} 项 · 视频 ${(activity.videos || []).length} 项 · 参考链接 ${(activity.references || []).length} 项。`
  ].join("\n\n"));

  drawWaiverSignInPage(doc, activity);
  return doc;
}

function sopHtmlEsc(input) {
  return String(input == null ? "" : input)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sopTextHtml(input) {
  const text = String(input == null || input === "" ? "待补充" : input);
  return sopHtmlEsc(text).replace(/\n/g, "<br>");
}

function formatActivitySopHtml(activity = {}) {
  const plan = activity.plan || {};
  const list = values => {
    const arr = Array.isArray(values) ? values.filter(Boolean) : [];
    if (!arr.length) return `<div class="empty">待补充</div>`;
    return `<ul>${arr.map(item => `<li>${sopHtmlEsc(item)}</li>`).join("")}</ul>`;
  };
  const infoItems = [
    ["活动大类", activity.category || "未填写"],
    ["细分类型", activity.activityType || "未填写"],
    ["城市/地区", `${activity.city || "未填写"} / ${activity.region || activity.city || "未填写"}`],
    ["参考价格", activity.price || "未填写"],
    ["人数规模", activity.capacity || "未填写"],
    ["活动时长", activity.duration || "未填写"],
    ["推荐地点", activity.location || "未填写"]
  ];
  const schedule = Array.isArray(activity.schedule) ? activity.schedule.filter(row => row && (row.time || row.item)) : [];
  const scheduleHtml = schedule.length
    ? schedule.map((row, index) => `
      <div class="timeline-item">
        <div class="timeline-time">${sopHtmlEsc(row.time || `节点${index + 1}`)}</div>
        <div class="timeline-copy">${sopHtmlEsc(row.item || "待补充")}</div>
      </div>`).join("")
    : `<div class="empty">待补充</div>`;
  const methodologyHtml = list(buildMethodologyPoints(activity));
  const recruitmentCopy = buildRecruitmentCopy(activity);
  const materialItems = splitChecklistItems(plan.materials, ["签到表与笔", "活动主题物料", "饮用水与应急物资"]);
  const staffingItems = splitChecklistItems(plan.staffing, ["主理人（总控场）", "专业老师/嘉宾", "现场执行与摄影"]);
  const planCards = [
    ["活动定位", "01", plan.target],
    ["所需物料", "02", plan.materials],
    ["人员分工", "03", plan.staffing],
    ["话术与转化承接", "04", plan.conversion],
    ["注意事项与风险预案", "05", plan.risk]
  ].map(([title, no, content]) => `
    <section class="plan-card">
      <div class="card-head"><span>${no}</span><h2>${title}</h2></div>
      <div class="card-body">${sopTextHtml(content)}</div>
    </section>`).join("");
  const counts = [
    ["图片", (activity.images || []).length],
    ["视频", (activity.videos || []).length],
    ["参考链接", (activity.references || []).length]
  ];
  const checkGroup = (title, items) => `
    <div class="check-group">
      <h3>${sopHtmlEsc(title)}</h3>
      ${items.map(item => `<label class="check-item"><input type="checkbox"><span>${sopHtmlEsc(item)}</span></label>`).join("")}
    </div>`;
  const signInRows = Array.from({ length: 10 }, (_, idx) =>
    `<tr><td>${idx + 1}</td><td></td><td></td><td></td><td></td></tr>`
  ).join("");

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${sopHtmlEsc(activity.title || "活动SOP")} - B2B执行工具包</title>
  <style>
    :root{--ink:#231f1b;--body:#514941;--muted:#8a8178;--line:#eadfd4;--paper:#fffaf4;--card:#fff;--accent:#c6532a;--accent2:#246b61}
    *{box-sizing:border-box}
    body{margin:0;background:#f6f1ea;color:var(--body);font-family:"PingFang SC","Microsoft YaHei",Arial,sans-serif;line-height:1.72}
    .page{width:min(1120px,calc(100% - 40px));margin:0 auto;padding:30px 0 44px}
    .hero{background:linear-gradient(135deg,#2b241f 0%,#5d3425 54%,#b55a32 100%);color:#fff;border-radius:18px;padding:30px;position:relative;overflow:hidden}
    .brand{font-size:13px;letter-spacing:.08em;opacity:.85;margin-bottom:12px;display:flex;align-items:center;gap:10px}
    .badge{display:inline-block;padding:2px 10px;border-radius:999px;background:rgba(255,255,255,.2);font-size:12px;font-weight:700}
    h1{margin:0;font-size:32px;line-height:1.25;color:#fff}
    .subtitle{margin:12px 0 0;font-size:15px;opacity:.9;max-width:780px}
    .info-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:18px 0 0}
    .info{background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.18);border-radius:12px;padding:12px 14px}
    .info label{display:block;font-size:12px;opacity:.75;margin-bottom:3px}.info strong{display:block;font-size:15px;color:#fff}
    .section{margin-top:18px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:22px}
    .section-title{display:flex;align-items:center;gap:10px;margin:0 0 14px;color:var(--ink);font-size:20px}
    .section-title span{width:8px;height:22px;border-radius:99px;background:var(--accent)}
    ul{margin:0;padding-left:22px}.empty{color:var(--muted)}
    .copy-box{background:var(--paper);border:1px solid var(--line);border-radius:12px;padding:16px;white-space:pre-wrap;font-size:14px;margin:0;font-family:inherit}
    .timeline{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
    .timeline-item{border:1px solid var(--line);border-radius:14px;padding:14px;background:#fff}
    .timeline-time{font-weight:800;color:var(--accent);font-size:15px;margin-bottom:6px}
    .timeline-copy{font-size:14px;color:var(--body)}
    .check-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}
    .check-group h3{margin:0 0 10px;font-size:16px;color:var(--ink)}
    .check-item{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;margin-bottom:8px;background:var(--paper);border:1px solid var(--line);border-radius:10px;font-size:14px;cursor:pointer}
    .check-item input{margin-top:4px;accent-color:var(--accent)}
    .plan-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}
    .plan-card{margin:0;background:#fff;border:1px solid var(--line);border-radius:16px;overflow:hidden}
    .plan-card:last-child{grid-column:1/-1}
    .card-head{display:flex;align-items:center;gap:12px;background:var(--paper);border-bottom:1px solid var(--line);padding:14px 16px}
    .card-head span{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:var(--accent);color:#fff;font-weight:800;font-size:13px}
    .card-head h2{margin:0;color:var(--ink);font-size:18px}.card-body{padding:16px;font-size:14px}
    .media-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.media{padding:16px;border-radius:14px;border:1px solid var(--line);background:var(--paper)}
    .media strong{display:block;font-size:24px;color:var(--accent);line-height:1}.media span{font-size:13px;color:var(--muted)}
    .waiver-meta{font-size:14px;color:var(--ink);margin-bottom:10px}
    .waiver-table{width:100%;border-collapse:collapse;margin-top:12px;font-size:13px}
    .waiver-table th,.waiver-table td{border:1px solid var(--line);padding:9px 8px;text-align:left;height:34px}
    .waiver-table th{background:var(--paper);color:var(--accent)}
    .footer{margin-top:18px;text-align:center;color:var(--muted);font-size:12px}
    @media (max-width:860px){.page{width:min(100% - 24px,1120px)}.hero{padding:22px}h1{font-size:26px}.info-grid,.timeline,.plan-grid,.media-grid,.check-grid{grid-template-columns:1fr}}
    @media print{body{background:#fff}.page{width:100%;padding:0}.hero,.section{break-inside:avoid;border-radius:0}.waiver-section{break-before:page}.footer{display:none}}
  </style>
</head>
<body>
  <main class="page">
    <header class="hero">
      <div class="brand">开开华彩 · 活动执行 B2B 工具包 ${activity.featured ? '<span class="badge">精选必做</span>' : ""}</div>
      <h1>${sopHtmlEsc(activity.title || "活动SOP")}</h1>
      <p class="subtitle">${sopHtmlEsc(activity.intro || "围绕活动前沟通、活动中执行、活动后转化复盘，形成可直接交给主理人落地的执行包。")}</p>
      <div class="info-grid">${infoItems.map(([label, val]) => `<div class="info"><label>${label}</label><strong>${sopHtmlEsc(val)}</strong></div>`).join("")}</div>
    </header>
    <section class="section">
      <h2 class="section-title"><span></span>活动亮点</h2>
      ${list(activity.highlights)}
    </section>
    <section class="section">
      <h2 class="section-title"><span></span>主理人思考与方法论</h2>
      ${methodologyHtml}
    </section>
    <section class="section">
      <h2 class="section-title"><span></span>现成可用：微信群招募文案</h2>
      <pre class="copy-box">${sopHtmlEsc(recruitmentCopy)}</pre>
    </section>
    <section class="section">
      <h2 class="section-title"><span></span>当日活动时间轴（Runsheet）</h2>
      <div class="timeline">${scheduleHtml}</div>
    </section>
    <section class="section">
      <h2 class="section-title"><span></span>物料准备与人员分工勾选清单</h2>
      <div class="check-grid">
        ${checkGroup("所需物料勾选", materialItems)}
        ${checkGroup("人员分工勾选", staffingItems)}
      </div>
    </section>
    <section class="section">
      <h2 class="section-title"><span></span>标准化执行包</h2>
      <div class="plan-grid">${planCards}</div>
    </section>
    <section class="section">
      <h2 class="section-title"><span></span>素材沉淀</h2>
      <div class="media-grid">${counts.map(([label, count]) => `<div class="media"><strong>${count}</strong><span>${label}素材</span></div>`).join("")}</div>
    </section>
    <section class="section waiver-section">
      <h2 class="section-title"><span></span>银发活动签到与安全免责告知书（可直接打印）</h2>
      <div class="waiver-meta">活动名称：${sopHtmlEsc(activity.title || "活动SOP")}　｜　举办日期：____年__月__日　｜　场地：____________　｜　主理人：________</div>
      <ul>
        <li>本人确认自身健康状况适合参与本次活动；如有高血压、心脏病、骨关节不适等情况，已提前告知主理人并量力而行。</li>
        <li>活动期间请遵守现场指引与动线安排，妥善保管个人随身及贵重物品；若感身体不适请立即向工作人员示意。</li>
        <li>活动现场可能进行花絮拍照或短视频记录，用于活动相册分享与社群展示；如有不便入镜请提前告知现场人员。</li>
      </ul>
      <table class="waiver-table">
        <thead><tr><th style="width:52px">序号</th><th style="width:120px">姓名</th><th style="width:160px">联系电话</th><th>紧急联系人及电话</th><th style="width:160px">本人签字确认</th></tr></thead>
        <tbody>${signInRows}</tbody>
      </table>
    </section>
    <div class="footer">开开华彩 · 活动 SOP 学习平台 · 可直接打印或另存为 PDF</div>
  </main>
</body>
</html>`;
}

module.exports = {
  activitySopPdf,
  formatActivitySopHtml,
  buildRecruitmentCopy,
  buildMethodologyPoints,
  splitChecklistItems
};
