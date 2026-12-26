// =============================================
//  开开华彩 · 活动 SOP 平台 · 前台逻辑
// =============================================

const app = document.querySelector("#app");
// 分享链接跟随当前访问域名，避免从新域名进入后又跳回已受限的旧域名。
// 站点部署在 /silver/ 路径下，因此只固定路径，不固定域名。
const SILVER_FRONT_BASE = `${window.location.origin}/silver`;
const SILVER_API_BASE = "https://apip2.opensplendid.com/silver-api";
const AUTH_TOKEN_KEY = "silver_auth_token";

const state = {
  siteConfig: {},
  banners: [],
  activities: [],
  cities: [],
  categories: [],
  user: null,
  loginOpen: false,
  authMessage: "",
  authTab: "login",
  contributeOpen: false,
  contributeMsg: "",
  contributeOk: false,
  contributeStep: "basic",
  contributeDraft: {},
  contributeImages: [],
  contributeRows: [{ time: "", item: "" }],
  currentActivity: null,
  activeTab: "intro",
  selectedActivityMedia: null,
  projects: [],
  canCreateProjects: false,
  currentProject: null,
  projectView: "",
  projectUploadSessions: [],
  projectUploadSessionsError: "",
  projectUploadTaskMessages: {},
  projectUploadTaskActions: {},
  projectUploadTransfer: null,
  projectUploadBatchNotice: null,
  projectUploading: false,
  projectUploadBatch: null,
  projectUploadSessionsTotal: 0,
  projectCreateOpen: false,
  projectMetaEditOpen: false,
  projectMediaTab: "",
  projectPreviewIndex: null,
  projectPreviewMode: false,
  selectedProjectMediaIndex: null,
  projectLightboxIndex: null,
  sessionToken: localStorage.getItem(AUTH_TOKEN_KEY) || "",
  cases: [],
  homeCases: [],
  homeCasesLoaded: false,
  caseCategories: [],
  caseFilter: "",
  caseView: false,
  activeCaseId: "",
  caseMediaTab: "",
  selectedCaseMediaIndex: null,
  favorites: new Set(JSON.parse(localStorage.getItem("kk_favs") || "[]")),
  filters: { q: "", city: "", category: "", quickFilter: "all" },
  pendingProjectFromActivity: null
};
const HERO_CASE_LIMIT = 10;
let lastAuditedCaseId = "";

// ---- 工具函数 ----
function esc(v) {
  return String(v ?? "")
    .replaceAll("&","&amp;").replaceAll("<","&lt;")
    .replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#039;");
}

async function api(url, opts = {}) {
  const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
  if (state.sessionToken && !headers.Authorization) headers.Authorization = `Bearer ${state.sessionToken}`;
  const res = await fetch(apiUrl(url), {
    ...opts,
    credentials: "include",
    headers,
    body: opts.body && typeof opts.body !== "string" ? JSON.stringify(opts.body) : opts.body
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "请求失败");
  return normalizeUrls(data);
}

async function trackMediaView(resourceType, resourceId, mediaIndex) {
  try {
    await api("/api/audit-events", {
      method: "POST",
      body: { action: "view", resourceType, resourceId, mediaIndex }
    });
  } catch {
    // 观看埋点失败不能影响素材打开和播放。
  }
}

function apiUrl(url) {
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith("/api/")) return SILVER_API_BASE + url.slice(4);
  if (url.startsWith("/uploads/")) return SILVER_API_BASE + url;
  return url;
}

async function uploadPublicImageFile(file) {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  const headers = {};
  if (state.sessionToken) headers.Authorization = `Bearer ${state.sessionToken}`;
  const res = await fetch(apiUrl(`/api/my-upload-image?ext=${encodeURIComponent(ext)}`), {
    method: "POST",
    credentials: "include",
    headers,
    body: file
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "图片上传失败");
  return normalizeUrls(data);
}

function publicUrl(url) {
  const raw = String(url || "");
  if (!raw) return raw;
  if (/^https?:\/\//i.test(raw) || raw.startsWith("data:")) return raw;
  if (raw.startsWith("/uploads/")) return SILVER_API_BASE + raw;
  if (raw.startsWith("/assets/")) return SILVER_FRONT_BASE + raw;
  return raw;
}

function fallbackCover() {
  return SILVER_FRONT_BASE + "/assets/people/cn-social-cafe.jpg";
}

function imageUrl(url) {
  return publicUrl(url) || fallbackCover();
}

function normalizeUrls(value) {
  if (Array.isArray(value)) return value.map(normalizeUrls);
  if (!value || typeof value !== "object") return value;
  Object.keys(value).forEach((key) => {
    const item = value[key];
    const urlish = /(^url$|url$|cover$|image$|images$|banner|banners)/i.test(key);
    if (typeof item === "string" && urlish) {
      value[key] = publicUrl(item);
    } else if (Array.isArray(item) && urlish) {
      value[key] = item.map(x => typeof x === "string" ? publicUrl(x) : normalizeUrls(x));
    } else {
      value[key] = normalizeUrls(item);
    }
  });
  return value;
}

function homeHref() { return SILVER_FRONT_BASE + "/"; }
function adminHref() { return SILVER_FRONT_BASE + "/admin"; }
function activityHref(id) { return activityShareHref(id); }

async function copyShareLink(url) {
  if (navigator.clipboard?.writeText && window.isSecureContext !== false) {
    try {
      await navigator.clipboard.writeText(url);
      return;
    } catch {
      // 权限被浏览器拒绝时继续走兼容复制，不直接判定为失败。
    }
  }
  return new Promise((resolve, reject) => {
    try {
      const ta = document.createElement("textarea");
      ta.value = url;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      ta.setAttribute("readonly", "");
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      const ok = document.execCommand("copy");
      ta.remove();
      ok ? resolve() : reject(new Error("复制失败"));
    } catch (err) { reject(err); }
  });
}

function closeShareFallback() {
  document.querySelector("[data-share-fallback]")?.remove();
}

function showShareFallback({ url, title, copied = false }) {
  closeShareFallback();
  const wechat = isWeChatBrowser();
  const modal = document.createElement("div");
  modal.className = "share-fallback-mask";
  modal.dataset.shareFallback = "1";
  modal.innerHTML = `
    <section class="share-fallback" role="dialog" aria-modal="true" aria-labelledby="shareFallbackTitle">
      <button class="share-fallback-close" type="button" data-share-close aria-label="关闭">×</button>
      <div class="eyebrow"><span class="eyebrow-dot"></span>${wechat ? "微信分享" : "复制分享链接"}</div>
      <h2 id="shareFallbackTitle">${esc(title || "分享内容")}</h2>
      <p>${copied ? "链接已复制。" : "当前浏览器未能直接完成分享，请复制下面的链接。"}${wechat ? "返回微信聊天窗口后粘贴发送，或点击右上角“…”发送给朋友。" : "你也可以打开链接检查分享内容。"}</p>
      <div class="share-fallback-link-row">
        <input class="input" type="text" readonly value="${esc(url)}" aria-label="分享链接">
        <button class="btn small" type="button" data-share-copy>复制链接</button>
      </div>
      <div class="share-fallback-actions">
        <a class="btn secondary small" href="${esc(url)}" target="_blank" rel="noreferrer">打开链接</a>
        <button class="btn ghost small" type="button" data-share-close>关闭</button>
      </div>
    </section>`;
  document.body.appendChild(modal);
  const input = modal.querySelector("input");
  const copyButton = modal.querySelector("[data-share-copy]");
  const close = () => closeShareFallback();
  modal.querySelectorAll("[data-share-close]").forEach(button => button.addEventListener("click", close));
  modal.addEventListener("click", event => { if (event.target === modal) close(); });
  copyButton?.addEventListener("click", async () => {
    try {
      await copyShareLink(url);
      copyButton.textContent = "✓ 已复制";
      input?.select();
    } catch {
      copyButton.textContent = "请长按复制";
      input?.focus();
      input?.select();
    }
  });
  input?.focus();
  input?.select();
}

async function shareLink({ url, title, text, button }) {
  const original = button?.textContent || "分享到微信";
  // 微信内置浏览器不稳定支持 navigator.share，统一走复制链接，避免唤起失败后误判为分享失败。
  if (!isWeChatBrowser() && typeof navigator.share === "function") {
    try {
      const canShareUrl = typeof navigator.canShare !== "function" || navigator.canShare({ url });
      if (!canShareUrl) throw new Error("当前设备不支持该分享链接");
      await navigator.share({ title: title || document.title, text: text || "", url });
      if (button) button.textContent = "✓ 已分享";
      if (button) setTimeout(() => button.textContent = original, 1800);
      return true;
    } catch (err) {
      if (err?.name === "AbortError") return false;
    }
  }
  try {
    await copyShareLink(url);
    if (button) {
      button.textContent = isWeChatBrowser() ? "✓ 已复制，点右上角发送" : "✓ 链接已复制";
      setTimeout(() => button.textContent = original, 2200);
    }
    if (isWeChatBrowser()) showShareFallback({ url, title, copied: true });
    return true;
  } catch {
    if (button) {
      button.textContent = "请手动复制";
      setTimeout(() => button.textContent = original, 1800);
    }
    showShareFallback({ url, title });
    return false;
  }
}

function isWeChatBrowser() {
  return /MicroMessenger|wxwork/i.test(navigator.userAgent || "");
}

function isIOSProjectDownload() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent || "");
}

function projectWeChatTip() {
  if (!isWeChatBrowser()) return "";
  if (isIOSProjectDownload()) {
    return `<aside class="project-wechat-tip" role="note"><strong>iPhone 微信保存提示</strong><span>图片请点开后长按保存；视频点“复制视频下载链接”，粘贴到 Safari 下载到“文件”。无需登录。</span></aside>`;
  }
  if (isMobileProjectDownload()) {
    return `<aside class="project-wechat-tip" role="note"><strong>微信内保存提示</strong><span>图片点开后长按保存；视频点开后用播放器右下角“⋮” → “下载”。相册分享链接仍可免登录打开。</span></aside>`;
  }
  return `<aside class="project-wechat-tip" role="note"><strong>微信内打开提示</strong><span>如页面打不开，请点击右上角“…” → “在浏览器中打开”。单个素材分享会直接打开对应图片或视频预览，不要直接发送 TOS 文件地址。</span></aside>`;
}

function activityShareHref(id, mediaType, index) {
  const url = new URL(`${SILVER_FRONT_BASE}/`);
  url.searchParams.set("activity", id);
  if (mediaType && Number.isInteger(Number(index))) url.searchParams.set("media", `${mediaType}:${Number(index)}`);
  return url.href;
}

function parseActivityMediaSelection() {
  const raw = new URLSearchParams(location.search).get("media") || "";
  const match = raw.match(/^([a-z]+):(\d+)$/i);
  return match ? { type: match[1].toLowerCase(), index: Number(match[2]) } : null;
}

function caseShareHref(id, mediaIndex) {
  const url = new URL(`${SILVER_FRONT_BASE}/`);
  url.searchParams.set("view", "cases");
  url.searchParams.set("case", id);
  if (Number.isInteger(Number(mediaIndex))) url.searchParams.set("media", String(Number(mediaIndex)));
  return url.href;
}

function hasProjectMediaIndex(value) {
  return value !== null && value !== undefined && value !== "" && Number.isInteger(Number(value));
}

function projectPreviewHref(id, mediaIndex, manager = false) {
  const url = new URL(`${SILVER_FRONT_BASE}/`);
  url.searchParams.set("view", "project-preview");
  url.searchParams.set("project", id);
  if (manager) url.searchParams.set("mode", "manage");
  if (hasProjectMediaIndex(mediaIndex)) url.searchParams.set("media", String(Number(mediaIndex)));
  return url.href;
}

function projectShareHref(id, mediaIndex) {
  const url = new URL(`${SILVER_FRONT_BASE}/`);
  const selected = hasProjectMediaIndex(mediaIndex) ? `.${Number(mediaIndex)}` : "";
  // 使用短分享参数进入相册页；视频不再作为分享链接的第一落点，降低微信内置浏览器拦截和大文件预加载风险。
  url.searchParams.set("share", `${id}${selected}`);
  return url.href;
}

function parseProjectShareValue(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const match = raw.match(/^(.+?)(?:\.(\d+))?$/);
  if (!match || !match[1]) return null;
  return { projectId: match[1], mediaIndex: match[2] === undefined ? null : Number(match[2]) };
}

function opts(items, sel, label) {
  return `<option value="">${label}</option>${items.map(i =>
    `<option value="${esc(i)}" ${i === sel ? "selected" : ""}>${esc(i)}</option>`).join("")}`;
}

function roleLabel(r) {
  return { admin:"总部管理员", operator:"城市主理人", viewer:"只读账号", member:"学习用户" }[r] || r;
}

function canDownload() {
  return Boolean(state.user && state.user.canDownload !== false);
}

function saveFavs() {
  localStorage.setItem("kk_favs", JSON.stringify([...state.favorites]));
}

function rerenderCurrent() {
  if (state.projectView === "album" && state.currentProject) renderProjectAlbum(state.currentProject);
  else if (state.projectView === "manager" && state.currentProject) renderProjectManager(state.currentProject);
  else if (state.projectView === "preview" && state.currentProject) void loadProjectPreview(state.currentProject.id, state.projectPreviewIndex, state.projectPreviewMode, {session:true, expectedUrl:state.currentProject.media[state.projectPreviewIndex]?.url});
  else if (state.projectView === "hub") renderProjectsView();
  else if (state.caseView && state.activeCaseId) renderCasePage(state.activeCaseId);
  else if (state.caseView) renderCases();
  else if (state.currentActivity) renderDetail(state.currentActivity);
  else renderList();
}

// 静态托管版会把该函数改写为 apiUrl(u),本地版原样返回
function apiHref(u) { return apiUrl(u); }

// ---- 顶部用户栏 ----
function authBar() {
  if (!state.user) return `<button class="btn secondary small" type="button" data-open-login>登录学习</button>`;
  return `
    <div class="user-chip">
      <span>${esc(state.user.name || state.user.username)}</span>
      <em>${esc(roleLabel(state.user.role))}</em>
    </div>
    <button class="text-btn" type="button" id="logoutBtn">退出</button>`;
}

function mobilePrimaryNav(active = "") {
  const activeClass = key => active === key ? " active" : "";
  const albumEntry = state.user
    ? `<a class="${activeClass("projects").trim()}" href="?view=projects">活动相册</a>`
    : `<button class="${activeClass("projects").trim()}" type="button" data-open-login>活动相册</button>`;
  return `<nav class="mobile-primary-nav" aria-label="主要活动入口">
    <a class="${activeClass("activities").trim()}" href="${homeHref()}#activity-list">活动库</a>
    <a class="${activeClass("cases").trim()}" href="?view=cases">精彩案例</a>
    ${albumEntry}
  </nav>`;
}

// ---- 登录弹窗 ----
function contributeRowsHtml() {
  return state.contributeRows.map((r, i) => `
    <div class="contribute-row" data-row="${i}">
      <input class="input contribute-time" data-c-time placeholder="14:00" value="${esc(r.time)}">
      <input class="input contribute-item" data-c-item placeholder="流程节点描述" value="${esc(r.item)}">
      <button type="button" class="contribute-del" data-c-del="${i}">×</button>
    </div>`).join("");
}

function contributeThumbsHtml() {
  return (state.contributeImages || []).map((url, i) => `
    <div class="contribute-thumb">
      <img src="${esc(url)}" alt="">
      ${i === 0 ? `<span class="contribute-cover-tag">封面</span>` : ""}
      <button type="button" class="contribute-thumb-del" data-img-del="${i}">×</button>
    </div>`).join("");
}

function contributeModal() {
  if (!state.contributeOpen) return "";
  const step = state.contributeStep || "basic";
  const d = state.contributeDraft || {};
  const msg = state.contributeMsg ? `<div class="message ${state.contributeOk?"":"error"}">${esc(state.contributeMsg)}</div>` : "";
  const tab = (k, n, t) => `<button type="button" class="form-tab ${step===k?"active":""}" data-c-step="${k}"><span class="form-tab-num">${n}</span>${t}</button>`;
  const dl = d.downloadEnabled === false ? "" : "checked";
  return `
    <div class="modal-mask">
      <form class="login-modal contribute-modal" id="contributeForm">
        <button class="modal-close" type="button" data-close-contribute>×</button>
        <h2>我要共创活动</h2>
        <p>提交你的活动方案，经总部审核通过后即可上线，供全国主理人学习。</p>
        ${msg}
        <div class="form-tabs">
          ${tab("basic","1","基本信息")}${tab("content","2","活动内容")}${tab("sop","3","执行方案")}${tab("media","4","素材&设置")}
        </div>

        <div class="form-pane ${step==="basic"?"active":""}">
          <div class="row two">
            <div class="field"><label>所属城市</label><input class="input" name="city" value="${esc(d.city)}" placeholder="例如：北京"></div>
            <div class="field"><label>地区备注</label><input class="input" name="region" value="${esc(d.region)}" placeholder="例如：朝阳区"></div>
          </div>
          <div class="row two">
            <div class="field"><label>活动大类</label><input class="input" name="category" value="${esc(d.category)}" placeholder="例如：同城社交与情感系列"></div>
            <div class="field"><label>细分活动类型</label><input class="input" name="activityType" value="${esc(d.activityType)}" placeholder="例如：KTV欢唱、掼蛋、旗袍走秀"></div>
          </div>
          <div class="field"><label>活动标题 *</label><input class="input" name="title" value="${esc(d.title)}" placeholder="简洁有力，10字以内最佳"></div>
          <div class="field"><label>活动简介</label><textarea class="input" name="intro" rows="3" placeholder="一段话说清楚这个活动是什么、适合谁、体验感是什么">${esc(d.intro)}</textarea></div>
          <div class="row two">
            <div class="field"><label>参考价格</label><input class="input" name="price" value="${esc(d.price)}" placeholder="例如：69元/人"></div>
            <div class="field"><label>适合人数</label><input class="input" name="capacity" value="${esc(d.capacity)}" placeholder="例如：20-40人"></div>
          </div>
          <div class="row two">
            <div class="field"><label>活动时长</label><input class="input" name="duration" value="${esc(d.duration)}" placeholder="例如：3小时"></div>
            <div class="field"><label>推荐地点</label><input class="input" name="location" value="${esc(d.location)}" placeholder="例如：同城KTV包厢"></div>
          </div>
          <div class="field"><label>报名/咨询提示</label><input class="input" name="contact" value="${esc(d.contact)}" placeholder="显示在详情页底部"></div>
        </div>

        <div class="form-pane ${step==="content"?"active":""}">
          <div class="field">
            <label>活动亮点（每行一条）</label>
            <textarea class="input" name="highlights" rows="4" placeholder="大字歌单&#10;副歌高光录制&#10;活动后群内作品发布">${esc(d.highlights)}</textarea>
          </div>
          <div class="field">
            <label>当日活动时间轴</label>
            <div id="contributeRowsBox">${contributeRowsHtml()}</div>
            <button type="button" class="btn secondary small" id="contributeAddRow" style="margin-top:8px">+ 添加时间节点</button>
          </div>
          <div class="field">
            <label>活动标签（用逗号分隔）</label>
            <input class="input" name="tags" value="${esc(d.tags)}" placeholder="例如：声乐,社交,怀旧">
          </div>
        </div>

        <div class="form-pane ${step==="sop"?"active":""}">
          <div class="row two">
            <div class="field"><label>🎯 活动定位与转化目标</label><textarea class="input" name="target" rows="2" placeholder="活动定位、适合人群、价格/规模、核心转化目标">${esc(d.target)}</textarea></div>
            <div class="field"><label>📦 所需物料</label><textarea class="input" name="materials" rows="2" placeholder="通用物料、专属物料、内容物料、转化物料">${esc(d.materials)}</textarea></div>
          </div>
          <div class="row two">
            <div class="field"><label>👥 人员分工</label><textarea class="input" name="staffing" rows="2" placeholder="主理人、主持/老师、签到、摄影、后勤、转化跟进分别负责什么">${esc(d.staffing)}</textarea></div>
            <div class="field"><label>🔄 话术与转化承接</label><textarea class="input" name="conversion" rows="2" placeholder="活动前沟通、活动中主持/转化话术、活动后私聊和群内承接">${esc(d.conversion)}</textarea></div>
          </div>
          <div class="field"><label>⚠️ 注意事项与风险预案</label><textarea class="input" name="risk" rows="2" placeholder="客户体验注意事项、安全预案、转化边界、内容沉淀要求、复盘要求">${esc(d.risk)}</textarea></div>
        </div>

        <div class="form-pane ${step==="media"?"active":""}">
          <div class="field">
            <label>活动图片（可上传多张，第一张作封面）</label>
            <label class="contribute-upload-zone" for="contributeImageInput">
              <div class="upload-icon">📷</div>
              <p>点击上传图片（支持多选）<br>支持 png/jpg/webp/gif，单张≤8MB</p>
              <input type="file" id="contributeImageInput" accept="image/*" multiple style="display:none">
            </label>
            <div class="contribute-thumbs" id="contributeThumbs">${contributeThumbsHtml()}</div>
          </div>
          <div class="field"><label>封面图地址（可选，留空则用上传的第一张）</label><input class="input" name="cover" value="${esc(d.cover)}" placeholder="也可直接粘贴图片链接"></div>
          <div class="field"><label>视频参考链接（每行一个）</label><textarea class="input" name="videos" rows="2" placeholder="可粘贴视频号、小程序或素材库链接">${esc(d.videos)}</textarea></div>
          <div class="field"><label>方案参考链接（每行一个）</label><textarea class="input" name="references" rows="2" placeholder="飞书文档、内部素材、方案链接">${esc(d.references)}</textarea></div>
          <label class="checkline" style="display:flex;align-items:center;gap:8px">
            <input type="checkbox" name="downloadEnabled" ${dl}>
            <span>允许登录用户导出可视化 SOP</span>
          </label>
        </div>

        <div class="form-actions" style="display:flex;align-items:center;gap:8px;margin-top:16px">
          <button class="btn" type="submit">提交申请</button>
          <button class="btn secondary" type="button" data-close-contribute>取消</button>
          <div style="display:flex;gap:6px;margin-left:auto">
            <button type="button" class="btn secondary small" data-c-nav="-1">← 上一步</button>
            <button type="button" class="btn secondary small" data-c-nav="1">下一步 →</button>
          </div>
        </div>
      </form>
    </div>`;
}

function loginModal() {
  if (!state.loginOpen) return "";
  const isLogin = state.authTab !== "register";
  const tabs = `
    <div class="auth-tabs">
      <button type="button" class="auth-tab ${isLogin?"active":""}" data-auth-tab="login">登录</button>
      <button type="button" class="auth-tab ${!isLogin?"active":""}" data-auth-tab="register">申请注册</button>
    </div>`;
  const msg = state.authMessage ? `<div class="message ${state.authOk?"":"error"}">${esc(state.authMessage)}</div>` : "";
  if (isLogin) {
    return `
    <div class="modal-mask">
      <form class="login-modal" id="loginForm">
        <button class="modal-close" type="button" data-close-login>×</button>
        <h2>登录学习平台</h2>
        <p>使用原平台账号登录；活动方案下载按总部授权开放。</p>
        ${tabs}
        ${msg}
        <div class="field">
          <label>平台账号</label>
          <input class="input" name="username" autocomplete="username" placeholder="请输入账号">
        </div>
        <div class="field">
          <label>平台密码</label>
          <input class="input" name="password" type="password" autocomplete="current-password" placeholder="请输入密码">
        </div>
        <div style="display:flex;gap:10px;margin-top:4px">
          <button class="btn" type="submit" style="flex:1">进入学习</button>
          <button class="btn secondary" type="button" data-close-login>取消</button>
        </div>
      </form>
    </div>`;
  }
  return `
    <div class="modal-mask">
      <form class="login-modal" id="registerForm">
        <button class="modal-close" type="button" data-close-login>×</button>
        <h2>申请平台账号</h2>
        <p>已有账号请直接登录，无需重复申请。新用户提交后由总部核实开通，并授予相册操作及 SOP 下载权限。</p>
        ${tabs}
        ${msg}
        <div class="field">
          <label>账号</label>
          <input class="input" name="username" autocomplete="username" placeholder="设置平台登录账号" required>
        </div>
        <div class="field">
          <label>真实姓名</label>
          <input class="input" name="name" placeholder="请填写便于总部核实的真实姓名" required>
        </div>
        <div class="field">
          <label>联系方式</label>
          <input class="input" name="contact" placeholder="仅用于账号申请核实" required>
        </div>
        <div class="field">
          <label>城市 / 所属机构</label>
          <div style="display:flex;gap:8px"><input class="input" name="city" placeholder="城市"><input class="input" name="organization" placeholder="所属机构"></div>
        </div>
        <div class="field">
          <label>密码</label>
          <input class="input" name="password" type="password" autocomplete="new-password" placeholder="设置平台密码，至少6位" minlength="6" required>
        </div>
        <div style="display:flex;gap:10px;margin-top:4px">
          <button class="btn" type="submit" style="flex:1">提交申请</button>
          <button class="btn secondary" type="button" data-close-login>取消</button>
        </div>
      </form>
    </div>`;
}

