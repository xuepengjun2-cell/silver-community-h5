const { api, getSession, validateSession, isSessionCurrent } = require("../../utils/auth");
const { mediaUrl } = require("../../utils/urls");
const { catalogPath, catalogCover, catalogDetail, sharePayload } = require("../../utils/catalog");
const { openSopPdf, saveCaseMedia, openCaseDocument } = require("../../utils/catalog-download");
const { loginPath } = require("../../utils/navigation");

const CASE_GROUPS = [
  { key: "image", label: "照片" },
  { key: "video", label: "录像" },
  { key: "document", label: "文档" },
  { key: "link", label: "外部链接" }
];
const PAGE_SIZE = 12;

function caseMedia(item) {
  return (item.media || []).map((entry, index) => ({
    ...entry,
    index,
    url: mediaUrl(entry.url),
    poster: mediaUrl(entry.poster),
    title: entry.title || entry.caption || `${{ image: "照片", video: "录像", document: "文档", link: "外部素材" }[entry.type] || "素材"} ${index + 1}`
  })).filter(entry => entry.url && CASE_GROUPS.some(group => group.key === entry.type));
}

function activityMedia(item) {
  return [
    ...(item.images || []).map((url, index) => ({ type: "image", url: mediaUrl(url), title: `活动照片 ${index + 1}`, index })),
    ...(item.videos || []).map((url, index) => ({ type: "video", url: mediaUrl(url), title: `参考录像 ${index + 1}`, index }))
  ].filter(entry => entry.url);
}

function sections(plan) {
  return [
    { key: "target", title: "活动定位", icon: "🎯" },
    { key: "materials", title: "所需物料", icon: "📦" },
    { key: "staffing", title: "人员分工", icon: "👥" },
    { key: "conversion", title: "话术与转化承接", icon: "🔄" },
    { key: "risk", title: "注意事项与风险预案", icon: "⚠️" }
  ].filter(section => plan && plan[section.key]).map(section => ({ ...section, content: plan[section.key] }));
}