function bindAuthEvents() {
  document.querySelectorAll("[data-open-login]").forEach(btn =>
    btn.addEventListener("click", () => { state.loginOpen = true; state.authMessage = ""; state.authOk = false; state.authTab = "login"; rerenderCurrent(); }));

  document.querySelectorAll("[data-open-register]").forEach(btn =>
    btn.addEventListener("click", () => { state.loginOpen = true; state.authMessage = ""; state.authOk = false; state.authTab = "register"; rerenderCurrent(); }));
  document.querySelectorAll("[data-auth-tab]").forEach(btn =>
    btn.addEventListener("click", () => { state.authTab = btn.dataset.authTab; state.authMessage = ""; state.authOk = false; rerenderCurrent(); }));
  document.querySelectorAll("[data-close-login]").forEach(btn =>
    btn.addEventListener("click", () => { state.loginOpen = false; rerenderCurrent(); }));
  const logoutBtn = document.querySelector("#logoutBtn");
  if (logoutBtn) logoutBtn.addEventListener("click", async () => {
    await api("/api/logout", { method:"POST", body:{} });
    invalidatePhotoBrowsing();
    state.user = null; state.sessionToken = ""; localStorage.removeItem(AUTH_TOKEN_KEY); window.location.reload();
  });
  const loginForm = document.querySelector("#loginForm");
  if (loginForm) loginForm.addEventListener("submit", async e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      const data = await api("/api/login", { method:"POST", body:{ username:f.get("username"), password:f.get("password") } });
      invalidatePhotoBrowsing();
      state.user = data.user;
      if (data.token) { state.sessionToken = data.token; localStorage.setItem(AUTH_TOKEN_KEY, data.token); }
      state.loginOpen = false; state.authMessage = "";
      // 登录前接口不返回 SOP 内容(planLocked)，登录后重新拉取当前页数据
      if (state.projectView === "album" && state.currentProject) { loadPublicProject(state.currentProject.id); }
      else if (state.projectView === "manager") { loadProjectManager(state.currentProject?.id); }
      else if (state.projectView === "preview" && state.currentProject) { loadProjectPreview(state.currentProject.id, state.projectPreviewIndex, state.projectPreviewMode, {expectedUrl:state.currentProject.media[state.projectPreviewIndex]?.url}); }
      else if (state.projectView === "hub") { loadProjectsView(); }
      else if (state.caseView) { loadCases(); }
      else if (state.currentActivity) { loadDetail(state.currentActivity.id); }
      else { loadList(); }
    } catch (err) { state.authMessage = err.message; state.authOk = false; rerenderCurrent(); }
  });
  // ---- 共创提交事件 ----
  document.querySelectorAll("[data-open-contribute]").forEach(btn =>
    btn.addEventListener("click", () => {
      state.contributeOpen = true; state.contributeMsg = ""; state.contributeOk = false;
      state.contributeStep = "basic"; state.contributeDraft = {};
      state.contributeImages = [];
      state.contributeRows = [{ time: "", item: "" }]; rerenderCurrent();
    }));
  document.querySelectorAll("[data-close-contribute]").forEach(btn =>
    btn.addEventListener("click", () => { state.contributeOpen = false; rerenderCurrent(); }));
  document.querySelectorAll("[data-c-step]").forEach(btn =>
    btn.addEventListener("click", () => { saveContributeForm(); state.contributeStep = btn.dataset.cStep; rerenderCurrent(); }));
  document.querySelectorAll("[data-c-nav]").forEach(btn =>
    btn.addEventListener("click", () => {
      const steps = ["basic", "content", "sop", "media"];
      const i = steps.indexOf(state.contributeStep) + Number(btn.dataset.cNav);
      if (i >= 0 && i < steps.length) { saveContributeForm(); state.contributeStep = steps[i]; rerenderCurrent(); }
    }));
  const addRowBtn = document.querySelector("#contributeAddRow");
  if (addRowBtn) addRowBtn.addEventListener("click", () => {
    syncContributeRows();
    state.contributeRows.push({ time: "", item: "" });
    const box = document.querySelector("#contributeRowsBox");
    if (box) { box.innerHTML = contributeRowsHtml(); bindContributeRows(); }
  });
  bindContributeRows();
  const imgInput = document.querySelector("#contributeImageInput");
  if (imgInput) imgInput.addEventListener("change", async e => {
    saveContributeForm();
    const files = Array.from(e.target.files || []);
    for (const file of files) {
      try {
        const data = await uploadPublicImageFile(file);
        state.contributeImages.push(data.url);
      } catch (err) {
        state.contributeMsg = err.message; state.contributeOk = false;
      }
    }
    rerenderCurrent();
  });
  document.querySelectorAll("[data-img-del]").forEach(btn =>
    btn.addEventListener("click", () => {
      saveContributeForm();
      state.contributeImages.splice(Number(btn.dataset.imgDel), 1);
      rerenderCurrent();
    }));
  const contributeForm = document.querySelector("#contributeForm");
  if (contributeForm) contributeForm.addEventListener("submit", async e => {
    e.preventDefault();
    saveContributeForm();
    syncContributeRows();
    const d = state.contributeDraft || {};
    if (!String(d.title || "").trim()) {
      state.contributeOk = false; state.contributeMsg = "请填写活动标题";
      state.contributeStep = "basic"; rerenderCurrent(); return;
    }
    const splitLines = v => String(v || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const highlights = splitLines(d.highlights);
    const videos = splitLines(d.videos);
    const references = splitLines(d.references);
    const tags = String(d.tags || "").split(/[,，]/).map(s => s.trim()).filter(Boolean);
    const schedule = state.contributeRows.filter(r => r.item.trim()).map(r => ({ time: r.time.trim(), item: r.item.trim() }));
    const plan = { target: d.target || "", materials: d.materials || "", staffing: d.staffing || "", conversion: d.conversion || "", risk: d.risk || "" };
    const images = state.contributeImages || [];
    const cover = (d.cover && d.cover.trim()) ? d.cover.trim() : (images[0] || "");
    try {
      const data = await api("/api/my-activities", { method: "POST", body: {
        title: d.title, intro: d.intro, city: d.city, region: d.region, category: d.category,
        activityType: d.activityType, price: d.price, capacity: d.capacity, duration: d.duration,
        location: d.location, contact: d.contact, cover: cover, downloadEnabled: d.downloadEnabled,
        highlights, videos, references, tags, schedule, plan, images
      }});
      state.contributeOk = true;
      state.contributeMsg = (data && data.message) || "已提交，等待总部审核通过后上线";
      state.contributeDraft = {}; state.contributeImages = []; state.contributeRows = [{ time: "", item: "" }]; state.contributeStep = "basic";
      rerenderCurrent();
    } catch (err) { state.contributeOk = false; state.contributeMsg = err.message; rerenderCurrent(); }
  });

  const registerForm = document.querySelector("#registerForm");
  if (registerForm) registerForm.addEventListener("submit", async e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      const data = await api("/api/register", { method:"POST", body:{
        username:f.get("username"), password:f.get("password"), name:f.get("name"),
        contact:f.get("contact"), city:f.get("city"), organization:f.get("organization")
      } });
      state.authTab = "login";
      state.authOk = true;
      state.authMessage = (data && data.message) || "申请已提交，请等待管理员开通后登录";
      rerenderCurrent();
    } catch (err) { state.authMessage = err.message; state.authOk = false; rerenderCurrent(); }
  });
}

// ---- 活动列表 ----
function activityNumericPrice(price) {
  const raw = String(price || "").trim();
  if (!raw) return null;
  if (/免费|0元/.test(raw)) return 0;
  const match = raw.match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : null;
}

function activityIsHalfDay(a) {
  const dur = String(a?.duration || "");
  if (/半[天日]/.test(dur)) return true;
  const match = dur.match(/(\d+(?:\.\d+)?)\s*(?:小时|h|hr)/i);
  return match ? Number(match[1]) <= 4 : false;
}

function filterQuickActivities(list) {
  const mode = state.filters.quickFilter || "all";
  if (mode === "featured") return list.filter(a => a.featured === true);
  if (mode === "budget99") return list.filter(a => { const p = activityNumericPrice(a.price); return p !== null && p <= 99; });
  if (mode === "halfday") return list.filter(activityIsHalfDay);
  return list;
}

function buildRecruitmentCopy(a) {
  const highlights = (a.highlights || []).slice(0, 4).map(h => `✅ ${h}`).join("\n");
  const schedule = (a.schedule || []).slice(0, 5).map(s => `• ${s.time || "时间待定"} ${s.item || ""}`).join("\n");
  return [
    `【活动招募】${a.title || "银发社群活动"}`,
    a.intro ? `\n${a.intro}` : "",
    highlights ? `\n活动亮点：\n${highlights}` : "",
    schedule ? `\n活动流程：\n${schedule}` : "",
    `\n⏰ 时长：${a.duration || "约半日"}`,
    `👥 人数：${a.capacity || "限额报名"}`,
    `📍 地点：${a.location || a.city || "同城精选场地"}`,
    `💰 费用：${a.price || "咨询主理人"}`,
    a.contact ? `\n📩 报名方式：${a.contact}` : "\n📩 欢迎在群里接龙或私聊主理人报名！"
  ].filter(Boolean).join("\n");
}

function buildClientQuoteCopy(a) {
  const highlights = (a.highlights || []).map(h => `- ${h}`).join("\n");
  const schedule = (a.schedule || []).map(s => `- ${s.time || "环节"}：${s.item || ""}`).join("\n");
  return [
    `【活动方案与报价概览】${a.title || ""}`,
    a.intro ? `方案简介：${a.intro}` : "",
    `参考报价：${a.price || "按场地与人数核算"}`,
    `建议人数：${a.capacity || "待定"}`,
    `活动时长：${a.duration || "待定"}`,
    `推荐场地：${a.location || a.city || "待定"}`,
    highlights ? `\n核心亮点：\n${highlights}` : "",
    schedule ? `\n流程安排：\n${schedule}` : "",
    a.plan?.materials ? `\n物料准备参考：\n${a.plan.materials}` : ""
  ].filter(Boolean).join("\n");
}

async function copyTextWithFeedback(text, btn, doneLabel) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = doneLabel;
      setTimeout(() => { btn.textContent = prev; }, 2200);
    }
  } catch {
    window.prompt("请复制以下内容：", text);
  }
}

function activityCard(a) {
  const isFav = state.favorites.has(a.id);
  const tags = (a.tags || []).slice(0, 3).map(t => `<span class="tag-pill">${esc(t)}</span>`).join("");
  return `
    <article class="activity-card" data-id="${esc(a.id)}">
      <div class="card-img">
        <img src="${esc(imageUrl(a.cover))}" alt="${esc(a.title)}" loading="lazy">
        <div class="card-img-badges">
          ${a.featured ? `<span class="badge badge-featured">精选</span>` : ""}
          <span class="badge badge-city">${esc(a.city || "同城")}</span>
          <span class="badge badge-cat">${esc(a.category || "活动")}</span>
        </div>
        <button class="card-fav ${isFav ? "active" : ""}" data-fav="${esc(a.id)}" title="收藏">
          ${isFav ? "♥" : "♡"}
        </button>
      </div>
      <div class="card-body">
        <h3 class="card-title">${esc(a.title)}</h3>
        <p class="card-intro">${esc(a.intro)}</p>
        <div class="card-tags">${tags}</div>
        <div class="card-footer">
          <div>
            <div class="card-price">${esc(a.price || "咨询主理人")}</div>
            <div class="card-meta">👥 ${esc(a.capacity || "人数待定")} · ⏱ ${esc(a.duration || "时长待定")}</div>
          </div>
          <div class="card-footer-actions">
            <a class="card-cta" href="${activityHref(a.id)}">查看方案 →</a>
            <button class="card-cta card-share" type="button" data-share-activity="${esc(a.id)}">📤 分享</button>
          </div>
        </div>
      </div>
    </article>`;
}

function groupActivities(list) {
  const map = new Map();
  list.forEach(a => {
    const cat = a.category || "其他活动";
    if (!map.has(cat)) map.set(cat, []);
    map.get(cat).push(a);
  });
  return [...map.entries()].map(([cat, acts], i) => ({ cat, acts, anchor: `cat-${i+1}` }));
}

function quickCard(g, i) {
  return `
    <a class="quick-card" href="#${esc(g.anchor)}">
      <span class="qc-num">大类 ${i+1}</span>
      <strong>${esc(g.cat)}</strong>
      <em>共 ${g.acts.length} 个方案</em>
    </a>`;
}

function catSection(g, i) {
  return `
    <section class="category-section" id="${esc(g.anchor)}">
      <div class="category-header">
        <span class="cat-num">大类 ${i+1}</span>
        <h3>${esc(g.cat)}</h3>
        <p>${g.acts.length} 个标准活动方案</p>
      </div>
      <div class="activity-grid">
        ${g.acts.map(activityCard).join("")}
      </div>
    </section>`;
}

async function loadHomeCases() {
  if (state.homeCasesLoaded) return;
  state.homeCasesLoaded = true;
  try {
    const data = await api("/api/public/cases");
    state.homeCases = Array.isArray(data?.cases) ? data.cases : [];
  } catch {
    state.homeCases = [];
  }
}

function getHeroCaseSlides() {
  const list = Array.isArray(state.homeCases) ? state.homeCases : [];
  const toTimeMs = (c) => {
    const candidates = [c.updatedAt, c.createdAt, c.dateLabel, c.date];
    for (const t of candidates) {
      if (typeof t === "number" && Number.isFinite(t)) return t;
      if (typeof t === "string") {
        const n = Date.parse(t);
        if (Number.isFinite(n)) return n;
      }
    }
    return 0;
  };
  return list
    .filter(c => c && (c.cover || (Array.isArray(c.media) && c.media.length)))
    .map(c => {
      const s = caseMediaSummary(c);
      const cover = caseCoverUrl(c);
      if (!cover) return null;
      return {
        createdAtMs: toTimeMs(c),
        id: c.id,
        title: c.title || "精彩案例",
        meta: [c.city, c.category, c.dateLabel].filter(Boolean).join(" · "),
        cover,
        media: c.media,
        mediaCount: Array.isArray(c.media) ? c.media.length : 0
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.createdAtMs - a.createdAtMs)
    .slice(0, HERO_CASE_LIMIT);
}

function heroCaseSlidesHtml() {
  const list = getHeroCaseSlides();
  if (!list.length) {
    return `
      <a class="hero-case-empty" href="${SILVER_FRONT_BASE}/?view=cases">
        <div class="hero-case-empty-title">精彩案例</div>
        <p>暂无可用展示素材，点击查看全部案例</p>
      </a>`;
  }
  const dots = list.length >= 2
    ? `<div class="hero-case-dots">${list.map((_, i) => `<span class="hero-case-dot ${i === 0 ? "active" : ""}" data-case-dot="${i}"></span>`).join("")}</div>`
    : "";
  return `
    <div class="hero-case-panel">
      <div class="hero-case-head">
        <div>
          <div class="hero-case-kicker">精彩案例</div>
          <div class="hero-case-title">真实执行案例</div>
        </div>
        <a class="hero-case-entry" href="${SILVER_FRONT_BASE}/?view=cases">查看全部 →</a>
      </div>
      <div class="hero-case-slider">
        ${list.map((c, idx) => `
          <a href="${caseHref(c.id)}" class="hero-case-item ${idx === 0 ? "active" : ""}" data-case-item="${idx}">
            <img class="hero-case-cover" src="${esc(caseCoverUrl(c))}" alt="${esc(c.title)}">
            <div class="hero-case-info">
              <strong>${esc(c.title)}</strong>
              <span>${esc(c.meta || "精彩活动实录")}</span>
              <em>${esc(String(c.mediaCount || 0))} 个素材</em>
            </div>
          </a>`).join("")}
        ${dots}
      </div>
    </div>`;
}

function renderList() {
  state.currentActivity = null;
  const filtered = filterQuickActivities(state.activities);
  const groups = groupActivities(filtered);
  const quickGroups = groupActivities(state.activities);
  const first = filtered[0] || state.activities[0];

  app.className = "app-shell";
  app.innerHTML = `
    <header class="site-header">
      <a class="brand-mark" href="${homeHref()}">
        <div class="brand-icon"></div>
        <span>开开华彩</span>
      </a>
      <nav>
        <a href="#quick-entry">分类入口</a>
        <a href="#activity-list">活动库</a>
        <a href="?view=cases">精彩案例</a>
        ${state.user ? `<a href="?view=projects">我的活动</a>` : ""}
        ${state.user?.role === "admin" ? `<a href="${adminHref()}">管理后台</a>` : ""}
        ${state.user ? `<a class="contribute-entry" data-open-contribute>+ 我要共创</a>` : ""}
        <div class="auth-actions">${authBar()}</div>
      </nav>
      ${mobilePrimaryNav("activities")}
    </header>

    <!-- Hero -->
    <section class="hero">
      <div class="hero-copy">
        <div class="eyebrow">
          <span class="eyebrow-dot"></span>
          全国同城主理人 · 活动 SOP 学习平台
        </div>
        <h1>${(state.siteConfig.heroTitle && state.siteConfig.heroTitle.trim())
          ? esc(state.siteConfig.heroTitle).replace(/\n/g, "<br>")
          : '让每座城市的<br><em>银发社群</em>都能<br>办出好活动'}</h1>
        <p>${state.siteConfig.heroDesc || '精选 '+state.activities.length+' 套活动方案，包含完整执行流程、物料清单、价格参考、风险预案，主理人学习即可落地执行。'}</p>
        ${state.user
          ? (state.user.role === "admin" ? `<div style="display:flex;gap:10px;flex-wrap:wrap;"><a class="btn" href="${adminHref()}">进入后台</a></div>` : "")
          : `<div style="display:flex;gap:10px;flex-wrap:wrap;"><button class="btn" type="button" data-open-login>登录学习</button></div>`}
        <div class="hero-stats">
          <div class="hero-stat"><strong>${state.activities.length}+</strong><span>活动方案</span></div>
          <div class="hero-stat"><strong>${groups.length}</strong><span>活动大类</span></div>
          <div class="hero-stat"><strong>${state.cities.length || "全国"}+</strong><span>覆盖城市</span></div>
        </div>
      </div>
        <div class="hero-visual">
          ${heroCaseSlidesHtml()}
        </div>
    </section>

    <!-- 快速分类入口 -->
    <div id="quick-entry" class="quick-entry">
      <div class="section-label">
        <div class="label-bar"></div>
        <div>
          <h2>活动大类</h2>
          <p>按主题快速定位适合的活动方向</p>
        </div>
      </div>
      <div class="quick-grid">${quickGroups.map(quickCard).join("")}</div>
    </div>

    <!-- 活动列表 -->
    <section id="activity-list">
      <div class="section-label" style="margin-bottom:16px">
        <div class="label-bar"></div>
        <div>
          <h2>活动方案库</h2>
          <p>按城市、类型和关键词筛选，找到适合本地执行的方案</p>
        </div>
      </div>
      <div class="filters-bar">
        <input class="input" id="q" placeholder="搜索活动名称、标签、城市…" value="${esc(state.filters.q)}">
        <select class="select" id="city">${opts(state.cities, state.filters.city, "全部城市")}</select>
        <select class="select" id="category">${opts(state.categories, state.filters.category, "全部大类")}</select>
      </div>
      <div class="quick-filter-chips" role="group" aria-label="快捷筛选">
        ${[
          ["all", `全部方案 (${state.activities.length})`],
          ["featured", "⭐ 精选必做"],
          ["budget99", "💰 低预算(≤99)"],
          ["halfday", "⏱ 半日轻活动"]
        ].map(([key, label]) => `<button type="button" class="quick-chip ${state.filters.quickFilter === key ? "active" : ""}" data-quick-filter="${key}">${label}</button>`).join("")}
      </div>
      <div class="category-groups">
        ${groups.length ? groups.map(catSection).join("") : `<div class="empty">暂无符合条件的活动方案</div>`}
      </div>
    </section>

    ${loginModal()}${contributeModal()}`;

  // 筛选事件
  document.querySelector("#q").addEventListener("input", e => {
    state.filters.q = e.target.value.trim();
    clearTimeout(window.__ft);
    window.__ft = setTimeout(loadList, 260);
  });
  document.querySelector("#city").addEventListener("change", e => { state.filters.city = e.target.value; loadList(); });
  document.querySelector("#category").addEventListener("change", e => { state.filters.category = e.target.value; loadList(); });
  document.querySelectorAll("[data-quick-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.filters.quickFilter = btn.dataset.quickFilter || "all";
      renderList();
    });
  });

  // 收藏事件
  document.querySelectorAll("[data-fav]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      e.preventDefault();
      const id = btn.dataset.fav;
      if (state.favorites.has(id)) state.favorites.delete(id);
      else state.favorites.add(id);
      saveFavs();
      btn.textContent = state.favorites.has(id) ? "♥" : "♡";
      btn.classList.toggle("active", state.favorites.has(id));
    });
  });

  document.querySelectorAll("[data-share-activity]").forEach(btn => {
    btn.addEventListener("click", async e => {
      e.preventDefault();
      e.stopPropagation();
      await shareLink({
        url: activityShareHref(btn.dataset.shareActivity),
        title: "分享活动方案",
        text: "开开华彩活动 SOP · 活动方案",
        button: btn
      });
    });
  });

  bindAuthEvents();
  setTimeout(() => startHeroCaseCarousel(), 100);
}

// ---- 详情页 ----
function pillow(text, cls = "badge-city") {
  if (!text) return "";
  return `<span class="badge ${esc(cls)}">${esc(text)}</span>`;
}

function panelTitle(text) {
  return `<div class="panel-title"><span class="title-bar"></span>${esc(text)}</div>`;
}

// Tab 1: 活动介绍
function tabIntro(a) {
  const highlights = (a.highlights || []).map(x => `<li>${esc(x)}</li>`).join("") || "<li>主理人可在后台补充活动亮点。</li>";
  const timeline = (a.schedule || []).map(x => `
    <div class="timeline-row">
      <time>${esc(x.time)}</time>
      <div class="tl-item">${esc(x.item)}</div>
    </div>`).join("") || `<div class="timeline-row"><time>待定</time><div class="tl-item">主理人可在后台补充流程。</div></div>`;

  return `
    <div class="intro-grid">
      <div class="panel">
        ${panelTitle("活动亮点")}
        <ul class="highlight-list">${highlights}</ul>
      </div>
      <div class="panel">
        ${panelTitle("当日活动时间轴")}
        <div class="timeline">${timeline}</div>
      </div>
    </div>`;
}

// Tab 2: 执行 SOP
function tabSop(a) {
  const plan = a.plan || {};
  const planCard = (title, icon, content) => content ? `
    <div class="sop-card">
      <div class="sop-card-title">${icon} ${esc(title)}</div>
      <div class="sop-card-body">${esc(content)}</div>
    </div>` : "";

  const downloadHtml = !state.user
    ? `<div class="download-info"><h4>导出可视化 SOP</h4><p>请使用已开通 SOP 下载权限的平台账号登录；新用户须经总部审核授权。</p></div>
       <button class="btn" type="button" data-open-login>登录导出</button>`
    : a.downloadEnabled === false
    ? `<div class="download-info"><h4>导出可视化 SOP</h4><p>该活动暂未开放 SOP 导出，请联系总部开通。</p></div>
       <button class="btn secondary" disabled>暂未开放导出</button>`
    : !canDownload()
    ? `<div class="download-info"><h4>导出可视化 SOP</h4><p>当前平台账号未开通 SOP 下载权限，请联系总部审核授权。</p></div>
       <button class="btn secondary" disabled>未开通下载权限</button>`
    : `<div class="download-info"><h4>导出可视化 SOP</h4><p>包含活动定位、当日时间轴、沟通话术、所需物料、人员分工和复盘清单，可直接打印或另存 PDF。</p></div>
       <div style="display:flex;gap:10px;flex-wrap:wrap;">
         <button class="btn" type="button" id="downloadSopBtn">⬇ 导出 SOP</button>
         <span id="downloadTip" style="font-size:13px;color:var(--muted);align-self:center;"></span>
       </div>`;

  const planHtml = (!state.user && a.planLocked)
    ? `<div class="sop-locked">
        <div class="sop-grid sop-blur" aria-hidden="true">
          ${[["活动定位","🎯"],["所需物料","📦"],["人员分工","👥"],["话术与转化承接","🔄"],["注意事项与风险预案","⚠️"]].map(([t,icon]) => `
          <div class="sop-card">
            <div class="sop-card-title">${icon} ${t}</div>
            <div class="sop-card-body">本模块包含完整的执行细节、话术模板与落地检查项，注册登录后即可查看全部内容。</div>
          </div>`).join("")}
        </div>
        <div class="sop-locked-overlay">
          <div class="sop-locked-box">
            <div class="sop-locked-icon">🔒</div>
            <h4>完整执行方案需登录查看</h4>
            <p>使用已启用的平台账号登录，即可查看完整 SOP；没有账号可申请，由总部审核。方案下载另按账号授权开放。</p>
            <div class="sop-locked-btns">
              <button class="btn" type="button" data-open-login>登录查看</button>
              <button class="btn secondary" type="button" data-open-register>申请注册</button>
            </div>
          </div>
        </div>
      </div>`
    : `<div class="sop-grid">
      ${planCard("活动定位", "🎯", plan.target)}
      ${planCard("所需物料", "📦", plan.materials)}
      ${planCard("人员分工", "👥", plan.staffing)}
      ${planCard("话术与转化承接", "🔄", plan.conversion)}
      ${planCard("注意事项与风险预案", "⚠️", plan.risk)}
    </div>`;

  const methodologyText = a.methodology || (!a.planLocked && (plan.target || plan.risk)
    ? [plan.target ? `定位要点：${plan.target}` : "", plan.risk ? `风控底线：${plan.risk}` : ""].filter(Boolean).join("\n")
    : "");

  return `
    <div class="sop-b2b-actions">
      <button class="btn secondary" type="button" id="copyRecruitBtn">📋 一键复制群招募文案</button>
      <button class="btn secondary" type="button" id="copyQuoteBtn">💼 复制对外报价概览</button>
      <button class="btn" type="button" id="createAlbumFromSopBtn">📸 按此方案创建活动相册</button>
    </div>
    ${methodologyText ? `
    <div class="sop-methodology-card">
      <div class="sop-methodology-title">💡 主理人思考与方法</div>
      <div class="sop-methodology-body">${esc(methodologyText)}</div>
    </div>` : ""}
    <div class="sop-stages">
      <div class="sop-stage">
        <div class="sop-stage-head pre">📋 活动前</div>
        <div class="sop-stage-body">确认报名人数、场地动线、物料备齐、老师/摄影落实、用户提醒和应急预案。</div>
      </div>
      <div class="sop-stage">
        <div class="sop-stage-head mid">🎯 活动中</div>
        <div class="sop-stage-body">先签到分组，再破冰控场，确保每个用户都有被照顾和被记录的体验点。</div>
      </div>
      <div class="sop-stage">
        <div class="sop-stage-head post">✅ 活动后</div>
        <div class="sop-stage-body">24小时内发布作品，复盘用户标签，私聊反馈，并承接下次活动或课程。</div>
      </div>
    </div>
    ${planHtml}
    <div class="download-section">${downloadHtml}</div>`;
}

// Tab 3: 参考素材
function tabMedia(a) {
  const images = a.images?.length ? a.images : [a.cover].filter(Boolean);
  const galleryImgs = images.map((src, i) =>
    `<div class="activity-media-tile ${i === 0 ? "img-main" : ""}" data-activity-media-key="image:${i}">
      <img src="${esc(src)}" alt="${esc(a.title)}" loading="lazy">
      <button class="media-share-btn" type="button" data-share-activity-media="image:${i}">📤 分享</button>
    </div>`).join("");

  const videoLinks = (Array.isArray(a.videos) ? a.videos.filter(Boolean) : []);
  const refLinks = (Array.isArray(a.references) ? a.references.filter(Boolean) : []);

  const linkItem = (url, index, label, mediaType) =>
    `<div class="resource-link-row" data-activity-media-key="${esc(mediaType)}:${index}">
      <a class="resource-link" href="${esc(url)}" target="_blank" rel="noreferrer">
        <span class="link-icon">🔗</span>${esc(label)} ${index+1}
      </a>
      <button class="btn secondary small media-share-btn" type="button" data-share-activity-media="${esc(mediaType)}:${index}">📤 分享</button>
    </div>`;

  return `
    <div class="gallery-grid">${galleryImgs || `<div style="grid-column:1/-1;padding:40px;text-align:center;color:var(--muted)">暂无活动图片</div>`}</div>
    <div class="resource-row">
      <div class="resource-box">
        <h4>📹 视频参考</h4>
        ${videoLinks.length
          ? videoLinks.map((u,i) => linkItem(u, i, "视频参考", "video")).join("")
          : `<p style="font-size:13px;color:var(--hint);">暂无视频参考，主理人可在后台添加。</p>`}
      </div>
      <div class="resource-box">
        <h4>📄 方案参考</h4>
        ${refLinks.length
          ? refLinks.map((u,i) => linkItem(u, i, "方案参考", "reference")).join("")
          : `<p style="font-size:13px;color:var(--hint);">暂无方案参考，主理人可在后台添加。</p>`}
      </div>
    </div>`;
}

// Tab 4: 交流区
function tabCommunity(a) {
  const mockPosts = [];

  const composeBlock = state.user ? `
    <div class="post-compose">
      <div style="display:flex;gap:12px;align-items:flex-start">
        <div class="author-avatar">${esc((state.user.name || state.user.username).slice(0,1))}</div>
        <div style="flex:1">
          <textarea id="postTextarea" placeholder="分享你的执行经验、问题或优化方案…&#10;优质内容可申请提交为正式活动方案"></textarea>
          <div class="post-compose-actions">
            <span class="post-hint">📸 上传图片可增加可信度 · 优质经验帖将被推荐置顶</span>
            <div style="display:flex;gap:8px;">
              <button class="btn secondary small" id="uploadImgBtn">📎 上传图片</button>
              <button class="btn small" id="submitPostBtn">发布经验</button>
            </div>
          </div>
        </div>
      </div>
    </div>` : `
    <div class="post-compose" style="text-align:center;padding:28px;">
      <p style="color:var(--muted);margin:0 0 14px;font-size:14px;">登录后参与交流，分享活动执行经验</p>
      <button class="btn small" type="button" data-open-login>登录发言</button>
    </div>`;

  const postCards = mockPosts.map(p => `
    <div class="post-card ${p.featured ? "featured" : ""}">
      <div class="post-header">
        <div class="post-author">
          <div class="author-avatar">${esc(p.author.slice(3,4) || p.author.slice(0,1))}</div>
          <div>
            <div class="author-name">${esc(p.author)}</div>
            <div class="author-role">${esc(p.city)} · ${esc(p.role)}</div>
          </div>
        </div>
        <div class="post-meta-right">
          <span class="post-time">${esc(p.time)}</span>
          ${p.featured ? `<span class="post-featured-badge">⭐ 精选</span>` : ""}
        </div>
      </div>
      <div class="post-content">${esc(p.content).replace(/\n/g,"<br>")}</div>
      <div class="post-actions">
        <button class="post-action-btn" data-like="${p.id}">
          ♡ <span class="like-count">${p.likes}</span>
        </button>
        <button class="post-action-btn">💬 ${p.comments} 条回复</button>
        <button class="post-action-btn" style="margin-left:auto">📤 分享</button>
        ${state.user && ["admin","operator"].includes(state.user.role) ? `<button class="post-action-btn" style="color:var(--accent)">⭐ 设为精选</button>` : ""}
      </div>
    </div>`).join("");

  return `
    <div class="community-section">
      <div class="community-intro">
        <div>
          <h4>主理人交流区</h4>
          <p>分享执行心得、踩坑记录、本地化改良方案。</p>
        </div>
        <button style="display:none" class="btn small ghost" style="white-space:nowrap" ${state.user ? "" : "data-open-login"}>
          📝 提交我的方案
        </button>
      </div>
      ${composeBlock}
      <div id="postsList" style="margin-top:18px"></div>
      <div class="post-list">${postCards}</div>
    </div>`;
}

function renderDetail(a) {
  state.currentActivity = a;
  const isFav = state.favorites.has(a.id);
  const tab = state.activeTab;

  app.className = "app-shell detail-shell";
  app.innerHTML = `
    <nav class="top-nav">
      <a class="btn secondary" href="${homeHref()}">← 返回活动库</a>
      <div class="auth-actions">${authBar()}</div>
    </nav>

    <!-- 大图 Hero -->
    <div class="detail-hero" style="margin-top:20px">
      <img class="detail-cover-full"
           src="${esc(imageUrl(a.cover || (a.images && a.images[0])))}"
           alt="${esc(a.title)}">
      <div class="detail-hero-overlay">
        <div class="detail-hero-content">
          <div class="meta-pills">
            ${pillow(a.city || "同城", "badge-city")}
            ${pillow(a.category || "活动", "badge-cat")}
            ${pillow(a.activityType, "badge-city")}
          </div>
          <h1>${esc(a.title)}</h1>
          <p class="intro">${esc(a.intro)}</p>
        </div>
      </div>
    </div>

    <!-- 关键数字 -->
    <div class="facts-bar">
      <div class="fact-item">
        <span>参考价格</span>
        <strong class="price-val">${esc(a.price || "咨询主理人")}</strong>
      </div>
      <div class="fact-item">
        <span>适合人数</span>
        <strong>${esc(a.capacity || "待确认")}</strong>
      </div>
      <div class="fact-item">
        <span>活动时长</span>
        <strong>${esc(a.duration || "待确认")}</strong>
      </div>
      <div class="fact-item">
        <span>推荐地点</span>
        <strong>${esc(a.location || "同城合适场地")}</strong>
      </div>
    </div>

    <!-- Tab 导航 -->
    <div class="detail-tabs">
      <button class="detail-tab ${tab === "intro" ? "active" : ""}" data-tab="intro">
        <span class="tab-icon">📋</span>活动介绍
      </button>
      <button class="detail-tab ${tab === "sop" ? "active" : ""}" data-tab="sop">
        <span class="tab-icon">📌</span>执行 SOP
      </button>
      <button class="detail-tab ${tab === "media" ? "active" : ""}" data-tab="media">
        <span class="tab-icon">🖼</span>参考素材
      </button>
      <button class="detail-tab ${tab === "community" ? "active" : ""}" data-tab="community">
        <span class="tab-icon">💬</span>交流区
      </button>
    </div>

    <!-- Tab 内容 -->
    <div id="tab-intro" class="tab-panel ${tab === "intro" ? "active" : ""}">${tabIntro(a)}</div>
    <div id="tab-sop" class="tab-panel ${tab === "sop" ? "active" : ""}">${tabSop(a)}</div>
    <div id="tab-media" class="tab-panel ${tab === "media" ? "active" : ""}">${tabMedia(a)}</div>
    <div id="tab-community" class="tab-panel ${tab === "community" ? "active" : ""}">${tabCommunity(a)}</div>

    <!-- 底部固定栏 -->
    <div class="sticky-cta">
      <div class="sticky-cta-info">
        <div class="sticky-cta-title">${esc(a.title)}</div>
        <div class="sticky-cta-sub">${esc(a.price || "")}${a.city ? " · "+esc(a.city) : ""}</div>
      </div>
      <div class="sticky-cta-btns">
        <button class="btn light" id="favDetailBtn">${isFav ? "♥ 已收藏" : "♡ 收藏"}</button>
        <button class="btn light" id="shareActivityBtn">📤 分享活动</button>
        ${canDownload() && a.downloadEnabled !== false
          ? `<button class="btn" id="downloadSopBtn">⬇ 导出 SOP</button>`
          : a.downloadEnabled === false
          ? `<button class="btn light" disabled>暂未开放下载</button>`
          : state.user
          ? `<button class="btn light" disabled>未开通下载权限</button>`
          : `<button class="btn" type="button" data-open-login>登录下载</button>`}
      </div>
    </div>

    ${loginModal()}${contributeModal()}`;

  // Tab 切换
  document.querySelectorAll(".detail-tab").forEach(btn => {
    btn.addEventListener("click", () => {
      state.activeTab = btn.dataset.tab;
      document.querySelectorAll(".detail-tab").forEach(b => b.classList.toggle("active", b.dataset.tab === state.activeTab));
      document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("active", p.id === `tab-${state.activeTab}`));
    });
  });

  // 收藏按钮（底部栏）
  const favBtn = document.querySelector("#favDetailBtn");
  if (favBtn) favBtn.addEventListener("click", () => {
    if (state.favorites.has(a.id)) state.favorites.delete(a.id);
    else state.favorites.add(a.id);
    saveFavs();
    favBtn.textContent = state.favorites.has(a.id) ? "♥ 已收藏" : "♡ 收藏";
  });

  const shareActivityBtn = document.querySelector("#shareActivityBtn");
  if (shareActivityBtn) {
    shareActivityBtn.addEventListener("click", () => {
      const selected = state.selectedActivityMedia;
      return shareLink({
        url: activityShareHref(a.id, selected?.type, selected?.index),
        title: a.title || "分享活动方案",
        text: `${a.title || "活动方案"} · 开开华彩活动 SOP`,
        button: shareActivityBtn
      });
    });
  }

  document.querySelectorAll("[data-share-activity-media]").forEach(btn => {
    btn.addEventListener("click", () => {
      const [mediaType, rawIndex] = String(btn.dataset.shareActivityMedia || "").split(":");
      return shareLink({
        url: activityShareHref(a.id, mediaType, Number(rawIndex)),
        title: `${a.title || "活动方案"} · 分享素材`,
        text: `${a.title || "活动方案"} · 开开华彩活动 SOP 素材`,
        button: btn
      });
    });
  });

  const selectedMedia = state.selectedActivityMedia;
  if (selectedMedia) {
    const selectedNode = [...document.querySelectorAll("[data-activity-media-key]")]
      .find(node => node.dataset.activityMediaKey === `${selectedMedia.type}:${selectedMedia.index}`);
    selectedNode?.classList.add("share-target");
    selectedNode?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  // B2B 工具箱：复制招募文案、报价概览、一键建相册
  document.querySelector("#copyRecruitBtn")?.addEventListener("click", e => {
    copyTextWithFeedback(buildRecruitmentCopy(a), e.currentTarget, "✓ 已复制招募文案");
  });
  document.querySelector("#copyQuoteBtn")?.addEventListener("click", e => {
    copyTextWithFeedback(buildClientQuoteCopy(a), e.currentTarget, "✓ 已复制报价概览");
  });
  document.querySelector("#createAlbumFromSopBtn")?.addEventListener("click", () => {
    if (!state.user) return document.querySelector("[data-open-login]")?.click();
    state.pendingProjectFromActivity = {
      activityId: a.id,
      title: a.title || "",
      city: a.city && a.city !== "同城模板" ? a.city : "",
      description: a.intro || ""
    };
    state.projectCreateOpen = true;
    history.pushState(null, "", "?view=projects");
    loadProjectsView();
  });

  // 导出 SOP
  document.querySelectorAll("#downloadSopBtn").forEach(dlBtn => {
  dlBtn.addEventListener("click", async () => {
    try {
      dlBtn.textContent = "生成中…";
      const res = await fetch(apiUrl(`/api/public/activities/${encodeURIComponent(a.id)}/download`), { credentials:"include" });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || "导出失败"); }
      const html = await res.text();
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const win = window.open(url, "_blank");
      if (!win) {
        const link = document.createElement("a");
        link.href = url;
        link.download = `sop-${a.id || "activity"}.html`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      dlBtn.textContent = "✓ 已生成";
      setTimeout(() => dlBtn.textContent = "⬇ 导出 SOP", 2000);
    } catch (err) {
      alert(err.message);
      dlBtn.textContent = "⬇ 导出 SOP";
    }
  });
  });

  // 点赞
  document.querySelectorAll("[data-like]").forEach(btn => {
    btn.addEventListener("click", () => {
      const count = btn.querySelector(".like-count");
      const liked = btn.classList.toggle("liked");
      count.textContent = parseInt(count.textContent) + (liked ? 1 : -1);
    });
  });

  // 发帖
  // ---- 发布经验（真实接口） ----
  const submitBtn = document.querySelector("#submitPostBtn");
  const ta = document.querySelector("#postTextarea");
  const upBtn = document.querySelector("#uploadImgBtn");
  let pendingImgs = [];
  if (upBtn) {
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = "image/*";
    fileInput.multiple = true;
    fileInput.style.display = "none";
    document.body.appendChild(fileInput);
    upBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const files = [...fileInput.files].slice(0, 3 - pendingImgs.length);
      upBtn.textContent = "上传中...";
      for (const f of files) {
        try {
          const data = await uploadPublicImageFile(f);
          pendingImgs.push(data.url);
          upBtn.textContent = "📎 已选 " + pendingImgs.length + " 张";
        } catch (err) {
          alert(err.message || "图片上传失败");
        }
      }
      fileInput.value = "";
    });
  }
  if (submitBtn && ta) {
    submitBtn.addEventListener("click", async () => {
      const text = ta.value.trim();
      if (!text) { alert("请先输入内容"); return; }
      submitBtn.disabled = true;
      submitBtn.textContent = "发布中...";
      try {
        await api("/api/posts", { method: "POST", body: { activityId: a.id, content: text, images: pendingImgs } });
        ta.value = "";
        pendingImgs = [];
        if (upBtn) upBtn.textContent = "📎 上传图片";
        alert("发布成功！内容将在管理员审核通过后对其他用户可见。");
        await loadPosts();
      } catch (e) { alert(e.message || "发布失败"); }
      submitBtn.disabled = false;
      submitBtn.textContent = "发布经验";
    });
  }
  // ---- 加载留言列表 ----
  async function loadPosts() {
    try {
      const r = await fetch(apiUrl("/api/posts?activityId=" + encodeURIComponent(a.id)), { credentials:"include" }).then(x => x.json());
      const posts = r.posts || [];
      const wrap = document.querySelector("#postsList");
      if (!wrap) return;
      if (!posts.length) {
        wrap.innerHTML = '<div style="text-align:center;color:var(--muted);padding:24px 0;font-size:14px">还没有经验分享，来发布第一条吧</div>';
        return;
      }
      const fmtTime = iso => {
        const d = new Date(iso); const diff = (Date.now() - d.getTime()) / 86400000;
        if (diff < 1) return "今天"; if (diff < 2) return "昨天";
        if (diff < 7) return Math.floor(diff) + "天前";
        return d.getMonth() + 1 + "月" + d.getDate() + "日";
      };
      wrap.innerHTML = posts.map(p => `
        <div class="post-card" style="background:#fff;border:1px solid var(--line);border-radius:12px;padding:18px 20px;margin-bottom:14px${(p.status||'approved')!=='approved' ? ';opacity:0.75;border-style:dashed' : ''}">
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
            <div class="author-avatar">${esc((p.author || "用").slice(0, 1))}</div>
            <div style="flex:1">
              <div style="font-weight:600;font-size:14px">${esc(p.author)}</div>
              <div style="font-size:12px;color:var(--muted)">${esc(p.role || "")}</div>
            </div>
            <span style="font-size:12px;color:var(--muted)">${fmtTime(p.createdAt)}</span>${(p.status||'approved')!=='approved' ? '<span style="font-size:12px;color:#c8742c;margin-left:8px;background:#fdf3ea;padding:2px 8px;border-radius:10px">待审核</span>' : ''}
          </div>
          <div style="font-size:14px;line-height:1.8;white-space:pre-wrap">${esc(p.content)}</div>
          ${(p.images || []).length ? '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">' + p.images.map(u => `<img src="${esc(u)}" style="width:120px;height:90px;object-fit:cover;border-radius:8px;cursor:pointer" onclick="window.open('${esc(u)}')">`).join("") + "</div>" : ""}
        </div>`).join("");

    } catch (e) {}
  }
  loadPosts();

  bindAuthEvents();
}

// ---- 数据加载 ----
async function loadList() {
  invalidatePhotoBrowsing();
  const p = new URLSearchParams();
  Object.entries(state.filters).forEach(([k,v]) => v && p.set(k,v));
  const [data] = await Promise.all([
    api(`/api/public/activities?${p}`),
    loadHomeCases()
  ]);
  state.activities = data.activities || [];
  state.cities = data.cities || [];
  state.categories = data.categories || [];
  renderList();
}

async function loadDetail(id) {
  const data = await api(`/api/public/activities/${encodeURIComponent(id)}`);
  state.selectedActivityMedia = parseActivityMediaSelection();
  state.activeTab = state.selectedActivityMedia ? "media" : "intro";
  const isNewActivityView = state.currentActivity?.id !== data.activity?.id;
  renderDetail(data.activity);
  if (isNewActivityView && data.activity?.id) void trackMediaView("activity", data.activity.id, null);
}

function projectMediaLabel(type) {
  return type === "image" ? "图片" : type === "video" ? "视频" : "素材";
}

// 上传时 title 保存的是浏览器选择器返回的原文件名；展示层统一从这里取名，
// 不使用 TOS 内部对象名，避免把随机存储键暴露给客户。
function projectMediaDisplayName(media, index = media?.index) {
  const title = String(media?.title || media?.name || "").trim();
  if (title) return title;
  const number = Number.isInteger(Number(index)) ? ` #${Number(index) + 1}` : "";
  return `未命名${projectMediaLabel(media?.type)}${number}`;
}

function projectMediaTypeForTab(tab) {
  return tab === "images" ? "image" : tab === "videos" ? "video" : "";
}

function projectMediaGroups(project) {
  const groups = { images: [], videos: [] };
  (project?.media || []).forEach((m, index) => {
    const item = { ...m, index };
    if (m.type === "image") groups.images.push(item);
    else if (m.type === "video") groups.videos.push(item);
  });
  return groups;
}

function projectDefaultMediaTab(project) {
  const groups = projectMediaGroups(project);
  return groups.images.length ? "images" : "videos";
}