Page({
  data: {
    loading: true, error: "", item: null, type: "", cover: "", media: [],
    mediaTabs: [], activeTab: "", shownMedia: [], hasMore: false, playingIndex: -1,
    highlights: [], schedule: [], planSections: [], facts: [], activityImages: [], activityVideos: [],
    loggedIn: false, associationStatus: "", canDownloadSop: false, pdfBusy: false, savingIndex: -1, downloadProgress: 0
  },
  onLoad(options) {
    try { catalogPath(options.type, options.id); }
    catch { return this.setData({ loading: false, error: "内容编号无效。" }); }
    this.type = options.type;
    this.id = options.id;
    this.guestMode = options.guest === "1";
    this.load();
  },
  async onShow() {
    try {
      const session = this.guestMode ? null : await validateSession(wx);
      if (session && !isSessionCurrent(wx, session)) return;
      this.setData({ loggedIn: Boolean(session), associationStatus: session && session.user.associationStatus || "",
        canDownloadSop: Boolean(session && session.user.canDownload !== false) });
    } catch (error) {
      if (!error.cancelled) this.setData({ canDownloadSop: false, ...([401, 403].includes(error.statusCode) ? { loggedIn: false } : {}) });
    }
  },
  async load() {
    const requestId = this.loadRequestId = (this.loadRequestId || 0) + 1;
    const type = this.type, id = this.id, guestMode = this.guestMode;
    const requestedSession = guestMode ? null : getSession(wx);
    const contextChanged = () => type !== this.type || id !== this.id || guestMode !== this.guestMode
      || !guestMode && (requestedSession ? !isSessionCurrent(wx, requestedSession) : Boolean(getSession(wx)));
    this.setData({ loading: true, error: "" });
    try {
      const result = await api(wx, `/public/${type}/${encodeURIComponent(id)}`, { token: requestedSession && requestedSession.token });
      if (requestId !== this.loadRequestId) return;
      // 续验换 token、切换账号或退出后，按当前会话重取，避免沿用旧权限或悬停加载。
      if (contextChanged()) return this.load();
      const session = this.guestMode ? null : getSession(wx);
      const original = result.activity || result.case;
      if (!original) throw new Error("该内容暂时无法查看。");
      const item = catalogDetail(original);
      wx.setNavigationBarTitle({ title: item.title || "活动详情" });
      const media = this.type === "cases" ? caseMedia(item) : activityMedia(item);
      const tabs = CASE_GROUPS.map(group => ({ ...group, count: media.filter(entry => entry.type === group.key).length }))
        .filter(group => group.count > 0);
      const activeTab = tabs[0] && tabs[0].key || "";
      const cover = catalogCover(item, this.type);
      this.rawItem = original;
      this.allMedia = media;
      this.setData({
        loading: false, type: this.type, item, cover, media,
        mediaTabs: tabs, activeTab, shownMedia: media.filter(entry => entry.type === activeTab).slice(0, PAGE_SIZE),
        hasMore: media.filter(entry => entry.type === activeTab).length > PAGE_SIZE,
        highlights: item.highlights || [], schedule: item.schedule || [],
        planSections: item.planLocked ? [] : sections(item.plan || {}),
        facts: [
          { label: "参考价格", value: item.price || "咨询主理人" },
          { label: "适合人数", value: item.capacity || "待确认" },
          { label: "活动时长", value: item.duration || "待确认" },
          { label: "推荐地点", value: item.location || "同城场地" }
        ],
        activityImages: media.filter(entry => entry.type === "image"),
        activityVideos: media.filter(entry => entry.type === "video"),
        playingIndex: -1, loggedIn: Boolean(session), associationStatus: session && session.user.associationStatus || "", canDownloadSop: Boolean(session && session.user.canDownload !== false)
      });
    } catch (error) {
      if (requestId !== this.loadRequestId) return;
      if (contextChanged()) return this.load();
      this.setData({ loading: false, error: error.message || "加载失败" });
    }
  },
  onTab(event) {
    const activeTab = event.currentTarget.dataset.tab;
    const subset = this.allMedia.filter(entry => entry.type === activeTab);
    this.setData({ activeTab, shownMedia: subset.slice(0, PAGE_SIZE), hasMore: subset.length > PAGE_SIZE, playingIndex: -1 });
  },
  onMore() {
    const subset = this.allMedia.filter(entry => entry.type === this.data.activeTab);
    const count = this.data.shownMedia.length + PAGE_SIZE;
    this.setData({ shownMedia: subset.slice(0, count), hasMore: subset.length > count });
  },
  onImage(event) {
    const current = event.currentTarget.dataset.url;
    const images = this.allMedia.filter(entry => entry.type === "image").map(entry => entry.url);
    // 案例保存统一经过 onCaseSave 的服务端鉴权和审计，原生菜单不能绕过。
    if (images.includes(current)) wx.previewImage({ current, urls: images, showmenu: this.type !== "cases" });
  },
  onVideo(event) { this.setData({ playingIndex: Number(event.currentTarget.dataset.index) }); },
  onCaseFullscreen(event) {
    const index = Number(event.currentTarget.dataset.index);
    const media = this.allMedia && this.allMedia.find(entry => entry.index === index);
    if (!media || media.type !== "video") return;
    const enterFullscreen = () => {
      try {
        const video = wx.createVideoContext(`caseVideo${index}`, this);
        if (!video || typeof video.requestFullScreen !== "function") throw new Error("不支持全屏播放");
        video.requestFullScreen({ direction: 0 });
      } catch (_) { wx.showToast({ title: "无法进入全屏，请在页面内观看", icon: "none" }); }
    };
    if (this.data.playingIndex === index) enterFullscreen();
    else this.setData({ playingIndex: index }, enterFullscreen);
  },
  onDownloadError(error) {
    const message = error && error.message || "下载失败，请稍后重试。";
    if (/登录/.test(message) || error && error.statusCode === 401) {
      wx.showModal({
        title: "需要登录",
        content: message,
        confirmText: "去登录",
        success: result => { if (result.confirm) this.onLogin(); }
      });
    } else wx.showModal({ title: "未能完成下载", content: message, showCancel: false });
  },
  async onSopPdf() {
    if (this.data.pdfBusy || !this.data.item) return;
    if (!this.data.loggedIn) return this.onDownloadError(new Error("请先登录平台账号，再按账号权限下载活动方案。"));
    if (this.data.loggedIn && !this.data.canDownloadSop) {
      return wx.showModal({ title: "无下载权限", content: ["pending", "rejected"].includes(this.data.associationStatus) ? "资料下载需总部完成关联审核" : "请联系总部开通 SOP 下载权限。", showCancel: false });
    }
    this.setData({ pdfBusy: true, downloadProgress: 0 });
    try {
      await openSopPdf(wx, this.id, progress => this.setData({ downloadProgress: progress }));
    } catch (error) { this.onDownloadError(error); }
    finally { this.setData({ pdfBusy: false, downloadProgress: 0 }); }
  },
  async onCaseSave(event) {
    if (this.data.savingIndex !== -1) return;
    if (!this.data.loggedIn) return this.onDownloadError(new Error("请先登录平台账号，再下载精彩案例素材。"));
    const index = Number(event.currentTarget.dataset.index);
    const media = this.allMedia && this.allMedia.find(entry => entry.index === index);
    if (!media) return;
    this.setData({ savingIndex: index, downloadProgress: 0 });
    try {
      await saveCaseMedia(wx, this.id, media, progress => this.setData({ downloadProgress: progress }));
      wx.showToast({ title: "已保存到手机相册", icon: "success", duration: 2200 });
    } catch (error) { this.onDownloadError(error); }
    finally { this.setData({ savingIndex: -1, downloadProgress: 0 }); }
  },
  async onCaseDocument(event) {
    if (this.data.savingIndex !== -1) return;
    if (!this.data.loggedIn) return this.onDownloadError(new Error("请先登录平台账号，再下载精彩案例文档。"));
    const index = Number(event.currentTarget.dataset.index);
    const media = this.allMedia && this.allMedia.find(entry => entry.index === index);
    if (!media) return;
    this.setData({ savingIndex: index, downloadProgress: 0 });
    try { await openCaseDocument(wx, this.id, media, progress => this.setData({ downloadProgress: progress })); }
    catch (error) { this.onDownloadError(error); }
    finally { this.setData({ savingIndex: -1, downloadProgress: 0 }); }
  },
  onLogin() { wx.navigateTo({ url: loginPath(catalogPath(this.type, this.id)) }); },
  onShareAppMessage() { return sharePayload(this.rawItem || this.data.item || { id: this.id }, this.type); }
});