function projectMediaFileType(file) {
  const name = String(file?.name || "").toLowerCase();
  const ext = name.includes(".") ? "." + name.split(".").pop() : "";
  if (file?.type?.startsWith("image/") || [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"].includes(ext)) return "image";
  if (file?.type?.startsWith("video/") || [".mp4", ".m4v", ".mov", ".webm"].includes(ext)) return "video";
  return "";
}

function projectMediaAuditCount(project, mediaIndex, action) {
  return Number((project?.auditSummary || [])
    .find(x => Number(x.mediaIndex) === Number(mediaIndex) && x.action === action)?.count || 0);
}

function projectAuditTotal(project, action) {
  return (project?.auditSummary || [])
    .filter(x => x.action === action)
    .reduce((sum, x) => sum + Number(x.count || 0), 0);
}

const PROJECT_VIDEO_PART_RETRIES = 4;
const PROJECT_VIDEO_UPLOAD_WORKERS = 2;
const PROJECT_VIDEO_UPLOAD_STATE_PREFIX = "silver_project_video_upload:";
const PROJECT_VIDEO_DELIVERY_MAX_BYTES = 190 * 1024 * 1024;
let projectUploadPollTimer = null;
const projectUploadControllers = new Map();
const projectUploadMutations = new Map();

function projectUploadOutcome(data, type) {
  if (["processing", "queued", "receiving"].includes(data?.status)) return "processing";
  if (["delivery_failed", "failed", "paused", "stopped"].includes(data?.status)) return "failed";
  // The legacy SVG route returns the updated project without a session status.
  if (type === "image" && !data?.status && (data?.project || data?.url || data?.mediaUrl)) return "published";
  if (!["completed", "ready"].includes(data?.status)) throw new Error("素材处理结果尚未确认，请刷新后台任务状态");
  if (type === "video") {
    const media = data.media || data;
    const size = Number(media.size);
    if (!media.url || !media.poster || !Number.isSafeInteger(size) || size <= 0 || size >= PROJECT_VIDEO_DELIVERY_MAX_BYTES) throw new Error("视频成片地址、大小或封面未通过校验，请联系管理员核查");
  }
  return data.duplicate ? "duplicate" : "published";
}

function projectUploadBlocksPromotion() {
  return Boolean(state.projectUploading || state.projectUploadSessionsError || (state.projectUploadSessions || []).some(item => ["uploading", "processing", "queued", "receiving", "stopping"].includes(item.status)));
}

function syncProjectUploadControls() {
  const input = document.querySelector("#projectFileInput");
  if (input) input.disabled = Boolean(state.projectUploading);
  const promote = document.querySelector("#projectPromoteBtn");
  if (promote) {
    promote.disabled = projectUploadBlocksPromotion();
    promote.textContent = promote.disabled ? "等待本批上传及素材校验完成" : "沉淀为精彩案例草稿";
  }
}

function projectUploadStateKey(projectId, file) {
  return `${PROJECT_VIDEO_UPLOAD_STATE_PREFIX}account:${state.user?.id || "anonymous"}:${projectId}:${file.name || "video"}:${file.size || 0}:${file.lastModified || 0}`;
}

function readProjectUploadState(key) {
  try { const value = JSON.parse(localStorage.getItem(key) || "null"); return value && typeof value === "object" ? value : null; } catch { return null; }
}

function writeProjectUploadState(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

function clearProjectUploadState(key) {
  try { localStorage.removeItem(key); } catch {}
}

function projectUploadPausedError() {
  const error = new Error("该任务已停止，可重新选择同一原文件继续。");
  error.code = "UPLOAD_PAUSED";
  return error;
}

function projectUploadRetryable(error) {
  return error.code === "UPLOAD_TIMEOUT" || error.name === "TypeError" || error.code === "UPLOAD_NETWORK" || [408, 429].includes(error.status) || error.status >= 500;
}

// Race the complete operation, including JSON consumption. Some browsers do not
// reject an already delivered response body's reader promptly on fetch abort.
async function projectUploadBounded(operation, signal, timeoutMs = 30000) {
  if (signal?.aborted) throw projectUploadPausedError();
  const controller = new AbortController();
  let timer, onAbort;
  const deadline = new Promise((resolve, reject) => {
    onAbort = () => { controller.abort(); reject(projectUploadPausedError()); };
    signal?.addEventListener("abort", onAbort, { once: true });
    timer = setTimeout(() => {
      controller.abort();
      const error = new Error("请求超时，可稍后继续"); error.code = "UPLOAD_TIMEOUT"; reject(error);
    }, timeoutMs);
  });
  try { return await Promise.race([deadline, operation(controller.signal)]); }
  finally { clearTimeout(timer); signal?.removeEventListener("abort", onAbort); }
}

async function projectUploadControl(url, options = {}, attempts = 3) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await projectUploadBounded(async signal => {
        const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
        if (state.sessionToken) headers.Authorization = `Bearer ${state.sessionToken}`;
        const response = await fetch(apiUrl(url), { ...options, signal, credentials: "include", headers,
          body: options.body && typeof options.body !== "string" ? JSON.stringify(options.body) : options.body });
        let data;
        try { data = await response.json(); } catch(error) { error.status=response.status;throw error; }
        if (!response.ok) { const error = new Error(data.error || `请求失败（HTTP ${response.status}）`); error.status = response.status; error.code = data.code; throw error; }
        return normalizeUrls(data);
      }, options.signal);
    } catch (error) {
      if (options.signal?.aborted) throw projectUploadPausedError();
      if (attempt === attempts || !projectUploadRetryable(error)) throw error;
    }
  }
}

function projectUploadXHR(url, { method = "PUT", body, headers = {}, signal, onProgress, json = false } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(projectUploadPausedError());
    const xhr = new XMLHttpRequest();
    let idle, hard, settled = false, lastLoaded = 0;
    const finish = (error, value) => {
      if (settled) return;
      settled = true; clearTimeout(idle); clearTimeout(hard); signal?.removeEventListener("abort", cancel);
      error ? reject(error) : resolve(value);
    };
    const cancel = () => { finish(projectUploadPausedError()); xhr.abort(); };
    const timeout = () => { const error = new Error("上传长时间无进展或已超时，可继续同一文件"); error.code = "UPLOAD_TIMEOUT"; finish(error); xhr.abort(); };
    const resetIdle = () => { clearTimeout(idle); idle = setTimeout(timeout, 90000); };
    xhr.open(method, url, true);
    xhr.withCredentials = json;
    Object.entries(headers).forEach(([key,value]) => xhr.setRequestHeader(key,value));
    xhr.upload.onprogress = event => {
      if (settled) return;
      if (event.loaded > lastLoaded) { lastLoaded = event.loaded; resetIdle(); }
      onProgress?.(Math.min(Number(body.size) || event.loaded, event.loaded));
    };
    xhr.onerror = () => { const error = new Error("上传网络中断，可继续同一文件"); error.code = "UPLOAD_NETWORK"; finish(error); };
    xhr.onabort = () => finish(projectUploadPausedError());
    xhr.onload = () => {
      let data;
      try { data = json ? JSON.parse(xhr.responseText) : {}; } catch { return finish(new Error("上传响应格式错误，请核查任务状态")); }
      if (xhr.status < 200 || xhr.status >= 300) { const error = new Error(data.error || `上传失败（HTTP ${xhr.status}）`); error.status = xhr.status; return finish(error); }
      finish(null, json ? normalizeUrls(data) : data);
    };
    signal?.addEventListener("abort", cancel, { once: true });
    resetIdle(); hard = setTimeout(timeout, 30 * 60 * 1000);
    try { xhr.send(body); } catch(error) { finish(error); }
  });
}

async function projectPhotoFingerprint(file, signal) {
  if (typeof FileReader === "undefined" || typeof crypto === "undefined" || !crypto.subtle) return "";
  return projectUploadBounded(async boundedSignal => {
    const bytes = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      const abort = () => { reader.abort(); reject(projectUploadPausedError()); };
      const cleanup = () => boundedSignal.removeEventListener("abort", abort);
      boundedSignal.addEventListener("abort", abort, { once: true });
      reader.onload = () => { cleanup(); resolve(reader.result); };
      reader.onerror = () => { cleanup(); reject(new Error("读取照片失败")); };
      reader.onabort = () => { cleanup(); reject(projectUploadPausedError()); };
      reader.readAsArrayBuffer(file);
    });
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,"0")).join("");
  }, signal);
}

function syncProjectUploadPanel(projectId) {
  if (state.projectView !== "manager" || state.currentProject?.id !== projectId) return;
  const panel = document.querySelector("#projectUploadSessions");
  if (panel) panel.innerHTML = projectUploadSessionsHtml(projectId);
  bindProjectUploadSessionActions(projectId);
  scheduleProjectUploadPoll(projectId);
}

function projectUploadMutation(sessionId, operation) {
  const previous = projectUploadMutations.get(sessionId);
  const pending = (previous || Promise.resolve()).catch(() => {}).then(operation);
  projectUploadMutations.set(sessionId,pending);
  pending.then(() => {
    if(projectUploadMutations.get(sessionId)===pending)projectUploadMutations.delete(sessionId);
  }, () => {}); // Retain an uncertain mutation; reselection must fail closed.
  return pending;
}

async function uploadProjectVideoMultipart(projectId, file, onProgress, controller = new AbortController(), allowRemovedReset = true) {
  const type = projectMediaFileType(file);
  const name = String(file.name || "file");
  const ext = name.split(".").pop().toLowerCase();
  const storageKey = projectUploadStateKey(projectId, file);
  let saved = readProjectUploadState(storageKey);
  // Legacy storage was shared across accounts. Only a private ownership verdict
  // permits importing it; admin visibility alone is insufficient.
  if (!saved && allowRemovedReset) {
    const legacyKey = `${PROJECT_VIDEO_UPLOAD_STATE_PREFIX}${projectId}:${file.name || "video"}:${file.size || 0}:${file.lastModified || 0}`;
    const legacy = readProjectUploadState(legacyKey);
    if (legacy?.sessionId) {
      try {
        const status = await projectUploadControl(`/api/my/activity-projects/${encodeURIComponent(projectId)}/media/upload-session/${encodeURIComponent(legacy.sessionId)}/status`, {signal:controller.signal}, 1);
        if (status.ownedByCurrentUser === true) saved = legacy;
      } catch (error) { if(controller.signal.aborted || (error.status!==403 && !["UPLOAD_SESSION_TERMINAL","UPLOAD_SESSION_EXPIRED","UPLOAD_RESULT_REMOVED"].includes(error.code)))throw error; }
    }
  }
  saved ||= {};
  const random = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(random);
  else random.forEach((_,i) => { random[i] = Math.floor(Math.random()*256); });
  const receipt = { ...saved, clientUploadId: saved.clientUploadId || Array.from(random,x=>x.toString(16).padStart(2,"0")).join(""), projectId, fileName:name, fileSize:file.size, lastModified:file.lastModified || 0, type };
  const persist = () => {
    if (receipt.sessionId && state.projectUploadTransfer?.projectId === projectId) {
      state.projectUploadTransfer.sessionId = receipt.sessionId;
      const item=state.projectUploadBatch?.projectId===projectId ? state.projectUploadBatch.items[state.projectUploadTransfer.index-1] : null;
      if(item) {item.sessionId=receipt.sessionId;persistProjectUploadBatch();}
    }
    if(!writeProjectUploadState(storageKey, { ...receipt, updatedAt: Date.now() }))throw new Error("无法保存本地续传凭据，请允许浏览器本地存储后重试");
  };
  persist(); // Survives even a lost initialization response.
  let sessionId = saved.sessionId || "", init;
  const base = `/api/my/activity-projects/${encodeURIComponent(projectId)}/media`;
  const route = action => `${base}/upload-session/${encodeURIComponent(sessionId)}/${action}`;
  const control = (url, options = {}, attempts = 3) => projectUploadControl(url, { ...options, signal:controller.signal }, attempts);
  projectUploadControllers.set(storageKey,controller);
  try {
    if (sessionId) {
      const mutation=projectUploadMutations.get(sessionId);
      if(mutation) {
        onProgress?.({phase:"等待停止确认",percent:null,uploadedBytes:0,totalBytes:file.size});
        await projectUploadBounded(()=>mutation,controller.signal);
      }
      let status = await control(route("status"));
      if (["completed", "queued", "processing", "receiving", "delivery_failed"].includes(status.status)) {
        if (status.status === "completed") status = await control(route("complete?delivery=1"), {method:"POST",body:{}},1);
        receipt.status = status.status; persist(); return status;
      }
      if (["paused","stopped","failed"].includes(status.status)) {
        await projectUploadMutation(sessionId,()=>control(route("resume"),{method:"POST",body:{}},1));
        status = await control(route("status"));
      }
      if (["completed","queued","processing","receiving"].includes(status.status)) { receipt.status=status.status;persist();return status; }
      if (status.status !== "uploading" || Number(status.fileSize) !== Number(file.size) || !String(status.filename || "").toLowerCase().endsWith(`.${ext}`)) throw new Error("原会话与文件不一致或素材已删除，请核查后重新选择文件");
      init = status;
    } else {
      onProgress?.({phase:type === "image" ? "照片指纹核对" : "初始化", percent:null, uploadedBytes:0,totalBytes:file.size});
      let fingerprint = "";
      if (type === "image") {
        try { fingerprint = await projectPhotoFingerprint(file,controller.signal); }
        catch(error) { if(controller.signal.aborted)throw error; /* Server validates all new bytes. */ }
      }
      init = await control(`${base}/init`, {method:"POST",body:{type,ext,title:name,size:file.size,clientUploadId:receipt.clientUploadId,...(fingerprint ? {fingerprint} : {})}});
      sessionId = init.sessionId;
      receipt.sessionId=sessionId;receipt.status=init.status;persist();
      if (["completed","queued","processing","receiving"].includes(init.status)) return init;
    }
    if (!sessionId || !(init.partSize > 0) || !(init.partCount > 0)) throw new Error("分片上传初始化失败");
    projectUploadControllers.set(sessionId,controller);
    if (state.projectUploadTransfer?.projectId === projectId) state.projectUploadTransfer.sessionId = sessionId;
    if (!state.projectUploadSessions.some(item=>item.sessionId===sessionId)) state.projectUploadSessions.unshift({sessionId,type,title:name,status:"uploading"});
    syncProjectUploadPanel(projectId);
    const completed = new Set((init.completedParts || []).map(Number));
    const inflight = new Map();
    const partBytes = number => Math.max(0,Math.min(file.size, number*init.partSize)-(number-1)*init.partSize);
    let previousBytes = 0, previousAt = Date.now(), speed = 0;
    const progress = (phase = "上传", retry = 0) => {
      const bytes = Math.min(file.size,[...completed].reduce((n,part)=>n+partBytes(part),0)+[...inflight.values()].reduce((a,b)=>a+b,0));
      const elapsed = Date.now()-previousAt;
      if(elapsed>0) {speed=Math.max(0,(bytes-previousBytes)*1000/elapsed);previousAt=Date.now();previousBytes=bytes;}
      onProgress?.({uploadedBytes:bytes,totalBytes:file.size,percent:Math.floor(bytes/file.size*100),speed,phase,retry});
    };
    const persistParts = () => {receipt.completedParts=[...completed].sort((a,b)=>a-b);persist();};
    persistParts();progress();
    const pending = Array.from({length:init.partCount},(_,i)=>i+1).filter(n=>!completed.has(n));
    let cursor=0, failure, authoritativeResult;
    const worker = async () => {
      while(cursor<pending.length && !failure && !authoritativeResult) {
        const part = pending[cursor++];
        for(let attempt=1;attempt<=PROJECT_VIDEO_PART_RETRIES;attempt++) {
          try {
            if(controller.signal.aborted)throw projectUploadPausedError();
            inflight.set(part,0);progress("上传",attempt-1);
            const signed=await control(route(`part-url?partNumber=${part}`));
            await projectUploadXHR(signed.url,{body:file.slice((part-1)*init.partSize,Math.min(file.size,part*init.partSize)),signal:controller.signal,headers:{"Content-Type":file.type || "application/octet-stream"},onProgress:bytes=>{inflight.set(part,bytes);progress("上传",attempt-1);}});
            inflight.delete(part);completed.add(part);persistParts();progress();break;
          } catch(error) {
            inflight.delete(part);progress("等待重试",attempt);
            if (!controller.signal.aborted && (projectUploadRetryable(error) || error.status===409)) {
              try {
                const status=await control(route("status"),{},1);
                if(["completed","queued","processing","receiving"].includes(status.status)) {authoritativeResult=status;return;}
                if(status.status==="uploading" && (status.completedParts || []).includes(part)) {completed.add(part);persistParts();break;}
              } catch {} // An unavailable receipt is not proof of acceptance.
            }
            if(controller.signal.aborted || attempt===PROJECT_VIDEO_PART_RETRIES || !projectUploadRetryable(error)) {failure ||= error;throw error;}
          }
        }
      }
    };
    // All workers settle before releasing this file's controller or batch slot.
    const results=await Promise.allSettled(Array.from({length:Math.min(PROJECT_VIDEO_UPLOAD_WORKERS,Math.max(1,pending.length))},()=>worker().catch(error=>{failure ||= error;controller.abort();throw error;})));
    if(authoritativeResult) {receipt.status=authoritativeResult.status;persist();return authoritativeResult;}
    if(failure)throw failure;
    if(results.some(x=>x.status==='rejected') || controller.signal.aborted)throw projectUploadPausedError();
    progress("等待合并 / 后台接收");
    let result;
    for(let attempt=1;attempt<=3;attempt++) {
      try {result=await control(route("complete?delivery=1"),{method:"POST",body:{}},1);break;}
      catch(error) {
        if(!projectUploadRetryable(error))throw error;
        const status=await control(route("status"));
        if(["completed","queued","processing","receiving"].includes(status.status)){result=status;break;}
        if(attempt===3)throw error;
        // An uploading receipt permits a bounded repeat of the merge request.
      }
    }
    receipt.status=result.status;persist();return result;
  } catch(error) {
    // Only an explicit authenticated verdict permits replacing the old identity.
    // Reselection supplies real bytes again; never recover from a stored URL.
    if(["UPLOAD_RESULT_REMOVED","UPLOAD_SESSION_TERMINAL","UPLOAD_SESSION_EXPIRED"].includes(error.code) && allowRemovedReset && (saved.sessionId || saved.clientUploadId) && !controller.signal.aborted) {
      clearProjectUploadState(storageKey);
      return await uploadProjectVideoMultipart(projectId,file,onProgress,controller,false);
    }
    throw error;
  } finally {
    projectUploadControllers.delete(storageKey);
    if(sessionId)projectUploadControllers.delete(sessionId);
  }
}

async function uploadProjectMediaFile(projectId, file, onProgress, controller = new AbortController()) {
  const type=projectMediaFileType(file);
  if(!type)throw new Error("活动相册仅支持图片和视频");
  if(file.size<=0)throw new Error("文件为空");
  if(type === "video" && file.size>2*1024*1024*1024)throw new Error("视频原片单个不能超过2GB，请先分段");
  if(type === "image" && file.size>50*1024*1024)throw new Error("照片单个不能超过50MiB");
  const name=String(file.name || "file"),ext=name.split(".").pop().toLowerCase();
  if(type === "image" && ext === "svg") {
    const headers={"Content-Type":file.type || "image/svg+xml"};
    if(state.sessionToken)headers.Authorization=`Bearer ${state.sessionToken}`;
    const started=Date.now();
    return projectUploadXHR(apiUrl(`/api/my/activity-projects/${encodeURIComponent(projectId)}/media?${new URLSearchParams({type,ext,title:name})}`),{method:"POST",body:file,headers,signal:controller.signal,json:true,onProgress:bytes=>onProgress?.({uploadedBytes:bytes,totalBytes:file.size,percent:Math.floor(bytes/file.size*100),phase:"上传",speed:bytes*1000/Math.max(1,Date.now()-started)})});
  }
  return uploadProjectVideoMultipart(projectId,file,onProgress,controller);
}

function projectUploadBatchKey(projectId) {
  return `silver_project_upload_batch:${state.user?.id || "current"}:${projectId}`;
}

function persistProjectUploadBatch() {
  const batch = state.projectUploadBatch;
  if (batch) writeProjectUploadState(projectUploadBatchKey(batch.projectId),batch);
}

async function refreshProjectAlbumMedia(projectId) {
  invalidatePhotoBrowsing();
  state.projectAlbumRefreshPending ||= {};
  state.projectAlbumRefreshPending[projectId]=true;
  const data = await projectUploadControl(`/api/my/activity-projects/${encodeURIComponent(projectId)}`);
  if(state.projectView !== "manager" || state.currentProject?.id !== projectId)return;
  state.currentProject = data.project;
  const groups = projectMediaGroups(data.project);
  for (const tab of ["images","videos"]) {
    const count = document.querySelector(`[data-project-manager-tab="${tab}"] strong`);
    if(count)count.textContent=String(groups[tab].length);
  }
  const stats=document.querySelector(".project-manager-stats");
  if(stats)stats.innerHTML=`<strong>${(data.project.media || []).length}</strong><span>个素材</span><strong>${groups.images.length}</strong><span>张图片</span><strong>${groups.videos.length}</strong><span>个视频</span>${data.project.canManage ? `<strong>${projectAuditTotal(data.project,"view")}</strong><span>次查看</span><strong>${projectAuditTotal(data.project,"download")}</strong><span>次下载</span>` : ""}`;
  const grid=document.querySelector(".project-media-grid");
  if(grid) {
    const type=state.projectMediaTab === "videos" ? "video" : "image";
    const media=(data.project.media || []).map((item,index)=>({...item,index})).filter(item=>item.type===type);
    grid.innerHTML=media.length ? media.map(item=>projectMediaCardHtml(data.project,item,true,data.project.canManage)).join("") : '<div class="project-empty-state">该分类还没有素材。</div>';
    bindProjectManagerMediaActions(data.project,grid);
  }
  delete state.projectAlbumRefreshPending[projectId];
  if(state.projectUploadBatch?.projectId===projectId) {
    for(const item of state.projectUploadBatch.items) if(item.albumRefreshPending) {delete item.albumRefreshPending;delete item.message;}
    persistProjectUploadBatch();syncProjectUploadProgress(projectId);
  }
}

function bindProjectManagerMediaActions(project, root = document) {
  root.querySelectorAll("[data-project-open-media]").forEach(button=>button.addEventListener("click",()=>navigateProjectPreview(state.currentProject,Number(button.dataset.projectOpenMedia),true)));
  root.querySelectorAll("[data-project-delete-media]").forEach(button=>button.addEventListener("click",async()=>{
    if(!confirm("确定删除这个素材吗？TOS 文件会保留，但相册中不再展示。"))return;
    try {await api(`/api/my/activity-projects/${encodeURIComponent(project.id)}/media/${button.dataset.projectDeleteMedia}`,{method:"DELETE"});await refreshProjectAlbumMedia(project.id);}catch(error){alert(error.message);}
  }));
  bindPhotoImages(project);
  bindProjectVideoThumbs();bindProjectDownloadEvents(project,root);bindProjectShareEvents(root);
}

function stopProjectUploadFile(projectId, action = "pause") {
  const transfer=state.projectUploadTransfer;
  if(transfer?.projectId!==projectId)return;
  transfer.stopAction=action;
  // The file controller exists before hashing/init and before a session ID.
  projectUploadControllers.get(transfer.controllerKey)?.abort();
  if(transfer.sessionId) {
    projectUploadMutation(transfer.sessionId,()=>projectUploadControl(`/api/my/activity-projects/${encodeURIComponent(projectId)}/media/upload-session/${encodeURIComponent(transfer.sessionId)}/pause`,{method:"POST",body:{}},1)).catch(error=>{
      state.projectUploadTaskMessages[transfer.sessionId]=error.message;syncProjectUploadPanel(projectId);
    });
  }
}

async function runProjectUploadBatch(projectId, files) {
  if(state.projectUploading || !files.length)return;
  state.projectUploading=true;
  state.projectUploadBatchNotice=null;
  const batch={projectId,createdAt:Date.now(),items:files.map((file,index)=>({index,name:file.name,size:file.size,lastModified:file.lastModified || 0,type:projectMediaFileType(file),status:"pending"}))};
  state.projectUploadBatch=batch;persistProjectUploadBatch();syncProjectUploadControls();
  try {
    for(const [index,file] of files.entries()) {
      const item=batch.items[index],controller=new AbortController(),controllerKey=`batch:${projectId}:${index}`;
      projectUploadControllers.set(controllerKey,controller);
      const transfer={projectId,name:file.name,type:item.type,index:index+1,total:files.length,percent:null,sessionId:null,controllerKey,phase:"准备",uploadedBytes:0,totalBytes:file.size};
      state.projectUploadTransfer=transfer;item.status="uploading";persistProjectUploadBatch();syncProjectUploadProgress(projectId);
      try {
        const data=await uploadProjectMediaFile(projectId,file,progress=>{
          Object.assign(transfer,progress);syncProjectUploadProgress(projectId);
        },controller);
        const outcome=projectUploadOutcome(data,item.type);
        item.status=outcome;item.sessionId=data.sessionId || transfer.sessionId;
        const session=state.projectUploadSessions.find(task=>task.sessionId===item.sessionId);
        if(session)Object.assign(session,{status:data.status,progress:data.progress,duplicate:data.duplicate});
        if(outcome==="processing" && item.sessionId && !state.projectUploadSessions.some(task=>task.sessionId===item.sessionId))state.projectUploadSessions.unshift({sessionId:item.sessionId,type:item.type,title:file.name,status:data.status});
        if(outcome==="published" || outcome==="duplicate") {
          try {await refreshProjectAlbumMedia(projectId);}catch(error){item.albumRefreshPending=true;item.message=`结果已确认；相册数量待刷新：${error.message}`;state.projectUploadSessionsError=error.message || "相册数量待刷新";}
        }
      } catch(error) {
        item.sessionId ||= transfer.sessionId;
        item.status=error.code === "UPLOAD_PAUSED" ? transfer.stopAction === "skip" ? "skipped" : "paused" : "failed";
        item.message=error.message || "暂未完成，请重新选择同一原文件继续";
      } finally {
        projectUploadControllers.delete(controllerKey);persistProjectUploadBatch();
        syncProjectUploadProgress(projectId);syncProjectUploadPanel(projectId);
      }
    }
  } finally {
    state.projectUploading=false;state.projectUploadTransfer=null;
    const count=status=>batch.items.filter(item=>item.status===status).length;
    state.projectUploadBatchNotice={projectId,text:`本批 ${count("published")} 项已进入相册，${count("duplicate")} 项重复合并，${count("processing")} 项交给后台处理，${count("failed")} 项失败，${count("paused")} 项停止，${count("skipped")} 项跳过。`,details:batch.items.filter(item=>["failed","paused","skipped"].includes(item.status)).map(item=>`${item.name}：${item.message || "请重新选择同一原文件继续"}`)};
    persistProjectUploadBatch();syncProjectUploadControls();syncProjectUploadProgress(projectId);syncProjectUploadPanel(projectId);
  }
}


// Browsing resources never change the original media URL used for downloads.
function photoSource(media, tier = "thumbnail", original = false) {
  if (!media?.url) return "";
  if (original) return media.url;
  const field = tier === "thumbnail" ? "thumbnailUrl" : "previewUrl";
  if (media[field]) return media[field];
  if (media.imageViewState === "pending" || media.imageViewState === "unavailable") return "";
  let url;
  try { url = new URL(media.url); } catch { return media.url; }
  const controlled = url.protocol === "https:" && url.hostname === "proj2.likeduoduiyi.cn"
    && /^\/(silver-project-images|silver-images)\//.test(url.pathname)
    && !url.search && !url.hash;
  // Animation status of legacy WebP is unknown; preserve it like GIF/SVG.
  if (!controlled || !/\.(jpe?g|png)$/i.test(url.pathname)) return media.url;
  if (media.imageViewState === "pending" || media.imageViewState === "unavailable") return "";
  if (!(Number(media.size) > 0 && Number(media.size) <= 20 * 1024 * 1024)) return "";
  const edge = tier === "thumbnail" ? 640 : 1600;
  return `${media.url}?x-tos-process=image/auto-orient,1/resize,m_lfit,w_${edge},h_${edge},limit_1/quality,q_82`;
}

function photoImageHtml(media, tier, alt, className = "", lazy = tier === "thumbnail") {
  const original = tier === "preview" && photoBrowsing().originalUrl === media.url;
  const src = photoSource(media, tier, original);
  return src ? `<img class="${className}" data-photo-image data-photo-original="${esc(media.url)}" data-photo-tier="${tier}" src="${esc(src)}" alt="${esc(alt)}" decoding="async" ${lazy ? 'loading="lazy"' : 'fetchpriority="high"'}>`
    : `<div class="photo-view-placeholder" role="status">${media.imageViewState === "pending" ? "浏览图准备中，可查看原图" : "浏览图暂不可用，可查看原图"}</div>`;
}

function photoCoverHtml(project, alt = project.title) {
  const media = (project.media || []).find(m => m.type === "image" && m.url === project.cover);
  return photoImageHtml(media || {url:project.cover, type:"image"}, "thumbnail", alt);
}

function photoBrowsing() {
  const actor = `${state.user?.id || "anonymous"}:${state.sessionToken || ""}`;
  if (!state.photoBrowsing) state.photoBrowsing = { actor, generation:0, snapshot:null, nodes:[], prefetch:null };
  const browsing = state.photoBrowsing;
  if (browsing.actor !== actor) {
    clearPhotoView(); browsing.actor = actor; browsing.snapshot = null; browsing.generation++;
  }
  return browsing;
}

function clearPhotoView() {
  const browsing = state.photoBrowsing;
  if (!browsing) return;
  clearTimeout(browsing.poll); clearTimeout(browsing.expiry);
  browsing.caseEpoch = (browsing.caseEpoch || 0) + 1;
  browsing.poll = null; browsing.expiry = null;
  for (const node of browsing.nodes || []) { node.onload = null; node.onerror = null; node.removeAttribute?.("src"); }
  browsing.nodes = [];
  if (browsing.prefetch) {
    browsing.prefetch.onload = null; browsing.prefetch.onerror = null; browsing.prefetch.src = "";
    browsing.prefetch = null;
  }
}

function invalidatePhotoBrowsing() {
  const browsing = photoBrowsing();
  clearPhotoView(); browsing.snapshot = null; browsing.generation++; browsing.originalUrl = null;browsing.casePendingId = null;
}

function rememberPhotoProject(project, manager, requestedAt = Date.now()) {
  const browsing = photoBrowsing();
  browsing.snapshot = {project, manager, expires:requestedAt + 15000, actor:browsing.actor};
}

function photoOriginalButton(media) {
  if (media?.type !== "image") return "";
  return `<button class="btn secondary small" type="button" data-photo-original-toggle>${photoBrowsing().originalUrl === media.url ? "返回清晰预览" : "查看原图"}</button>`;
}

function bindPhotoImages(project, index = null, manager = false) {
  const browsing = photoBrowsing();
  for (const node of document.querySelectorAll("[data-photo-image]")) {
    const media = (project.media || []).find(m => m.url === node.dataset.photoOriginal) || project.media?.[index];
    if (!media) continue;
    let failed = false;
    node.onerror = () => {
      const fallback = photoSource(media, node.dataset.photoTier === "thumbnail" ? "preview" : "thumbnail");
      if (!failed && fallback && fallback !== media.url && fallback !== node.src) { failed = true; node.src = fallback; }
      else { node.onerror = null; node.onload = null; node.removeAttribute?.("src"); node.alt = "浏览图加载失败，请点查看原图或下载原图"; }
    };
    if (index !== null) {
      browsing.nodes.push(node);
      node.onload = () => {
        if (!browsing.nodes.includes(node) || browsing.prefetch || browsing.originalUrl || state.projectView !== "preview"
          || (browsing.snapshot && Date.now() >= browsing.snapshot.expires)) return;
        const connection = navigator.connection;
        if (connection?.saveData || /^(slow-)?2g$/.test(connection?.effectiveType || "")) return;
        const next = project.media?.[index + 1];
        if (next?.type !== "image") return;
        const src = photoSource(next, "preview");
        if (!src || src === next.url) return;
        const image = new Image(); browsing.prefetch = image;
        image.decoding = "async"; image.fetchPriority = "low"; image.src = src;
      };
      if (node.complete && node.naturalWidth) node.onload();
    }
  }
  if (index === null) {
    const lightboxIndex = state.projectLightboxIndex;
    const media = lightboxIndex === null ? null : project.media?.[lightboxIndex];
    if (media?.type === "image") document.querySelector("[data-photo-original-toggle]")?.addEventListener("click", () => {
      browsing.originalUrl = browsing.originalUrl === media.url ? null : media.url;
      state.projectView === "manager" ? renderProjectManager(project) : renderProjectAlbum(project);
    });
    return;
  }
  const media = project.media[index];
  if (media.type !== "image") return;
  document.querySelector("[data-photo-original-toggle]")?.addEventListener("click", () => {
    browsing.originalUrl = browsing.originalUrl === media.url ? null : media.url;
    void loadProjectPreview(project.id, index, manager, {session:true, expectedUrl:media.url});
  });
  const snapshot = browsing.snapshot;
  const generation = browsing.generation, actor = browsing.actor;
  const isCurrent = () => state.projectView === "preview" && browsing.generation === generation
    && photoBrowsing().actor === actor && state.currentProject?.id === project.id && state.currentProject?.media?.[state.projectPreviewIndex]?.url === media.url;
  if (snapshot) browsing.expiry = setTimeout(() => {
    if (!isCurrent()) return;
    void loadProjectPreview(project.id, index, manager, {session:true, expectedUrl:media.url, force:true});
  }, Math.max(0, snapshot.expires - Date.now()));
  if (media.imageViewState !== "pending" || browsing.originalUrl) return;
  if (browsing.pendingUrl !== media.url) { browsing.pendingUrl = media.url; browsing.pendingSince = Date.now(); }
  if (Date.now() - browsing.pendingSince >= 30000) return;
  browsing.poll = setTimeout(() => {
    if (!isCurrent()) return;
    void loadProjectPreview(project.id, index, manager, {session:true, expectedUrl:media.url, force:true});
  }, 2000);
}

function revalidatePhotoView() {
  if (state.caseView && state.activeCaseId) {
    invalidatePhotoBrowsing();renderCasePage(state.activeCaseId);return;
  }
  const project = state.currentProject;
  const index = state.projectPreviewIndex;
  const view = state.projectView;
  const preview = view === "preview";
  const expectedUrl = project?.media?.[index]?.url;
  const manager = state.projectPreviewMode;
  invalidatePhotoBrowsing();
  if (preview && expectedUrl) void loadProjectPreview(project.id, index, manager, {expectedUrl});
  else if (view === "album" && project) void loadPublicProject(project.id);
  else if (view === "manager" && project) void refreshProjectAlbumMedia(project.id).catch(() => {});
}

function projectShareButton(project, mediaIndex, className = "btn secondary small") {
  if (project.status !== "published" || project.shareEnabled === false) return "";
  return `<button class="${className}" type="button" data-project-share="${esc(project.id)}" ${mediaIndex === undefined ? "" : `data-project-media-share="${mediaIndex}"`}>📤 分享</button>`;
}

function projectDownloadButton(project, index) {
  if (project.status !== "published" || project.shareEnabled === false) return "";
  const type = project.media[index]?.type;
  if (type === "video" && isWeChatBrowser() && isMobileProjectDownload() && !isIOSProjectDownload()) {
    return "";
  }
  if (type === "video" && isIOSProjectDownload()) {
    return `<button class="btn small" type="button" data-project-save-video="${index}">${isWeChatBrowser() ? "复制视频下载链接" : "下载视频"}</button>`;
  }
  const name = projectMediaDisplayName(project.media[index], index);
  return `<button class="btn small" type="button" data-project-download="${index}" title="下载${esc(name)}">${type === "image" ? "下载原图" : `下载${projectMediaLabel(type)}`}</button>`;
}

function projectMobileMediaTip(project, index) {
  const type = project.media[index]?.type;
  if (!isMobileProjectDownload() || !["image", "video"].includes(type)) return "";
  const target = type === "image"
    ? "长按保存的是当前浏览图；原图请点“下载原图”或“查看原图”"
    : isIOSProjectDownload() && isWeChatBrowser()
      ? "点“复制视频下载链接”，用 Safari 打开并下载"
      : isIOSProjectDownload()
        ? "点“下载视频”；若未开始下载，长按链接选“下载链接文件”"
        : "点视频右下角⋮，选择下载";
  return `<p class="project-mobile-media-tip">特别提醒：${target}</p>`;
}

function isMobileProjectDownload() {
  return /Android|HarmonyOS|Adr|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "")
    || Boolean(window.matchMedia?.("(max-width: 760px)").matches);
}

function projectVideoPosterSources(media) {
  if (!media || media.type !== "video") return { poster: "", fallbackPoster: "" };
  const imageBase = "https://proj2.likeduoduiyi.cn/silver-project-images/";
  const videoBase = "https://proj2.likeduoduiyi.cn/silver-project-videos/";
  const fallbackPoster = String(media.poster || "").startsWith(imageBase) && !/[\s#]/.test(media.poster) ? media.poster : "";
  const source = String(media.url || "");
  const poster = source.startsWith(videoBase) && /\.mp4$/i.test(source) && !/[\s?#]/.test(source)
    ? `${source}?x-tos-process=video/snapshot,t_1000,w_640,f_jpg` : fallbackPoster;
  return { poster, fallbackPoster: poster !== fallbackPoster ? fallbackPoster : "" };
}

function projectVideoPosterHtml(media, name) {
  const { poster, fallbackPoster } = projectVideoPosterSources(media);
  return poster ? `<img src="${esc(poster)}" alt="${esc(name)}视频画面" loading="lazy" data-project-video-poster data-poster-fallback="${esc(fallbackPoster)}">` : "";
}

function bindProjectVideoThumbs() {
  document.querySelectorAll("img[data-project-video-poster]").forEach(image => {
    const fallback = () => {
      const url = image.dataset.posterFallback;
      image.dataset.posterFallback = "";
      if (url && image.src !== url) image.src = url;
      else image.remove();
    };
    image.addEventListener("error", fallback);
    if (image.complete && image.naturalWidth === 0) fallback();
  });
  document.querySelectorAll("video[data-project-video-thumb]").forEach(video => {
    const seekToThumb = () => {
      if (video.dataset.thumbReady === "1" || !Number.isFinite(video.duration) || video.duration <= 0) return;
      try {
        video.currentTime = Math.min(0.5, Math.max(0, video.duration - 0.05));
        video.dataset.thumbReady = "1";
      } catch {}
    };
    video.addEventListener("loadedmetadata", seekToThumb, { once: true });
    if (video.readyState >= 1) seekToThumb();
  });
}

function triggerProjectDownload(url, filename = "活动素材", type = "") {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noreferrer";
  // 移动端新窗口容易被微信/系统浏览器当作媒体预览，直接在当前上下文访问
  // 带 attachment 的 TOS 地址，交给浏览器自己的下载流程处理。
  link.target = isMobileProjectDownload() && type !== "video" ? "_self" : "_blank";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function projectVideoDownloadHref(project, index) {
  return apiUrl(`/api/public/activity-projects/${encodeURIComponent(project.id)}/download-file?i=${index}`);
}

function showIOSProjectVideoSaveHelp(project, index, { copied = false, copyFailed = false } = {}) {
  document.querySelector("[data-project-video-save-help]")?.remove();
  const wechat = isWeChatBrowser();
  const downloadUrl = projectVideoDownloadHref(project, index);
  const modal = document.createElement("div");
  modal.className = "share-fallback-mask";
  modal.dataset.projectVideoSaveHelp = "1";
  const title = projectMediaDisplayName(project.media[index], index);
  modal.innerHTML = `
    <section class="share-fallback project-video-save-help" role="dialog" aria-modal="true" aria-labelledby="projectVideoSaveTitle">
      <button class="share-fallback-close" type="button" data-video-save-close aria-label="关闭">×</button>
      <div class="eyebrow"><span class="eyebrow-dot"></span>活动相册 · 视频保存</div>
      <h2 id="projectVideoSaveTitle">${esc(title)}</h2>
      ${wechat ? `
        <p>${copied ? "已复制这个视频的下载入口。" : "微信未能自动复制下载入口。"}打开 iPhone 的 Safari，长按地址栏选择“粘贴并前往”。无需重新查找视频或登录。</p>
        <p>视频将下载到“文件”App → “浏览” → “下载”，不会自动进入“照片”。</p>
        <button class="btn project-video-save-action" type="button" data-video-save-copy>重新复制视频下载链接</button>
        ${copyFailed ? `<div class="share-fallback-link-row"><input class="input" type="text" readonly value="${esc(downloadUrl)}" aria-label="视频下载入口，长按复制"></div>` : ""}
      ` : `
        <p>在 Safari 点下方按钮开始下载；若没有开始，长按按钮并选择“下载链接文件”。完成后到“文件”App → “浏览” → “下载”查找。</p>
        <a class="btn project-video-save-action" href="${esc(downloadUrl)}" rel="noreferrer">下载到文件</a>
      `}
      <div class="share-fallback-actions"><button class="btn secondary small" type="button" data-video-save-close>返回视频</button></div>
    </section>`;
  document.body.appendChild(modal);
  const close = () => modal.remove();
  modal.querySelectorAll("[data-video-save-close]").forEach(button => button.addEventListener("click", close));
  modal.addEventListener("click", event => { if (event.target === modal) close(); });
  modal.querySelector("[data-video-save-copy]")?.addEventListener("click", async event => {
    const button = event.currentTarget;
    try {
      await copyShareLink(downloadUrl);
      button.textContent = "✓ 视频下载链接已复制";
    } catch {
      button.textContent = "复制失败，请长按下方链接复制";
      if (!modal.querySelector(".share-fallback-link-row")) {
        button.insertAdjacentHTML("afterend", `<div class="share-fallback-link-row"><input class="input" type="text" readonly value="${esc(downloadUrl)}" aria-label="视频下载入口，长按复制"></div>`);
      }
    }
  });
}

function bindProjectDownloadEvents(project, root = document) {
  root.querySelectorAll("[data-project-save-video]").forEach(btn => { if(btn.dataset.downloadBound)return;btn.dataset.downloadBound="1";btn.addEventListener("click", async () => {
    const index = Number(btn.dataset.projectSaveVideo);
    if (isWeChatBrowser()) {
      try {
        await copyShareLink(projectVideoDownloadHref(project, index));
        return showIOSProjectVideoSaveHelp(project, index, { copied: true });
      } catch {
        return showIOSProjectVideoSaveHelp(project, index, { copyFailed: true });
      }
    }
    showIOSProjectVideoSaveHelp(project, index);
  }); });
  root.querySelectorAll("[data-project-download]").forEach(btn => { if(btn.dataset.downloadBound)return;btn.dataset.downloadBound="1";btn.addEventListener("click", async () => {
    try {
      const index = Number(btn.dataset.projectDownload);
      const data = await api(`/api/public/activity-projects/${encodeURIComponent(project.id)}/download?i=${index}&expectedUrl=${encodeURIComponent(project.media[index]?.url || "")}`);
      if (data.url) triggerProjectDownload(data.url, data.filename || `activity-${project.id}-${index}`, project.media[index]?.type);
    } catch (err) { alert(err.message); }
  }); });
}

function projectMediaCardHtml(project, m, manager = false, canDelete = manager) {
  if (!["image", "video"].includes(m.type)) return "";
  const mediaName = projectMediaDisplayName(m, m.index);
  if (!manager) {
    const poster = projectVideoPosterHtml(m, mediaName);
    const visual = m.type === "image"
      ? photoImageHtml(m, "thumbnail", project.title)
      : m.type === "video"
      ? `${poster || `<video src="${esc(m.url)}#t=0.5" data-project-video-thumb muted playsinline preload="metadata"></video>`}<span class="project-gallery-play">▶</span>`
      : "";
    return `<button class="project-gallery-tile" type="button" data-project-open-media="${m.index}" aria-label="打开${projectMediaLabel(m.type)}：${esc(mediaName)}">
      ${visual}<span class="project-gallery-name" title="${esc(mediaName)}">${esc(mediaName)}</span><span class="project-gallery-badge">${projectMediaLabel(m.type)}</span>
    </button>`;
  }
  const selected = state.selectedProjectMediaIndex === m.index ? "share-target" : "";
  const visual = m.type === "image"
    ? photoImageHtml(m, "thumbnail", project.title)
    : m.type === "video"
    ? `<button class="project-media-video-preview" type="button" data-project-open-media="${m.index}" aria-label="打开视频 ${m.index + 1}">${projectVideoPosterHtml(m, mediaName) || `<video src="${esc(m.url)}#t=0.5" data-project-video-thumb muted playsinline preload="metadata"></video>`}<span class="project-gallery-play">▶</span></button>`
    : "";
  return `<article class="project-media-card ${selected}" data-project-media-index="${m.index}">
    <div class="project-media-visual">${visual}</div>
    <div class="project-media-info">
      <div class="project-media-head"><strong>${esc(projectMediaLabel(m.type))}</strong><span>#${m.index + 1}</span></div>
      <p class="project-media-filename" title="${esc(mediaName)}">${esc(mediaName)}</p>
      ${m.caption ? `<p class="project-media-caption">备注：${esc(m.caption)}</p>` : ""}
      ${canDelete ? `<div class="project-media-audit-counts"><span>查看 ${projectMediaAuditCount(project, m.index, "view")}</span><span>下载 ${projectMediaAuditCount(project, m.index, "download")}</span></div>` : ""}
      <div class="project-media-actions">
        ${projectShareButton(project, m.index)}
        ${projectDownloadButton(project, m.index)}
        ${canDelete ? `<button class="btn ghost small danger" type="button" data-project-delete-media="${m.index}">删除</button>` : ""}
      </div>
    </div>
  </article>`;
}

function projectLightboxHtml(project) {
  const index = state.projectLightboxIndex === null || state.projectLightboxIndex === undefined || state.projectLightboxIndex === ""
    ? -1
    : Number(state.projectLightboxIndex);
  const media = Array.isArray(project.media) ? project.media : [];
  if (!Number.isInteger(index) || index < 0 || index >= media.length) return "";
  const m = media[index];
  const mediaName = projectMediaDisplayName(m, index);
  const body = m.type === "image"
    ? photoImageHtml(m, "preview", m.title || project.title, "project-lightbox-image")
    : m.type === "video"
    ? `<video class="project-lightbox-video" src="${esc(m.url)}"${m.poster ? ` poster="${esc(m.poster)}"` : ""} controls playsinline preload="metadata"></video>`
    : `<div class="project-lightbox-document"><strong>文档素材</strong><span>${esc(m.title || "活动交付文档")}</span><a class="btn small" href="${esc(m.url)}" target="_blank" rel="noreferrer">打开文档</a></div>`;
  return `<div class="project-lightbox" role="dialog" aria-modal="true" aria-label="查看活动素材">
    <button class="project-lightbox-close" type="button" data-project-lightbox-close aria-label="关闭">×</button>
    ${index > 0 ? `<button class="project-lightbox-nav prev" type="button" data-project-lightbox-nav="${index - 1}" aria-label="上一个">‹</button>` : ""}
    <div class="project-lightbox-stage">${body}</div>
    ${index < media.length - 1 ? `<button class="project-lightbox-nav next" type="button" data-project-lightbox-nav="${index + 1}" aria-label="下一个">›</button>` : ""}
    <div class="project-lightbox-toolbar">
      <span>${index + 1} / ${media.length}</span>
      ${projectShareButton(project, index, "btn secondary small")}
      ${photoOriginalButton(m)}${projectDownloadButton(project, index)}
    </div>
    ${projectMobileMediaTip(project, index)}
    <p class="project-lightbox-caption"><strong>${esc(mediaName)}</strong>${m.caption ? `<span>备注：${esc(m.caption)}</span>` : ""}</p>
  </div>`;
}

function projectHeader(title, subtitle = "") {
  return `<header class="site-header">
    <a class="brand-mark" href="${homeHref()}"><div class="brand-icon"></div><span>开开华彩</span></a>
    <nav><a href="${homeHref()}">活动库</a><a href="?view=cases">精彩案例</a>${state.user ? `<a href="?view=projects">我的活动</a>` : ""}<div class="auth-actions">${authBar()}</div></nav>
    ${mobilePrimaryNav("projects")}
  </header>`;
}

function renderProjectLogin() {
  state.projectView = "hub";
  state.projectCreateOpen = false;
  state.currentActivity = null;
  app.className = "app-shell";
  app.innerHTML = `${projectHeader("活动交付相册")}
    <section class="project-login-empty"><div class="project-empty-icon">▣</div><h1>活动交付相册</h1><p>登录后创建活动相册，把照片和视频直接交付给客户。</p><button class="btn" type="button" data-open-login>登录后开始</button></section>${loginModal()}`;
  bindAuthEvents();
}

async function loadProjectsView() {
  invalidatePhotoBrowsing();
  state.projectView = "hub";
  state.caseView = false;
  state.currentActivity = null;
  if (!state.user) return renderProjectLogin();
  if (!state.activities.length) {
    try {
      const activities = await api("/api/public/activities");
      state.activities = activities.activities || [];
    } catch {}
  }
  try {
    const data = await api("/api/my/activity-projects");
    state.projects = data.projects || [];
    state.canCreateProjects = data.canCreate === true;
    renderProjectsView();
  } catch (err) {
    app.innerHTML = `<div class="error">${esc(err.message)}</div>`;
  }
}

function renderProjectsView() {
  state.projectView = "hub";
  state.currentActivity = null;
  state.projectMetaEditOpen = false;
  const projects = state.projects || [];
  const pendingCreate = state.pendingProjectFromActivity;
  if (pendingCreate && state.canCreateProjects) {
    state.projectCreateOpen = true;
    state.pendingProjectFromActivity = null;
  }
  const prefillActivityId = pendingCreate?.activityId || "";
  const prefillTitle = pendingCreate?.title || "";
  const prefillCity = pendingCreate?.city || "";
  const prefillDescription = pendingCreate?.description || "";
  app.className = `app-shell${isMobileProjectDownload() ? " project-mobile-mode" : ""}`;
  app.innerHTML = `${projectHeader("活动相册")}
    <section class="project-hub-head">
      <div><div class="eyebrow"><span class="eyebrow-dot"></span>活动交付工作台</div><h1>活动相册</h1><p>所有登录账号可查看；只有创建者和总部管理员能修改、上传或删除相册。</p></div>
      ${state.canCreateProjects ? `<button class="btn" id="openProjectCreateBtn" type="button">＋ 新建活动项目</button>` : ""}
    </section>
    <section class="project-list-section"><div class="section-label"><div class="label-bar"></div><div><h2>活动项目</h2><p>${projects.length ? `共 ${projects.length} 场活动` : "还没有活动项目"}</p></div></div>
      ${projects.length ? `<div class="project-list-grid">${projects.map(p => {
        const g = projectMediaGroups(p);
        return `<article class="project-list-card"><div class="project-list-cover">${p.cover ? photoCoverHtml(p) : `<div class="project-cover-empty">▣</div>`}<span>${p.status === "published" && p.shareEnabled ? "可分享" : "未开放分享"}</span></div><div class="project-list-body"><h3>${esc(p.title)}</h3><p>${esc([p.city, p.dateLabel].filter(Boolean).join(" · ") || "未填写时间地点")}${p.ownerName ? ` · 创建者：${esc(p.ownerName)}` : ""}</p><div class="project-list-stats">${g.images.length} 图片 · ${g.videos.length} 视频 · ${p.canManage ? "可管理" : "只读"}</div><div class="project-list-actions"><button class="btn small" type="button" data-project-open="${esc(p.id)}">${p.canManage ? "管理素材" : "查看相册"}</button>${p.status === "published" && p.shareEnabled ? `<a class="btn secondary small" href="${esc(projectShareHref(p.id))}" target="_blank" rel="noreferrer">打开客户相册</a>${projectShareButton(p)}` : ""}${p.canManage ? `<button class="btn ghost small danger" type="button" data-project-delete="${esc(p.id)}">删除相册</button>` : ""}</div></div></article>`;
      }).join("")}</div>` : `<div class="project-empty-state">${state.canCreateProjects ? "创建第一场活动，把微信群里的素材迁移到平台。" : "还没有可查看的活动相册。"}</div>`}
    </section>${state.canCreateProjects && state.projectCreateOpen ? `<div class="project-create-modal-mask" data-project-create-overlay><section class="project-create-modal" role="dialog" aria-modal="true" aria-labelledby="projectCreateTitle"><button class="project-create-close" type="button" data-close-project-create aria-label="关闭">×</button><div class="eyebrow"><span class="eyebrow-dot"></span>新建活动项目</div><h2 id="projectCreateTitle">创建活动相册</h2><p>先填写活动信息，创建后进入相册页面上传照片和视频。</p><form id="projectCreateForm" class="project-create-form"><label><span>活动名称</span><input class="input" name="title" required value="${esc(prefillTitle)}" placeholder="例如：8月9日山西社群旗袍美拍"></label><label><span>关联 SOP</span><select class="select" name="activityId"><option value="">暂不关联</option>${(state.activities || []).map(a => `<option value="${esc(a.id)}" ${a.id === prefillActivityId ? "selected" : ""}>${esc(a.title)}</option>`).join("")}</select></label><label><span>活动日期</span><input class="input" name="dateLabel" type="date"></label><label><span>城市/地区</span><input class="input" name="city" value="${esc(prefillCity)}" placeholder="例如：太原"></label><label class="project-create-wide"><span>给客户看的活动说明</span><textarea class="input" name="description" rows="3" placeholder="活动回顾、感谢语或交付提示">${esc(prefillDescription)}</textarea></label><div class="project-create-modal-actions"><button class="btn secondary" type="button" data-close-project-create>取消</button><button class="btn" type="submit">创建并进入上传</button></div></form></section></div>` : ""}${loginModal()}`;

  document.querySelector("#openProjectCreateBtn")?.addEventListener("click", () => { state.projectCreateOpen = true; renderProjectsView(); });
  document.querySelectorAll("[data-close-project-create]").forEach(btn => btn.addEventListener("click", () => { state.projectCreateOpen = false; renderProjectsView(); }));
  document.querySelector("[data-project-create-overlay]")?.addEventListener("click", e => { if (e.target.dataset.projectCreateOverlay !== undefined) { state.projectCreateOpen = false; renderProjectsView(); } });
  document.querySelector("#projectCreateForm")?.addEventListener("submit", async e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const btn = e.currentTarget.querySelector("button[type=submit]");
    btn.disabled = true; btn.textContent = "创建中…";
    try {
      const data = await api("/api/my/activity-projects", { method: "POST", body: { title: f.get("title"), activityId: f.get("activityId"), dateLabel: f.get("dateLabel"), city: f.get("city"), description: f.get("description") } });
      state.projectCreateOpen = false;
      history.pushState(null, "", `?view=project-manage&project=${encodeURIComponent(data.project.id)}`);
      await loadProjectManager(data.project.id);
    } catch (err) { alert(err.message); btn.disabled = false; btn.textContent = "创建并上传素材"; }
  });
  document.querySelectorAll("[data-project-open]").forEach(btn => btn.addEventListener("click", () => {
    state.projectCreateOpen = false;
    history.pushState(null, "", `?view=project-manage&project=${encodeURIComponent(btn.dataset.projectOpen)}`);
    loadProjectManager(btn.dataset.projectOpen);
  }));
  document.querySelectorAll("[data-project-delete]").forEach(btn => btn.addEventListener("click", async () => {
    if (!confirm("确定删除这个活动相册吗？分享链接将失效；云端历史文件暂不删除。")) return;
    try {
      await api(`/api/my/activity-projects/${encodeURIComponent(btn.dataset.projectDelete)}`, { method: "DELETE" });
      state.projects = state.projects.filter(project => project.id !== btn.dataset.projectDelete);
      renderProjectsView();
    } catch (err) { alert(err.message); }
  }));
  bindProjectShareEvents();
  bindAuthEvents();
}

function bindProjectShareEvents(root = document) {
  root.querySelectorAll("[data-project-share]").forEach(btn => { if(btn.dataset.shareBound)return;btn.dataset.shareBound="1";btn.addEventListener("click", e => {
    e.preventDefault(); e.stopPropagation();
    const index = btn.dataset.projectMediaShare;
    return shareLink({ url: projectShareHref(btn.dataset.projectShare, index === undefined ? undefined : Number(index)), title: "分享活动相册", text: "开开华彩活动交付相册", button: btn });
  }); });
}

async function loadProjectManager(id) {
  state.caseView = false;state.activeCaseId = "";
  invalidatePhotoBrowsing();
  const browsing = photoBrowsing(), generation = browsing.generation, actor = browsing.actor, requestedAt = Date.now();
  if (!state.user) return renderProjectLogin();
  if (!id) return loadProjectsView();
  try {
    const data = await projectUploadControl(`/api/my/activity-projects/${encodeURIComponent(id)}`);
    if (photoBrowsing().actor !== actor || browsing.generation !== generation) return;
    state.currentProject = data.project;
    state.projectView = "manager";
    if (!state.projectUploading && state.projectUploadBatch?.projectId !== id) {
      state.projectUploadBatch = readProjectUploadState(projectUploadBatchKey(id));
      for(const item of state.projectUploadBatch?.items || []) if(["pending","uploading"].includes(item.status)) {item.status="paused";item.message="页面已关闭，请重新选择同一原文件继续";}
    }
    state.projectUploadSessions = [];
    state.projectUploadSessionsError = "";
    if (data.project.canManage) {
      try {
        const uploads = await projectUploadControl(`/api/my/activity-projects/${encodeURIComponent(id)}/media/upload-sessions`);
        if (photoBrowsing().actor !== actor || browsing.generation !== generation) return;
        state.projectUploadSessions = uploads.sessions || [];
        state.projectUploadSessionsTotal = Number.isFinite(Number(uploads.total)) ? Number(uploads.total) : state.projectUploadSessions.filter(item=>item.status!=="completed").length;
        reconcileProjectUploadBatch(id);
      } catch (error) { state.projectUploadSessionsError = error.message || "读取失败"; }
    }
    if (photoBrowsing().actor !== actor || browsing.generation !== generation) return;
    rememberPhotoProject(state.currentProject, true, requestedAt);
    renderProjectManager(state.currentProject);
  } catch (err) {
    if (photoBrowsing().actor !== actor || browsing.generation !== generation) return;
    app.innerHTML = `<div class="error">${esc(err.message)}</div>`;
  }
}

function projectUploadSessionsHtml(projectId) {
  // Finished and dismissed records do not need attention. Keep technical details
  // available on request without interrupting the next upload or background job.
  const sessions = (state.projectUploadSessions || []).filter(item => !["completed", "aborted", "dismissed"].includes(item.status));
  const current=state.projectUploadTransfer?.sessionId;
  const pinned=sessions.filter(item=>item.sessionId===current || ["processing","receiving","stopping"].includes(item.status));
  const visible=new Set([...pinned,...sessions.slice(0,Math.max(0,50-pinned.length))].map(item=>item.sessionId));
  const ordered=[...sessions.filter(item=>visible.has(item.sessionId)),...sessions.filter(item=>!visible.has(item.sessionId))];
  const visibleCount=visible.size;
  if (!sessions.length && !state.projectUploadSessionsError) return "";
  const labels = {
    uploading: "正在上传 / 等待自动接续", receiving: "正在接收原片", queued: "排队等待转换",
    processing: "后台处理中", paused: "已停止，可继续", stopped: "已停止，可继续",
    failed: "等待续传", delivery_failed: "待处理，可重试", stopping: "正在停止"
  };
  return `<section class="project-processing-panel" aria-label="素材后台任务"><strong>素材后台任务 · ${Math.max(sessions.length,Number(state.projectUploadSessionsTotal) || 0)} 项</strong>
    <p class="project-processing-note">上传完成后由后台处理，通过校验并保存后进入相册。你可以离开页面，稍后回来查看。</p>
    ${state.projectUploadSessionsError ? `<details class="project-task-details"><summary>任务状态暂未更新，稍后自动重试</summary><small>${esc(state.projectUploadSessionsError)}</small></details>` : ""}
    ${ordered.map((item,index) => {
      const busy = Boolean(state.projectUploadTaskActions[item.sessionId]);
      const publishing = ["publishing", "saving", "publish"].includes(item.progress?.stage);
      const canPause = ["uploading", "receiving", "queued", "processing"].includes(item.status);
      const canResume = ["paused", "stopped", "failed", "delivery_failed"].includes(item.status);
      const message = state.projectUploadTaskMessages[item.sessionId] || "";
      const transfer = state.projectUploadTransfer;
      const isCurrentUpload = item.status === "uploading" && transfer?.projectId === projectId && transfer?.sessionId === item.sessionId;
      const imageLabel = item.type === "image" ? {uploading:"照片上传",receiving:"正在接收照片",queued:"等待照片校验 / 入库",processing:"照片校验 / 入库中"}[item.status] : "";
      const progress = isCurrentUpload ? { label: imageLabel || "原片上传", percent: transfer.percent }
        : item.type === "image" && item.status === "queued" ? {...item.progress,label:imageLabel} : item.progress;
      const statusLabel = progress?.label || imageLabel || labels[item.status] || "等待后台处理";
      return `${index===visibleCount ? `<details class="project-task-overflow"><summary>展开其余 ${sessions.length-visibleCount} 项任务</summary>` : ""}<div class="project-processing-row" data-project-session="${esc(item.sessionId)}">
        <div class="project-task-main"><span class="project-processing-name" title="${esc(item.title)}">${esc(item.title)}</span>
          <span class="project-processing-status">${esc(statusLabel)}</span>
          ${projectTaskProgressHtml(progress, ["uploading", "receiving", "queued", "processing", "stopping"].includes(item.status))}
        </div>
        <div class="project-task-actions">
          ${canPause ? `<button class="btn secondary small" type="button" data-project-task-action="pause" data-project-task-id="${esc(item.sessionId)}" ${busy || publishing ? "disabled" : ""}>停止</button>` : ""}
          ${canResume ? `<button class="btn secondary small" type="button" data-project-task-action="resume" data-project-task-id="${esc(item.sessionId)}" ${busy ? "disabled" : ""}>${item.status === "delivery_failed" ? "重新处理" : "继续"}</button>` : ""}
          <button class="btn secondary small danger" type="button" data-project-task-action="dismiss" data-project-task-id="${esc(item.sessionId)}" ${busy || publishing || item.status === "stopping" ? "disabled" : ""}>删除任务</button>
        </div>
        ${publishing ? `<p class="project-task-message">正在保存结果，请稍候，完成后会自动移出任务列表。</p>` : ""}
        ${message ? `<p class="project-task-message" role="status">${esc(message)}</p>` : ""}
        ${item.error ? `<details class="project-task-details"><summary>查看处理详情</summary><small>${esc(item.error)}</small></details>` : ""}
      </div>`;
    }).join("")}${sessions.length>visibleCount ? "</details>" : ""}
  </section>`;
}

function projectTaskProgressHtml(progress, showIndeterminate = true) {
  const raw = progress?.percent;
  const percent = typeof raw === "number" && Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : null;
  if (percent === null && !showIndeterminate) return "";
  const label = progress?.label || "后台处理";
  return `<div class="project-task-progress ${percent === null ? "is-indeterminate" : ""}"><progress max="100" ${percent === null ? "" : `value="${percent}"`} aria-label="${esc(label)}"></progress><span>${percent === null ? "进行中" : `${Math.floor(percent)}%`}</span></div>`;
}

function projectUploadProgressHtml(projectId) {
  const transfer=state.projectUploadTransfer,notice=state.projectUploadBatchNotice,batch=state.projectUploadBatch;
  const labels={pending:"待传",uploading:"上传中",processing:"已上传，后台处理中",published:"已入相册",duplicate:"重复合并",failed:"失败，可重试",paused:"已停止，重新选择原文件可继续",skipped:"已跳过"};
  const rows=batch?.projectId===projectId ? `<div class="project-batch-list" aria-label="本批文件清单">${batch.items.map(item=>`<div class="project-batch-row" data-batch-index="${item.index}"><span>${item.index+1}. ${esc(item.name)}</span><strong>${esc(labels[item.status] || item.status)}</strong>${item.message ? `<small>${esc(item.message)}</small>` : ""}</div>`).join("")}</div>` : "";
  const count=status=>(batch?.items || []).filter(item=>item.status===status).length;
  const summary=batch?.projectId===projectId ? `<p class="project-upload-notice" role="status">本批 ${count("published")} 项已进入相册，${count("duplicate")} 项重复合并，${count("processing")} 项交给后台处理，${count("failed")} 项失败，${count("paused")} 项停止，${count("skipped")} 项跳过；${count("pending")} 项待传。</p>` : notice?.projectId===projectId ? `<p class="project-upload-notice" role="status">${esc(notice.text)}</p>` : "";
  if(transfer?.projectId!==projectId)return summary+rows;
  const mib=value=>(Number(value || 0)/1048576).toFixed(2);
  return `<div class="project-transfer-card"><strong>${esc(transfer.name)}</strong><span>本批 ${transfer.index}/${transfer.total} · ${esc(transfer.phase || "上传")}</span>${projectTaskProgressHtml({label:"文件上传",percent:transfer.percent})}<small>${mib(transfer.uploadedBytes)} / ${mib(transfer.totalBytes)} MiB · ${Math.round(Number(transfer.speed || 0)/1024)} KiB/s · 重试 ${Number(transfer.retry || 0)}</small><small>上传到 100% 后，视频将自动进入后台转换；照片等待校验，确认发布后才进入相册。</small><div><button class="btn secondary small" type="button" data-project-file-stop="pause">停止本条</button><button class="btn secondary small" type="button" data-project-file-stop="skip">跳过本条，继续下一条</button></div></div>${summary}${rows}`;
}

function syncProjectUploadProgress(projectId) {
  if (state.projectView !== "manager" || state.currentProject?.id !== projectId) return;
  const progress = document.querySelector("#projectUploadProgress");
  if (progress) {
    progress.innerHTML = projectUploadProgressHtml(projectId);
    progress.querySelectorAll("[data-project-file-stop]").forEach(button=>button.addEventListener("click",()=>stopProjectUploadFile(projectId,button.dataset.projectFileStop)));
  }
  const transfer = state.projectUploadTransfer;
  if (transfer?.projectId !== projectId || !transfer.sessionId) return;
  const task = [...document.querySelectorAll("[data-project-session]")].find(row => row.dataset.projectSession === transfer.sessionId);
  const progressBar = task?.querySelector(".project-task-progress");
  if (progressBar) progressBar.outerHTML = projectTaskProgressHtml({ label: transfer.type === "image" ? "照片上传" : "原片上传", percent: transfer.percent });
}

function bindProjectUploadSessionActions(projectId) {
  document.querySelectorAll("[data-project-task-action]").forEach(button => button.addEventListener("click", async () => {
    const action = button.dataset.projectTaskAction;
    const sessionId = button.dataset.projectTaskId;
    if (!["pause", "resume", "dismiss"].includes(action) || !sessionId || state.projectUploadTaskActions[sessionId]) return;
    if (action === "dismiss" && !confirm("删除这个后台任务吗？只会停止并移出任务列表，不会删除原视频或已发布的相册素材。")) return;
    state.projectUploadTaskActions[sessionId] = true;
    state.projectUploadTaskMessages[sessionId] = action === "pause" ? "正在停止…" : action === "resume" ? "正在接续…" : "正在移出…";
    if (["pause", "dismiss"].includes(action)) projectUploadControllers.get(sessionId)?.abort();
    syncProjectUploadPanel(projectId);
    try {
      const result = await projectUploadMutation(sessionId,()=>projectUploadControl(`/api/my/activity-projects/${encodeURIComponent(projectId)}/media/upload-session/${encodeURIComponent(sessionId)}/${action}`, { method: "POST", body: {} },1));
      state.projectUploadTaskMessages[sessionId] = action === "resume" && result.status === "uploading"
        ? "请选择同一原文件继续上传，已到达云端的分片会复用。"
        : action === "pause" ? "已停止，原片保留，可稍后继续。" : "";
      await refreshProjectUploadSessions(projectId);
    } catch (error) {
      state.projectUploadTaskMessages[sessionId] = error.message || "暂未完成，请稍后再试。";
    } finally {
      delete state.projectUploadTaskActions[sessionId];
      syncProjectUploadPanel(projectId);
    }
  }));
  document.querySelectorAll("[data-project-refresh-media]").forEach(button => button.addEventListener("click", () => loadProjectManager(button.dataset.projectRefreshMedia)));
}

function scheduleProjectUploadPoll(projectId) {
  clearTimeout(projectUploadPollTimer);
  if(state.projectUploadPollProject===projectId)return;
  const tasks=state.projectUploadSessions || [];
  if(!projectUploadUnresolved(projectId).length && !state.projectAlbumRefreshPending?.[projectId] && !state.projectUploadSessionsError && !tasks.some(item=>["uploading","receiving","queued","processing","stopping"].includes(item.status)))return;
  const interval=state.projectUploadSessionsError ? 15000 : tasks.some(item=>["queued","processing","stopping"].includes(item.status)) ? 4000 : 12000;
  projectUploadPollTimer=setTimeout(()=>{
    if(state.projectView === "manager" && state.currentProject?.id===projectId) refreshProjectUploadSessions(projectId).catch(()=>{});
  },interval);
}

function projectUploadUnresolved(projectId) {
  return state.projectUploadBatch?.projectId===projectId ? state.projectUploadBatch.items.filter(item=>item.sessionId && !item.receiptTerminal && ["processing","failed","uploading","paused","skipped"].includes(item.status)) : [];
}

function reconcileProjectUploadBatch(projectId, receipts = state.projectUploadSessions) {
    if(state.projectUploadBatch?.projectId===projectId) {
      for(const item of state.projectUploadBatch.items) {
        if(!["processing","failed","uploading","paused","skipped"].includes(item.status))continue;
        const task=receipts.find(task=>task.sessionId===item.sessionId);
        if(task?.status==="completed") {item.status=task.duplicate ? "duplicate" : "published";delete item.message;}
        else if(["queued","processing","receiving"].includes(task?.status)) {item.status="processing";item.receiptTerminal=false;}
        else if(["failed","delivery_failed","paused","stopped","dismissed","aborted"].includes(task?.status)) {item.status=["paused","stopped"].includes(task.status) ? "paused" : "failed";item.receiptTerminal=true;item.message=task.error || "请在任务列表处理或重新选择同一原文件";}
      }
      persistProjectUploadBatch();syncProjectUploadProgress(projectId);
    }
}

async function refreshProjectUploadSessions(projectId) {
  if(state.projectUploadPollProject===projectId)return;
  state.projectUploadPollProject=projectId;
  const previous=new Set((state.projectUploadSessions || []).filter(item=>["uploading","receiving","queued","processing"].includes(item.status)).map(item=>item.sessionId));
  try {
    const data=await projectUploadControl(`/api/my/activity-projects/${encodeURIComponent(projectId)}/media/upload-sessions`);
    if(state.projectView!=="manager" || state.currentProject?.id!==projectId)return;
    state.projectUploadSessions=data.sessions || [];state.projectUploadSessionsTotal=Number.isFinite(Number(data.total)) ? Number(data.total) : state.projectUploadSessions.filter(item=>item.status!=="completed").length;state.projectUploadSessionsError="";
    const receipts=[...state.projectUploadSessions];
    const missing=projectUploadUnresolved(projectId).filter(item=>!receipts.some(task=>task.sessionId===item.sessionId));
    // Two bounded control requests at a time; the panel's recent-three window
    // never determines which durable batch receipts can be resolved.
    for(let offset=0;offset<missing.length;offset+=2) {
      await Promise.all(missing.slice(offset,offset+2).map(async item=>{
        try {receipts.push(await projectUploadControl(`/api/my/activity-projects/${encodeURIComponent(projectId)}/media/upload-session/${encodeURIComponent(item.sessionId)}/status`,{},1));}
        catch(error) {
          if(["UPLOAD_SESSION_TERMINAL","UPLOAD_SESSION_EXPIRED","UPLOAD_RESULT_REMOVED"].includes(error.code)) receipts.push({sessionId:item.sessionId,status:"aborted",error:error.message});
          else state.projectUploadSessionsError=error.message || "读取失败";
        }
      }));
    }
    if(state.projectView!=="manager" || state.currentProject?.id!==projectId)return;
    const batchCompleted=projectUploadUnresolved(projectId).some(item=>receipts.some(task=>task.sessionId===item.sessionId && task.status==="completed"));
    reconcileProjectUploadBatch(projectId,receipts);
    if(batchCompleted || state.projectUploadSessions.some(item=>previous.has(item.sessionId) && item.status==="completed") || state.projectAlbumRefreshPending?.[projectId])await refreshProjectAlbumMedia(projectId);
  } catch(error) {
    if(state.projectView==="manager" && state.currentProject?.id===projectId)state.projectUploadSessionsError=error.message || "读取失败";
    throw error;
  } finally {
    if(state.projectUploadPollProject===projectId)state.projectUploadPollProject=null;
    if(state.projectView==="manager" && state.currentProject?.id===projectId) {
      syncProjectUploadControls();
      const panel=document.querySelector("#projectUploadSessions");
      if(panel)panel.innerHTML=projectUploadSessionsHtml(projectId);
      bindProjectUploadSessionActions(projectId);scheduleProjectUploadPoll(projectId);
    }
  }
}

function renderProjectManager(project) {
  state.caseView = false;state.activeCaseId = "";
  clearPhotoView();
  state.projectView = "manager";
  state.currentProject = project;
  state.currentActivity = null;
  const g = projectMediaGroups(project);
  if (!["images", "videos"].includes(state.projectMediaTab)) state.projectMediaTab = g.images.length ? "images" : "videos";
  const managerTab = state.projectMediaTab;
  const managerType = projectMediaTypeForTab(managerTab);
  const managerMedia = (project.media || []).map((m, i) => ({ ...m, index: i })).filter(m => !managerType || m.type === managerType);
  const activity = (state.activities || []).find(a => a.id === project.activityId);
  const mobileMode = isMobileProjectDownload();
  const canManage = project.canManage === true;
  const metaFormHtml = `<form id="projectMetaForm"><label><span>活动名称</span><input class="input" name="title" value="${esc(project.title)}"></label><label><span>日期</span><input class="input" name="dateLabel" value="${esc(project.dateLabel)}"></label><label><span>城市/地区</span><input class="input" name="city" value="${esc(project.city)}"></label><label><span>客户说明</span><textarea class="input" name="description" rows="5">${esc(project.description)}</textarea></label><button class="btn small" type="submit">保存活动信息</button></form>`;
  const projectMetaSummary = `<div class="project-mobile-meta-summary"><div><span class="project-mobile-meta-label">活动信息</span><strong>${esc(project.title)}</strong><small>${esc([project.dateLabel, project.city].filter(Boolean).join(" · ") || "未填写时间地点")}</small></div>${canManage ? `<button class="btn secondary small" type="button" data-open-project-meta>编辑信息</button>` : ""}</div>`;
  const projectReadOnlyNote = `<p class="project-promoted-note">当前账号可查看相册；仅创建者或总部管理员可上传、修改和删除。</p>`;
  const metaPanelHtml = mobileMode
    ? `<div class="project-meta-panel project-meta-panel-mobile">${projectMetaSummary}${canManage ? "" : projectReadOnlyNote}</div>`
    : `<div class="project-meta-panel"><div class="panel-title"><span class="title-bar"></span>活动信息</div>${canManage ? metaFormHtml : `<p>${esc(project.description || "暂无活动说明")}</p>${projectReadOnlyNote}`}<div class="project-share-box"><strong>合作伙伴客户分享链接</strong><input class="input" readonly value="${project.status === "published" && project.shareEnabled ? esc(projectShareHref(project.id)) : "当前未开放分享"}"><small>客户打开已开放的分享链接即可查看和下载本相册；精彩案例素材下载仍需登录或申请账号。</small></div>${canManage && state.user && ["admin", "operator"].includes(state.user.role) && !project.sourceCaseId ? `<button class="btn secondary project-promote-btn" id="projectPromoteBtn" type="button">沉淀为精彩案例草稿</button>` : project.sourceCaseId ? `<p class="project-promoted-note">已沉淀为案例：${esc(project.sourceCaseId)}</p>` : ""}</div>`;
  const metaModalHtml = canManage && mobileMode && state.projectMetaEditOpen
    ? `<div class="project-create-modal-mask project-meta-edit-mask" data-project-meta-overlay><section class="project-create-modal project-meta-edit-modal" role="dialog" aria-modal="true" aria-labelledby="projectMetaEditTitle"><button class="project-create-close" type="button" data-close-project-meta aria-label="关闭">×</button><div class="eyebrow"><span class="eyebrow-dot"></span>活动信息</div><h2 id="projectMetaEditTitle">编辑活动信息</h2><p>保存后返回素材上传界面。</p>${metaFormHtml}</section></div>`
    : "";
  app.className = `app-shell${mobileMode ? " project-mobile-mode" : ""}`;
  app.innerHTML = `${projectHeader(project.title)}
    <div class="project-manager-nav"><button class="btn secondary" id="projectBackBtn">← 返回活动相册</button><div>${project.status === "published" && project.shareEnabled ? `${projectShareButton(project)}<a class="btn secondary small" href="${projectShareHref(project.id)}" target="_blank" rel="noreferrer">打开客户相册</a>` : ""}</div></div>
    <section class="project-manager-head"><div><div class="eyebrow"><span class="eyebrow-dot"></span>活动交付相册</div><h1>${esc(project.title)}</h1><p>${esc(activity?.title ? `关联 SOP：${activity.title}` : "未关联标准 SOP")}</p></div><div class="project-manager-stats"><strong>${project.media?.length || 0}</strong><span>个素材</span><strong>${g.images.length}</strong><span>张图片</span><strong>${g.videos.length}</strong><span>个视频</span>${canManage ? `<strong>${projectAuditTotal(project, "view")}</strong><span>次查看</span><strong>${projectAuditTotal(project, "download")}</strong><span>次下载</span>` : ""}</div></section>
    <section class="project-manager-layout">
      ${metaPanelHtml}
      <div class="project-upload-panel"><div class="panel-title"><span class="title-bar"></span>现场素材 ${canManage ? `<span class="project-upload-hint">图片 ≤50MB · 视频原片 ≤2GB、≤120分钟</span>` : ""}</div>${canManage ? `<label class="project-upload-zone" for="projectFileInput"><strong>＋ 选择照片或视频</strong><span>照片上传后在后台校验并入库，完成后进入相册；视频上传后自动在后台转换为 MP4 并生成封面，无需留在此页面等待。单个视频原片≤2GB、时长≤120分钟，超出请先分段。鸿蒙微信/部分安卓微信相册单次最多9张。</span><input id="projectFileInput" type="file" multiple accept="image/*,video/*"></label><div id="projectUploadProgress" class="project-upload-progress">${projectUploadProgressHtml(project.id)}</div><div id="projectUploadSessions">${projectUploadSessionsHtml(project.id)}</div>` : projectReadOnlyNote}<div class="project-album-tabs project-manager-media-tabs"><button class="${managerTab === "images" ? "active" : ""}" data-project-manager-tab="images">照片 <strong>${g.images.length}</strong></button><button class="${managerTab === "videos" ? "active" : ""}" data-project-manager-tab="videos">视频 <strong>${g.videos.length}</strong></button></div><div class="project-media-grid">${managerMedia.length ? managerMedia.map(m => projectMediaCardHtml(project, m, true, canManage)).join("") : `<div class="project-empty-state">该分类还没有素材。</div>`}</div></div>
    </section>${metaModalHtml}${projectLightboxHtml(project)}${loginModal()}`;

  document.querySelector("#projectBackBtn")?.addEventListener("click", () => { history.pushState(null, "", "?view=projects"); loadProjectsView(); });
  document.querySelector("[data-open-project-meta]")?.addEventListener("click", () => { state.projectMetaEditOpen = true; renderProjectManager(state.currentProject); });
  document.querySelectorAll("[data-close-project-meta]").forEach(btn => btn.addEventListener("click", () => { state.projectMetaEditOpen = false; renderProjectManager(state.currentProject); }));
  document.querySelector("[data-project-meta-overlay]")?.addEventListener("click", e => { if (e.target.dataset.projectMetaOverlay !== undefined) { state.projectMetaEditOpen = false; renderProjectManager(state.currentProject); } });
  document.querySelector("#projectMetaForm")?.addEventListener("submit", async e => {
    e.preventDefault(); const f = new FormData(e.currentTarget); const btn = e.currentTarget.querySelector("button"); btn.disabled = true; btn.textContent = "保存中…";
    try { const data = await api(`/api/my/activity-projects/${encodeURIComponent(project.id)}`, { method: "PATCH", body: { title: f.get("title"), dateLabel: f.get("dateLabel"), city: f.get("city"), description: f.get("description") } }); state.currentProject = data.project; state.projectMetaEditOpen = false; renderProjectManager(data.project); } catch (err) { alert(err.message); btn.disabled = false; btn.textContent = "保存活动信息"; }
  });
  document.querySelector("#projectFileInput")?.addEventListener("change", async e => {
    const files = [...e.target.files];
    e.target.value = "";
    await runProjectUploadBatch(project.id,files);
  });
  document.querySelectorAll("[data-project-manager-tab]").forEach(btn => btn.addEventListener("click", () => { state.projectMediaTab = btn.dataset.projectManagerTab; state.projectLightboxIndex = null; renderProjectManager(state.currentProject); }));
  bindPhotoImages(project);
  bindProjectVideoThumbs();
  bindProjectManagerMediaActions(project,document.querySelector(".project-media-grid") || document);
  document.querySelectorAll("[data-project-lightbox-close]").forEach(btn => btn.addEventListener("click", () => { state.projectLightboxIndex = null; renderProjectManager(state.currentProject); }));
  document.querySelectorAll("[data-project-lightbox-nav]").forEach(btn => btn.addEventListener("click", () => { state.projectLightboxIndex = Number(btn.dataset.projectLightboxNav); renderProjectManager(state.currentProject); }));
  document.querySelector(".project-lightbox")?.addEventListener("click", e => { if (e.target.classList.contains("project-lightbox")) { state.projectLightboxIndex = null; renderProjectManager(state.currentProject); } });
  bindProjectDownloadEvents(project);
  bindProjectUploadSessionActions(project.id);
  scheduleProjectUploadPoll(project.id);
  document.querySelectorAll("[data-project-login]").forEach(btn => btn.addEventListener("click", () => { state.loginOpen = true; state.authMessage = ""; state.authTab = "login"; renderProjectManager(state.currentProject); }));

  document.querySelector("#projectPromoteBtn")?.addEventListener("click", async e => {
    if (projectUploadBlocksPromotion()) { syncProjectUploadControls(); return; }
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = "生成中…";
    try { const data = await api(`/api/my/activity-projects/${encodeURIComponent(project.id)}/promote-case`, { method: "POST" }); state.currentProject = data.project; alert(data.message || "已生成案例草稿"); renderProjectManager(data.project); } catch (err) { alert(err.message); btn.disabled = false; btn.textContent = "沉淀为精彩案例草稿"; }
  });
  bindProjectShareEvents();
  bindAuthEvents();
  syncProjectUploadControls();
  syncProjectUploadProgress(project.id);
}

function navigateProjectPreview(project, index, manager = false) {
  state.projectLightboxIndex = null;
  state.projectPreviewMode = manager;
  history.pushState(null, "", projectPreviewHref(project.id, index, manager));
  loadProjectPreview(project.id, index, manager, {session:true, expectedUrl:project.media[index]?.url});
}

async function loadProjectPreview(id, index, manager = false, options = {}) {
  state.caseView = false;state.activeCaseId = "";
  const browsing = photoBrowsing();
  clearPhotoView();
  const generation = ++browsing.generation, actor = browsing.actor;
  const snapshot = browsing.snapshot;
  const valid = options.session && !options.force && snapshot && snapshot.actor === actor
    && snapshot.project.id === id && snapshot.manager === manager && Date.now() < snapshot.expires;
  const expectedUrl = options.expectedUrl || (options.session && snapshot?.project.id === id ? snapshot.project.media?.[index]?.url : null);
  if (!valid) app.innerHTML = '<div class="photo-view-placeholder" role="status">正在核验相册访问权限…</div>';
  const requestedAt = Date.now();
  try {
    const project = valid ? snapshot.project : (await api(manager
      ? `/api/my/activity-projects/${encodeURIComponent(id)}`
      : `/api/public/activity-projects/${encodeURIComponent(id)}`)).project;
    if (photoBrowsing().actor !== actor || browsing.generation !== generation) return;
    if (!valid) rememberPhotoProject(project, manager, requestedAt);
    if (Date.now() >= browsing.snapshot.expires) throw new Error("访问核验超时，请重新打开相册");
    const selectedIndex = expectedUrl ? (project.media || []).findIndex(m => m.url === expectedUrl) : Number(index);
    if (selectedIndex < 0 || !project.media?.[selectedIndex]) throw new Error("这张素材已移除，请返回相册");
    if (browsing.originalUrl !== project.media[selectedIndex].url) browsing.originalUrl = null;
    state.currentProject = project;
    history.replaceState(null, "", projectPreviewHref(id, selectedIndex, manager));
    renderProjectPreview(project, selectedIndex, manager);
  } catch (err) {
    if (photoBrowsing().actor !== actor || browsing.generation !== generation) return;
    clearPhotoView(); browsing.snapshot = null; state.currentProject = null;
    app.innerHTML = `<div class="error">${esc(err.message)}</div>`;
  }
}

function renderProjectPreview(project, index, manager = false) {
  state.caseView = false;state.activeCaseId = "";
  clearPhotoView();
  const media = Array.isArray(project.media) ? project.media : [];
  const currentIndex = Number.isInteger(Number(index)) ? Number(index) : 0;
  const current = media[currentIndex];
  if (!current) {
    return manager ? loadProjectManager(project.id) : loadPublicProject(project.id);
  }
  state.projectView = "preview";
  state.currentProject = project;
  state.projectPreviewIndex = currentIndex;
  state.projectPreviewMode = manager;
  state.currentActivity = null;
  const currentName = projectMediaDisplayName(current, currentIndex);
  const body = current.type === "image"
    ? photoImageHtml(current, "preview", current.title || project.title, "project-preview-image")
    : current.type === "video"
    ? `<video class="project-preview-video" src="${esc(current.url)}"${current.poster ? ` poster="${esc(current.poster)}"` : ""} controls playsinline preload="metadata"></video>`
    : "";
  const backHref = manager
    ? `${SILVER_FRONT_BASE}/?view=project-manage&project=${encodeURIComponent(project.id)}`
    : `${SILVER_FRONT_BASE}/?view=project&project=${encodeURIComponent(project.id)}`;
  app.className = `app-shell project-preview-shell${isMobileProjectDownload() ? " project-mobile-mode" : ""}`;
  app.innerHTML = `${projectHeader(project.title)}
    <div class="project-preview-nav"><button class="btn secondary" id="projectPreviewBack" type="button">← 返回相册</button><a class="btn secondary" href="${esc(backHref)}">相册首页</a></div>${projectWeChatTip()}
    <main class="project-preview-page"><div class="eyebrow"><span class="eyebrow-dot"></span>${current.type === "video" ? "视频预览" : "图片预览"}</div><div class="project-preview-title-row"><div><h1>${esc(project.title)}</h1><p class="project-preview-media-name" title="${esc(currentName)}">${esc(currentName)}</p></div><span class="project-preview-count">${currentIndex + 1} / ${media.length}</span></div><div class="project-preview-stage">${body}</div>${projectMobileMediaTip(project, currentIndex)}<div class="project-preview-toolbar${current.type === "video" && isIOSProjectDownload() && isWeChatBrowser() ? " project-preview-toolbar-ios-wechat" : ""}">${currentIndex > 0 ? `<button class="btn secondary small" type="button" data-project-preview-nav="${currentIndex - 1}">‹ 上一个</button>` : ""}${projectShareButton(project, currentIndex, "btn secondary small")}${photoOriginalButton(current)}${projectDownloadButton(project, currentIndex)}${manager && project.canManage ? `<button class="btn ghost small danger" id="projectPreviewDelete" type="button">删除素材</button>` : ""}${currentIndex < media.length - 1 ? `<button class="btn secondary small" type="button" data-project-preview-nav="${currentIndex + 1}">下一个 ›</button>` : ""}</div>${current.caption ? `<p class="project-preview-caption">备注：${esc(current.caption)}</p>` : ""}</main>${loginModal()}`;

  bindPhotoImages(project, currentIndex, manager);
  const previewVideo = document.querySelector(".project-preview-video");
  if (previewVideo) {
    previewVideo.addEventListener("play", () => { void trackMediaView("activity_project_media", project.id, currentIndex); }, { once: true });
  } else if (current.type === "image") {
    void trackMediaView("activity_project_media", project.id, currentIndex);
  }

  document.querySelector("#projectPreviewBack")?.addEventListener("click", () => {
    invalidatePhotoBrowsing();
    history.pushState(null, "", backHref);
    manager ? loadProjectManager(project.id) : loadPublicProject(project.id);
  });
  document.querySelectorAll("[data-project-preview-nav]").forEach(btn => btn.addEventListener("click", () => {
    const nextIndex = Number(btn.dataset.projectPreviewNav);
    history.replaceState(null, "", projectPreviewHref(project.id, nextIndex, manager));
    loadProjectPreview(project.id, nextIndex, manager, {session:true, expectedUrl:project.media[nextIndex]?.url});
  }));
  bindProjectDownloadEvents(project);
  document.querySelectorAll("[data-project-login]").forEach(btn => btn.addEventListener("click", () => { state.loginOpen = true; state.authMessage = ""; state.authTab = "login"; renderProjectPreview(project, currentIndex, manager); }));
  document.querySelector("#projectPreviewDelete")?.addEventListener("click", async () => {
    if (!confirm("确定删除这个素材吗？TOS 文件会保留，但相册中不再展示。")) return;
    try {
      const data = await api(`/api/my/activity-projects/${encodeURIComponent(project.id)}/media/${currentIndex}`, { method: "DELETE" });
      invalidatePhotoBrowsing();
      const nextMedia = data.project?.media || [];
      if (!nextMedia.length) return loadProjectManager(project.id);
      const nextIndex = Math.min(currentIndex, nextMedia.length - 1);
      history.replaceState(null, "", projectPreviewHref(project.id, nextIndex, true));
      loadProjectPreview(project.id, nextIndex, true);
    } catch (err) { alert(err.message); }
  });
  bindProjectShareEvents();
  bindAuthEvents();
}

async function loadPublicProject(id, mediaIndex = null) {
  invalidatePhotoBrowsing();
  const browsing = photoBrowsing(), generation = browsing.generation, actor = browsing.actor, requestedAt = Date.now();
  const isCurrent = () => photoBrowsing().actor === actor && browsing.generation === generation;
  let data;
  try { data = await api(`/api/public/activity-projects/${encodeURIComponent(id)}`); }
  catch (error) {
    if (!isCurrent()) return;
    state.currentProject = null;app.innerHTML = `<div class="error">${esc(error.message)}</div>`;return;
  }
  if (!isCurrent()) return;
  rememberPhotoProject(data.project, false, requestedAt);
  state.currentProject = data.project;
  state.projectView = "album";
  const defaultTab = projectDefaultMediaTab(data.project);
  state.projectMediaTab = defaultTab;
  const rawIndex = mediaIndex === null || mediaIndex === undefined
    ? new URLSearchParams(location.search).get("media")
    : String(mediaIndex);
  state.selectedProjectMediaIndex = /^\d+$/.test(rawIndex || "") ? Number(rawIndex) : null;
  // 分享单个素材时只定位到缩略图，不自动打开或播放视频。
  state.projectLightboxIndex = null;
  renderProjectAlbum(state.currentProject);
}

function renderProjectAlbum(project) {
  clearPhotoView();
  state.projectView = "album";
  state.currentProject = project;
  state.caseView = false;
  state.currentActivity = null;
  const groups = projectMediaGroups(project);
  const tab = ["images", "videos"].includes(state.projectMediaTab) ? state.projectMediaTab : projectDefaultMediaTab(project);
  const type = projectMediaTypeForTab(tab);
  const media = (project.media || []).map((m, index) => ({ ...m, index })).filter(m => !type || m.type === type);
  const downloadNote = isIOSProjectDownload()
    ? isWeChatBrowser() ? "长按保存浏览图，原图点下载 · 视频复制链接到 Safari 下载" : "长按保存浏览图，原图点下载 · 视频点下载到文件"
    : isWeChatBrowser() && isMobileProjectDownload() ? "长按保存浏览图，原图点下载 · 视频右下角⋮下载" : "分享链接内可直接下载";
  app.className = `app-shell project-album-shell${isMobileProjectDownload() ? " project-mobile-mode" : ""}`;
  app.innerHTML = `${projectHeader(project.title)}
    <section class="project-album-hero"><div class="project-album-cover">${project.cover ? photoCoverHtml(project) : `<div class="project-cover-empty">▣</div>`}</div><div class="project-album-copy"><div class="eyebrow"><span class="eyebrow-dot"></span>活动相册</div><div class="project-album-title-row"><h1>${esc(project.title)}</h1><span class="project-album-count">${project.media?.length || 0} 个素材</span></div><div class="project-album-meta">${esc([project.dateLabel, project.city].filter(Boolean).join(" · ") || "活动现场")}</div>${project.description ? `<p>${esc(project.description)}</p>` : ""}<div class="project-album-actions">${projectShareButton(project)}<span class="project-album-download-note">${downloadNote}</span></div></div></section>${projectWeChatTip()}
    <section class="project-album-content"><div class="project-album-tabs"><button class="${tab === "images" ? "active" : ""}" data-project-tab="images">图片 <strong>${groups.images.length}</strong></button><button class="${tab === "videos" ? "active" : ""}" data-project-tab="videos">视频 <strong>${groups.videos.length}</strong></button></div>${media.length ? `<div class="project-media-grid public">${media.map(m => projectMediaCardHtml(project, m, false)).join("")}</div>` : `<div class="project-empty-state">该分类还没有素材。</div>`}</section>${projectLightboxHtml(project)}${loginModal()}`;
  document.querySelectorAll("[data-project-tab]").forEach(btn => btn.addEventListener("click", () => { state.projectMediaTab = btn.dataset.projectTab; state.projectLightboxIndex = null; renderProjectAlbum(project); }));
  bindPhotoImages(project);
  bindProjectVideoThumbs();
  document.querySelectorAll("[data-project-open-media]").forEach(btn => btn.addEventListener("click", () => navigateProjectPreview(project, Number(btn.dataset.projectOpenMedia), false)));
  document.querySelectorAll("[data-project-lightbox-close]").forEach(btn => btn.addEventListener("click", () => { state.projectLightboxIndex = null; renderProjectAlbum(project); }));
  document.querySelectorAll("[data-project-lightbox-nav]").forEach(btn => btn.addEventListener("click", () => { state.projectLightboxIndex = Number(btn.dataset.projectLightboxNav); renderProjectAlbum(project); }));
  document.querySelector(".project-lightbox")?.addEventListener("click", e => { if (e.target.classList.contains("project-lightbox")) { state.projectLightboxIndex = null; renderProjectAlbum(project); } });
  bindProjectDownloadEvents(project);
  document.querySelectorAll("[data-project-login]").forEach(btn => btn.addEventListener("click", () => { state.loginOpen = true; state.authMessage = ""; state.authTab = "login"; renderProjectAlbum(project); }));
  bindProjectShareEvents();
  bindAuthEvents();
  const selected = document.querySelector(`[data-project-media-index="${state.selectedProjectMediaIndex}"]`);
  selected?.scrollIntoView({ behavior: "smooth", block: "center" });
}

function startHeroCaseCarousel() {
  const dots = document.querySelectorAll(".hero-case-dot");
  const items = document.querySelectorAll(".hero-case-item");
  if (!document.querySelector(".hero-case-slider") || items.length === 0) return;
  if (window.__heroCaseTimer) {
    clearInterval(window.__heroCaseTimer);
    window.__heroCaseTimer = null;
  }
  let idx = 0;
  const go = n => {
    idx = n;
    items.forEach((el, i) => el.classList.toggle("active", i === idx));
    dots.forEach((dot, i) => dot.classList.toggle("active", i === idx));
  };
  if (items.length >= 2) {
    window.__heroCaseTimer = setInterval(() => go((idx + 1) % items.length), 5000);
    dots.forEach((dot, i) => {
      if (!dot.dataset.bound) {
        dot.dataset.bound = "1";
        dot.addEventListener("click", () => {
          go(i);
          clearInterval(window.__heroCaseTimer);
          window.__heroCaseTimer = setInterval(() => go((idx + 1) % items.length), 5000);
        });
      }
    });
  }
  go(0);
}

function startHeroCarousel() {
  startHeroCaseCarousel();
}

// ---- 精彩案例页 ----
function casePlatform(url) {
  const u = String(url || "");
  if (/weixin|channels\.weixin|wx\./i.test(u)) return "视频号";
  if (/douyin|iesdouyin/i.test(u)) return "抖音";
  if (/xiaohongshu|xhslink/i.test(u)) return "小红书";
  return "外部视频";
}

function caseMediaSummary(c) {
  const media = Array.isArray(c.media) ? c.media : [];
  return {
    imgs: media.filter(m => m.type === "image"),
    videos: media.filter(m => m.type === "video"),
    documents: media.filter(m => m.type === "document"),
    links: media.filter(m => m.type === "link")
  };
}

function caseCoverUrl(c) {
  const s = caseMediaSummary(c);
  const readyImg = s.imgs.find(m => m && (m.thumbnailUrl || m.imageViewState === "ready"));
  const chosen = readyImg || s.imgs[0];
  if (chosen && chosen.url) {
    return photoSource(chosen, "thumbnail") || publicUrl(chosen.url);
  }
  if (c && c.cover) {
    const matched = (c.media || []).find(m => m.url === c.cover);
    return photoSource(matched || { url: c.cover }, "thumbnail") || publicUrl(c.cover);
  }
  const poster = (s.videos || []).find(v => v && v.poster)?.poster;
  if (poster) return publicUrl(poster);
  return fallbackCover();
}

function caseHref(id) {
  return `${SILVER_FRONT_BASE}/?view=cases&case=${encodeURIComponent(id)}`;
}

function caseTabForMediaType(type) {
  if (type === "video") return "videos";
  if (type === "image") return "images";
  if (type === "document") return "documents";
  return "links";
}

function caseMediaLabel(m) {
  if (m.type === "image") return "图片";
  if (m.type === "video") return "视频";
  if (m.type === "document") return "文档";
  return casePlatform(m.url);
}

function fileNameFromUrl(url) {
  try {
    const raw = String(url || "").split("?")[0].split("#")[0];
    return decodeURIComponent(raw.split("/").pop() || "");
  } catch {
    return String(url || "").split("?")[0].split("#")[0].split("/").pop() || "";
  }
}

function groupedCaseMedia(c) {
  const groups = { videos: [], images: [], documents: [], links: [] };
  (Array.isArray(c.media) ? c.media : []).forEach((m, index) => {
    const item = { ...m, index };
    if (m.type === "video") groups.videos.push(item);
    else if (m.type === "image") groups.images.push(item);
    else if (m.type === "document") groups.documents.push(item);
    else groups.links.push(item);
  });
  return groups;
}

function hydrateCaseVideoThumbs() {
  const thumbs = Array.from(document.querySelectorAll(".case-video-thumb[data-thumb-src]"));
  const loadThumb = video => {
    if (!video || video.src || !video.dataset.thumbSrc) return;
    video.src = video.dataset.thumbSrc;
  };
  if (!("IntersectionObserver" in window)) {
    thumbs.slice(0, 12).forEach(loadThumb);
    return;
  }
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      loadThumb(entry.target);
      observer.unobserve(entry.target);
    });
  }, { rootMargin: "700px 0px" });
  thumbs.forEach(video => observer.observe(video));
}

async function loadCases() {
  invalidatePhotoBrowsing();
  const data = await api("/api/public/cases");
  state.cases = data.cases || [];
  state.caseCategories = data.categories || [];
  state.caseView = true;
  const qs = new URLSearchParams(location.search);
  state.activeCaseId = qs.get("case") || state.activeCaseId || "";
  const rawMediaIndex = qs.get("media");
  state.selectedCaseMediaIndex = /^\d+$/.test(rawMediaIndex || "") ? Number(rawMediaIndex) : null;
  const selectedCase = state.cases.find(c => c.id === state.activeCaseId);
  const selectedMedia = selectedCase?.media?.[state.selectedCaseMediaIndex];
  state.caseMediaTab = selectedMedia ? caseTabForMediaType(selectedMedia.type) : state.caseMediaTab;
  if (state.activeCaseId) renderCasePage(state.activeCaseId);
  else renderCases();
}

function caseCard(c) {
  const s = caseMediaSummary(c);
  const isVideo = s.videos.length > 0 || (s.imgs.length === 0 && s.links.length > 0);
  const badge = s.videos.length > 0
    ? `<span class="case-badge">▶ 视频</span>`
    : s.links.length > 0 && s.imgs.length === 0
    ? `<span class="case-badge">${esc(casePlatform(s.links[0].url))}</span>`
    : "";
  const countBadge = c.media?.length ? `<span class="case-count">${c.media.length}个素材</span>` : "";
  return `
    <article class="case-card" data-case="${esc(c.id)}">
      <div class="case-card-img">
        <img src="${esc(caseCoverUrl(c))}" alt="${esc(c.title)}" loading="lazy">
        ${isVideo ? `<div class="case-play"><span>▶</span></div>` : ""}
        ${badge}${countBadge}
      </div>
      <div class="case-card-body">
        <p class="case-title">${esc(c.title)}</p>
        <div class="case-meta">
          ${c.category ? `<span class="badge badge-cat">${esc(c.category)}</span>` : ""}
          <span class="case-sub">${esc([c.city, c.dateLabel].filter(Boolean).join(" · "))}</span>
        </div>
        <div class="case-card-actions">
          <div class="case-card-structure">${s.videos.length} 视频 / ${s.imgs.length} 图片 / ${s.documents.length} 文档 / ${s.links.length} 链接</div>
          <button class="btn secondary small case-share-btn" type="button" data-share-case="${esc(c.id)}">📤 分享案例</button>
        </div>
      </div>
    </article>`;
}

function renderCases() {
  clearPhotoView();photoBrowsing().casePendingId = null;
  state.caseView = true;
  state.currentActivity = null;
  const cats = state.caseCategories;
  const list = state.caseFilter ? state.cases.filter(c => c.category === state.caseFilter) : state.cases;

  app.className = "app-shell";
  app.innerHTML = `
    <header class="site-header">
      <a class="brand-mark" href="${homeHref()}">
        <div class="brand-icon"></div>
        <span>开开华彩</span>
      </a>
      <nav>
        <a href="${homeHref()}">活动库</a>
        <a href="?view=cases" style="color:var(--accent);font-weight:600">精彩案例</a>
        ${state.user?.role === "admin" ? `<a href="${adminHref()}">管理后台</a>` : ""}
        <div class="auth-actions">${authBar()}</div>
      </nav>
      ${mobilePrimaryNav("cases")}
    </header>

    <section class="cases-head">
      <h1>精彩案例</h1>
      <p>全国俱乐部与社群的优秀活动实录 · 视频与图片直接看，学习即可落地</p>
      <div class="case-chips">
        <button class="case-chip ${!state.caseFilter ? "active" : ""}" data-case-cat="">全部</button>
        ${cats.map(cat => `<button class="case-chip ${state.caseFilter === cat ? "active" : ""}" data-case-cat="${esc(cat)}">${esc(cat)}</button>`).join("")}
      </div>
    </section>

	    ${list.length
	      ? `<div class="case-grid">${list.map(caseCard).join("")}</div>`
	      : `<div class="case-empty">该分类暂无案例，敬请期待</div>`}
	    ${loginModal()}`;

  document.querySelectorAll("[data-case-cat]").forEach(btn =>
    btn.addEventListener("click", () => { state.caseFilter = btn.dataset.caseCat; renderCases(); }));
		  document.querySelectorAll("[data-case]").forEach(card =>
			    card.addEventListener("click", () => {
			      state.activeCaseId = card.dataset.case;
			      state.caseMediaTab = "";
            state.selectedCaseMediaIndex = null;
			      history.pushState(null, "", caseHref(state.activeCaseId));
			      renderCasePage(state.activeCaseId);
			    }));
    document.querySelectorAll("[data-share-case]").forEach(btn => btn.addEventListener("click", e => {
      e.preventDefault();
      e.stopPropagation();
      return shareLink({
        url: caseShareHref(btn.dataset.shareCase),
        title: "分享精彩案例",
        text: "开开华彩精彩案例",
        button: btn
      });
    }));
	  bindAuthEvents();
	}

function caseDownloadAction(caseId, m) {
  if (m.type === "link") return "";
  const label = m.type === "video" ? "视频" : (m.type === "document" ? "文档" : "原图");
  return state.user
    ? `<button class="btn small" data-case-download="${m.index}">下载${label}</button>`
    : `<button class="btn secondary small" data-case-login>登录或申请账号后下载</button>`;
}

function caseShareAction(caseId, m) {
  return `<button class="btn secondary small" type="button" data-share-case-media="${m.index}">📤 分享</button>`;
}

function bindCasePhotoViews(c, visibleMedia) {
  const browsing = photoBrowsing(), actor = browsing.actor, epoch = browsing.caseEpoch, generation = browsing.generation;
  const isCurrent = () => photoBrowsing().actor === actor && browsing.generation === generation && browsing.caseEpoch === epoch
    && state.caseView && state.activeCaseId === c.id;
  document.querySelectorAll("[data-case-photo-original]").forEach(button => button.addEventListener("click", () => {
    if (!isCurrent()) return;
    const media = c.media[Number(button.dataset.casePhotoOriginal)];
    browsing.originalUrl = browsing.originalUrl === media.url ? null : media.url;
    renderCasePage(c.id);
  }));
  for (const node of document.querySelectorAll("[data-photo-image]")) browsing.nodes.push(node);
  if (browsing.casePendingId !== c.id) { browsing.casePendingId = c.id;browsing.casePendingSince = Date.now(); }
  if (!visibleMedia.some(m => m.type === "image" && m.imageViewState === "pending" && browsing.originalUrl !== m.url)
    || Date.now() - browsing.casePendingSince >= 30000) return;
  browsing.poll = setTimeout(async () => {
    if (!isCurrent() || Date.now() - browsing.casePendingSince >= 30000) return;
    try {
      const data = await api("/api/public/cases");
      if (!isCurrent()) return;
      state.cases = data.cases || [];
      renderCasePage(c.id);
    } catch {
      if (isCurrent()) renderCasePage(c.id);
    }
  }, 2000);
}

function renderCasePage(caseId) {
  clearPhotoView();
  const c = state.cases.find(x => x.id === caseId);
  if (!c) {
    state.activeCaseId = "";
    return renderCases();
  }
  const shouldAuditCase = lastAuditedCaseId !== caseId;
  lastAuditedCaseId = caseId;
  const media = Array.isArray(c.media) ? c.media : [];
  const groups = groupedCaseMedia(c);
  const tabs = [
    { key: "videos", title: "视频文件", short: "视频", items: groups.videos, empty: "暂无本地视频文件" },
    { key: "images", title: "图片素材", short: "图片", items: groups.images, empty: "暂无图片素材" },
    { key: "documents", title: "文档素材", short: "文档", items: groups.documents, empty: "暂无文档素材" },
    { key: "links", title: "视频号 / 抖音链接", short: "链接", items: groups.links, empty: "暂无外部平台链接" }
  ];
  const fallbackTab = (tabs.find(t => t.items.length) || tabs[0]).key;
  const activeTab = tabs.some(t => t.key === state.caseMediaTab) ? state.caseMediaTab : fallbackTab;
  const activeGroup = tabs.find(t => t.key === activeTab) || tabs[0];
		  const mediaCard = m => {
        if (m.type === "link") {
          const platform = casePlatform(m.url);
          const label = m.caption || m.title || "外部平台内容，点击跳转观看";
          return `
            <article class="case-link-row">
              <div class="case-link-row-main">
                <div class="case-link-row-head">
                  <strong>${esc(platform)}</strong>
                  <span>#${m.index + 1}</span>
                </div>
                <p>${esc(label)}</p>
                <a class="case-link-url" href="${esc(m.url)}" target="_blank" rel="noreferrer">${esc(m.url)}</a>
              </div>
              <div class="case-link-row-actions">
                <a class="btn small" href="${esc(m.url)}" target="_blank" rel="noreferrer">打开链接</a>
                ${caseShareAction(c.id, m)}
              </div>
            </article>`;
        }
		    const body = m.type === "image"
		      ? photoImageHtml(m, "preview", c.title, "", true).replace("data-photo-image", `data-photo-image data-case-image-view="${m.index}"`)
		      : m.type === "video"
		      ? `<button class="case-video-poster" type="button" data-case-video-play="${esc(m.url)}">
		          <video class="case-video-thumb" data-thumb-src="${esc(m.url)}#t=0.5" muted playsinline preload="metadata"></video>
		          <span class="case-play-icon">▶</span>
		          <strong>点击播放</strong>
		        </button>`
          : m.type === "document"
          ? `<div class="case-doc-panel">
          <strong>文档</strong>
          <p>${esc(m.caption || m.title || fileNameFromUrl(m.url) || "案例文档素材")}</p>
        </div>`
	      : "";
    return `
      <article class="case-media-card ${state.selectedCaseMediaIndex === m.index ? "share-target" : ""}" data-case-media-index="${m.index}">
        <div class="case-media-visual">${body}</div>
        <div class="case-media-info">
          <div>
            <strong>${esc(caseMediaLabel(m))}</strong>
            <span>#${m.index + 1}</span>
          </div>
          ${(m.caption || m.title) && m.type !== "link" ? `<p>${esc(m.caption || m.title)}</p>` : ""}
          <div class="case-media-actions">
            ${caseShareAction(c.id, m)}
            ${caseDownloadAction(c.id, m)}
            ${m.type === "image" ? photoOriginalButton(m).replace("data-photo-original-toggle", `data-case-photo-original="${m.index}"`) : ""}
          </div>
        </div>
      </article>`;
  };
	  const section = (title, items, emptyText) => `
	    <section class="case-section">
	      <div class="case-section-head">
	        <h2>${esc(title)}</h2>
	        <span>${items.length} 个</span>
	      </div>
      ${items.length ? `<div class="${items[0]?.type === "link" ? "case-link-list" : `case-media-grid ${items[0]?.type === "image" ? "images" : items[0]?.type === "video" ? "videos" : ""}`}">${items.map(mediaCard).join("")}</div>`
        : `<div class="case-section-empty">${esc(emptyText)}</div>`}
    </section>`;

  state.caseView = true;
  state.activeCaseId = caseId;
  state.currentActivity = null;
  app.className = "app-shell";
  app.innerHTML = `
    <header class="site-header">
      <a class="brand-mark" href="${homeHref()}">
        <div class="brand-icon"></div>
        <span>开开华彩</span>
      </a>
      <nav>
        <a href="${homeHref()}">活动库</a>
        <a href="?view=cases" style="color:var(--accent);font-weight:600">精彩案例</a>
        ${state.user?.role === "admin" ? `<a href="${adminHref()}">管理后台</a>` : ""}
        <div class="auth-actions">${authBar()}</div>
      </nav>
      ${mobilePrimaryNav("cases")}
    </header>
    <section class="case-page-head">
      <button class="btn secondary" id="caseBackList">返回案例列表</button>
      <div class="case-page-cover">
        <img src="${esc(caseCoverUrl(c))}" alt="${esc(c.title)}">
      </div>
      <div class="case-page-copy">
        <div class="case-page-kicker">${esc([c.category, c.city, c.dateLabel].filter(Boolean).join(" · ") || "精彩案例")}</div>
        <h1>${esc(c.title)}</h1>
        ${c.description ? `<p>${esc(c.description)}</p>` : ""}
        <div class="case-page-stats">
          <span>${groups.videos.length} 个视频</span>
          <span>${groups.images.length} 张图片</span>
          <span>${groups.documents.length} 个文档</span>
          <span>${groups.links.length} 个链接</span>
        </div>
        <div class="case-page-actions">
          <button class="btn secondary small" type="button" id="shareCaseBtn">📤 分享案例</button>
          <span class="case-download-note">精彩案例素材下载需登录或申请账号</span>
        </div>
      </div>
    </section>
    <div class="case-page-material-tabs" role="tablist" aria-label="案例素材分类">
      ${tabs.map(t => `
        <button class="case-page-material-tab ${t.key === activeTab ? "active" : ""}" type="button" data-case-media-tab="${esc(t.key)}" role="tab" aria-selected="${t.key === activeTab ? "true" : "false"}">
          <span>${esc(t.title)}</span>
          <strong>${t.items.length} 个</strong>
        </button>`).join("")}
    </div>
    ${section(activeGroup.title, activeGroup.items, activeGroup.empty)}
    ${loginModal()}`;
  hydrateCaseVideoThumbs();

  document.querySelector("#caseBackList").addEventListener("click", () => {
    state.activeCaseId = "";
    lastAuditedCaseId = "";
    state.caseMediaTab = "";
    state.selectedCaseMediaIndex = null;
    history.pushState(null, "", `${SILVER_FRONT_BASE}/?view=cases`);
    renderCases();
  });

  const shareCaseBtn = document.querySelector("#shareCaseBtn");
  if (shareCaseBtn) shareCaseBtn.addEventListener("click", () => shareLink({
    url: caseShareHref(c.id),
    title: c.title || "分享精彩案例",
    text: `${c.title || "精彩案例"} · 开开华彩案例素材`,
    button: shareCaseBtn
  }));

  document.querySelectorAll("[data-share-case-media]").forEach(btn => btn.addEventListener("click", e => {
    e.preventDefault();
    e.stopPropagation();
    return shareLink({
      url: caseShareHref(c.id, Number(btn.dataset.shareCaseMedia)),
      title: `${c.title || "精彩案例"} · 分享素材`,
      text: `${c.title || "精彩案例"} · 开开华彩案例素材`,
      button: btn
    });
  }));

  const selectedCaseNode = document.querySelector(`[data-case-media-index="${state.selectedCaseMediaIndex}"]`);
  selectedCaseNode?.scrollIntoView({ behavior: "smooth", block: "center" });

		  document.querySelectorAll("[data-case-media-tab]").forEach(btn => btn.addEventListener("click", () => {
		    state.caseMediaTab = btn.dataset.caseMediaTab || "";
		    renderCasePage(caseId);
		  }));
		  document.querySelectorAll("[data-case-download]").forEach(btn => btn.addEventListener("click", async () => {
		    const href = apiHref(`/api/public/cases/${encodeURIComponent(caseId)}/download?i=${btn.dataset.caseDownload}&expectedUrl=${encodeURIComponent(c.media[Number(btn.dataset.caseDownload)]?.url || "")}`);
		    try {
		      const res = await fetch(href, { credentials: "include" });
		      const type = res.headers.get("content-type") || "";
		      if (type.includes("application/json")) {
		        const data = await res.json();
		        if (data.url) window.open(data.url, "_blank");
		        else throw new Error(data.error || "下载失败");
		      } else {
		        window.open(href, "_blank");
		      }
		    } catch {
		      window.open(href, "_blank");
		    }
		  }));
	  document.querySelectorAll("[data-case-video-play]").forEach(btn => btn.addEventListener("click", () => {
	    const url = btn.dataset.caseVideoPlay;
	    const wrap = btn.closest(".case-media-visual");
	    if (!url || !wrap) return;
	    wrap.innerHTML = `<video src="${esc(url)}" controls preload="metadata" playsinline></video>`;
	    const video = wrap.querySelector("video");
	    video?.addEventListener("play", () => { void trackMediaView("case_media", caseId, Number(btn.closest("[data-case-media-index]")?.dataset.caseMediaIndex)); }, { once: true });
	  }));
	  document.querySelectorAll("[data-case-image-view]").forEach(image => {
	    const send = () => { void trackMediaView("case_media", caseId, Number(image.dataset.caseImageView)); };
	    image.addEventListener("load", send, { once: true });
	    if (image.complete) send();
	  });
	  document.querySelectorAll("[data-case-login]").forEach(btn => btn.addEventListener("click", () => {
    state.loginOpen = true; state.authMessage = ""; state.authOk = false; state.authTab = "login";
    renderCasePage(caseId);
  }));
  bindAuthEvents();
  bindPhotoImages(c);
  bindCasePhotoViews(c, activeGroup.items);
  if (shouldAuditCase) void trackMediaView("case", c.id, null);
}

async function consumeActivityHubSsoTicket() {
  const hashParams = new URLSearchParams(String(location.hash || "").replace(/^#/, ""));
  const ticket = hashParams.get("activity_sso") || "";
  if (!ticket) return false;
  try {
    const data = await api("/api/auth/sso", { method: "POST", body: { token: ticket } });
    state.user = data.user || null;
    if (data.token) {
      state.sessionToken = data.token;
      localStorage.setItem(AUTH_TOKEN_KEY, data.token);
    }
    state.authMessage = "";
    state.authOk = false;
  } catch (error) {
    state.user = null;
    state.authMessage = `${error.message || "免密入口暂不可用"}，可使用原账号登录`;
    state.authOk = false;
    state.loginOpen = true;
  } finally {
    history.replaceState(null, "", `${location.pathname}${location.search}`);
  }
  return true;
}

async function boot() {
  const ssoAttempted = await consumeActivityHubSsoTicket();
  try {
    const [meResult, configResult, bannersResult] = await Promise.allSettled([
      api("/api/me"),
      api('/api/site-config'),
      fetch(apiUrl('/api/banners')).then(r => r.json())
    ]);
    state.user = meResult.status === "fulfilled" ? meResult.value.user : (ssoAttempted ? state.user : null);
    state.siteConfig = configResult.status === "fulfilled" ? (configResult.value.config || {}) : {};
    state.banners = bannersResult.status === "fulfilled" ? (bannersResult.value.banners || []) : [];
  } catch {
    state.user = null;
    state.siteConfig = {};
    state.banners = [];
  }
  // 免登录浏览：不再强制弹登录，只有导出 SOP / 共创时才需要登录
  try {
    const qs = new URLSearchParams(location.search);
    const view = qs.get("view");
    const sharedProject = parseProjectShareValue(qs.get("share"));
    if (sharedProject) {
      if (sharedProject.mediaIndex === null) await loadPublicProject(sharedProject.projectId);
      else await loadProjectPreview(sharedProject.projectId, sharedProject.mediaIndex);
      return;
    }
    if (view === "projects") {
      await loadProjectsView();
      return;
    }
    if (view === "project-manage") {
      await loadProjectManager(qs.get("project"));
      return;
    }
    if (view === "project-preview" && qs.get("project")) {
      await loadProjectPreview(qs.get("project"), qs.get("media"), qs.get("mode") === "manage");
      return;
    }
    if (view === "project" && qs.get("project")) {
      await loadPublicProject(qs.get("project"));
      return;
    }
    if (view === "cases") {
      await loadCases();
      return;
    }
    const activityId = new URLSearchParams(location.search).get("activity");
    if (activityId) await loadDetail(activityId);
    else await loadList();
  } catch (err) {
    app.innerHTML = `<div class="error">${esc(err.message)}</div>`;
  }
}

window.addEventListener("focus", revalidatePhotoView);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") revalidatePhotoView(); else invalidatePhotoBrowsing(); });
window.addEventListener("popstate", () => {
  invalidatePhotoBrowsing();
  const qs = new URLSearchParams(location.search);
  const sharedProject = parseProjectShareValue(qs.get("share"));
  if (sharedProject) {
    if (sharedProject.mediaIndex === null) loadPublicProject(sharedProject.projectId);
    else loadProjectPreview(sharedProject.projectId, sharedProject.mediaIndex);
    return;
  }
  if (qs.get("view") === "projects") { loadProjectsView(); return; }
  if (qs.get("view") === "project-manage") { loadProjectManager(qs.get("project")); return; }
  if (qs.get("view") === "project-preview" && qs.get("project")) { loadProjectPreview(qs.get("project"), qs.get("media"), qs.get("mode") === "manage"); return; }
  if (qs.get("view") === "project" && qs.get("project")) { loadPublicProject(qs.get("project")); return; }
  if (qs.get("view") === "cases") {
    state.activeCaseId = qs.get("case") || "";
    const rawMediaIndex = qs.get("media");
    state.selectedCaseMediaIndex = /^\d+$/.test(rawMediaIndex || "") ? Number(rawMediaIndex) : null;
    if (state.cases.length) {
      const selectedCase = state.cases.find(c => c.id === state.activeCaseId);
      const selectedMedia = selectedCase?.media?.[state.selectedCaseMediaIndex];
      state.caseMediaTab = selectedMedia ? caseTabForMediaType(selectedMedia.type) : "";
      if (state.activeCaseId) renderCasePage(state.activeCaseId);
      else renderCases();
    } else {
      loadCases();
    }
    return;
  }
  state.caseView = false;
  state.activeCaseId = "";
  state.projectView = "";
  state.currentProject = null;
  const activityId = qs.get("activity");
  if (activityId) loadDetail(activityId);
  else {
    state.selectedActivityMedia = null;
    loadList();
  }
});

boot();


function saveContributeForm() {
  const form = document.querySelector("#contributeForm");
  if (!form) return;
  state.contributeDraft = state.contributeDraft || {};
  form.querySelectorAll("[name]").forEach(el => {
    if (el.type === "checkbox") state.contributeDraft[el.name] = el.checked;
    else state.contributeDraft[el.name] = el.value;
  });
}
function syncContributeRows() {
  document.querySelectorAll("#contributeRowsBox .contribute-row").forEach(row => {
    const i = Number(row.dataset.row);
    if (!state.contributeRows[i]) return;
    state.contributeRows[i].time = row.querySelector("[data-c-time]")?.value || "";
    state.contributeRows[i].item = row.querySelector("[data-c-item]")?.value || "";
  });
}
function bindContributeRows() {
  document.querySelectorAll("#contributeRowsBox [data-c-del]").forEach(btn =>
    btn.addEventListener("click", () => {
      syncContributeRows();
      state.contributeRows.splice(Number(btn.dataset.cDel), 1);
      if (!state.contributeRows.length) state.contributeRows.push({ time: "", item: "" });
      const box = document.querySelector("#contributeRowsBox");
      if (box) { box.innerHTML = contributeRowsHtml(); bindContributeRows(); }
    }));
}
