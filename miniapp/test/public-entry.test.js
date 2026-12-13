const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { SESSION_KEY, getSession } = require("../utils/auth");
const { PUBLIC_HOME, WORKBENCH, catalogReturnTo, loginPath } = require("../utils/navigation");

function pageAt(relativePath) {
  let definition;
  global.Page = value => { definition = value; };
  const resolved = require.resolve(relativePath);
  delete require.cache[resolved];
  require(resolved);
  delete global.Page;
  return { ...definition, data: { ...definition.data }, setData(values) { Object.assign(this.data, values); } };
}

function fakeWx(handler, session) {
  const storage = new Map(session ? [[SESSION_KEY, session]] : []);
  const requests = [];
  const navigations = [];
  return {
    storage, requests, navigations,
    getStorageSync: key => storage.get(key), setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key),
    login() { throw new Error("未开通或未主动选择时不得获取微信身份"); },
    request(options) { requests.push(options); handler(options); },
    redirectTo: options => navigations.push(options.url), navigateTo: options => navigations.push(options.url),
    setNavigationBarTitle() {}
  };
}

function ok(options, data) { options.success({ statusCode: 200, data }); }

test("无会话启动只进公开内容，不探测微信能力或索取微信身份", async () => {
  global.wx = fakeWx(() => { throw new Error("首次公开启动不调用身份接口"); });
  const entry = pageAt("../pages/entry/index.js");
  await Promise.all([entry.onLoad({}), entry.onShow()]);
  assert.deepEqual(wx.navigations, [PUBLIC_HOME]);
  assert.equal(entry.data.loginPage, false);
  assert.equal(wx.requests.length, 0);
  delete global.wx;
});

test("过期或离线会话默认降到公开浏览，离线时保留token且不进入鉴权工作台", async () => {
  for (const offline of [false, true]) {
    const session = { token: "old-token", user: { id: "u_existing", role: "member" }, loginMethod: "password" };
    global.wx = fakeWx(options => {
      if (offline) options.fail({ errMsg: "request:fail offline" });
      else options.success({ statusCode: 401, data: { error: "登录过期" } });
    }, session);
    const entry = pageAt("../pages/entry/index.js");
    await entry.onLoad({});
    assert.deepEqual(wx.navigations, [PUBLIC_HOME]);
    assert.equal(Boolean(getSession(wx)), offline);
    assert.equal(wx.requests.every(request => request.url.endsWith("/me")), true);
    delete global.wx;
  }
});

test("显式登录页其他方式收起；微信能力未知、false、503均不能获取身份", async () => {
  for (const readiness of [undefined, false, "true", "unavailable"]) {
    global.wx = fakeWx(options => readiness === "unavailable"
      ? options.success({ statusCode: 503, data: { error: "暂不可用" } })
      : ok(options, { capabilities: { wechatLogin: readiness } }));
    const entry = pageAt("../pages/entry/index.js");
    assert.equal(entry.data.wechatLoginAvailable, false);
    await entry.onLoad({ mode: "login" });
    await entry.capabilitiesPromise;
    assert.equal(entry.data.loginPage, true);
    assert.equal(entry.data.showApply, false);
    assert.equal(entry.data.showOtherLogin, false);
    assert.equal(entry.data.wechatLoginAvailable, false);
    await entry.onWechatRetry();
    entry.setData({ wechatStatus: "unbound" });
    entry.onBindOpen();
    assert.equal(entry.data.authMode, "password");
    assert.equal(entry.data.showApply, false);
    assert.equal(wx.requests.length, 1);
    assert.deepEqual(wx.navigations, []);
    delete global.wx;
  }
  const wxml = fs.readFileSync(path.join(__dirname, "../pages/entry/index.wxml"), "utf8");
  assert.match(wxml, /wx:if="\{\{wechatLoginAvailable\}\}"[^>]*bindtap="onWechatRetry"/);
  assert.ok(wxml.indexOf('bindtap="onWechatRetry"') < wxml.indexOf('bindtap="onSubmit"'));
});

test("微信能力请求挂起不阻塞展开其他方式后使用原账号密码登录", async () => {
  global.wx = fakeWx(options => {
    if (options.url.endsWith("/auth/capabilities")) return;
    if (options.url.endsWith("/login")) return ok(options, { token: "platform-token", user: { id: "u_existing", role: "member" } });
    throw new Error(`unexpected request: ${options.url}`);
  });
  const entry = pageAt("../pages/entry/index.js");
  await entry.onLoad({ mode: "login" });
  assert.equal(entry.data.loading, false);
  entry.onOtherLogin();
  assert.equal(entry.data.showOtherLogin, true);
  assert.equal(getSession(wx), null);
  entry.setData({ username: "existing", password: "platform-secret" });
  await entry.onSubmit();
  assert.deepEqual(wx.navigations, [WORKBENCH]);
  assert.equal(getSession(wx).user.id, "u_existing");
  assert.equal(entry.data.wechatLoginAvailable, false);
  delete global.wx;
});

test("回跳白名单只接受活动和案例详情，去除guest参数并拒绝其他页面与注入", () => {
  for (const type of ["activities", "cases"]) {
    const target = `/pages/catalog/index?type=${type}&id=item_001`;
    assert.equal(catalogReturnTo(target), target);
    assert.equal(catalogReturnTo(encodeURIComponent(`${target}&guest=1`)), target);
    assert.equal(loginPath(`${target}&guest=1`), `/pages/entry/index?mode=login&returnTo=${encodeURIComponent(target)}`);
  }
  for (const value of ["https://example.com", "//example.com", "/pages/manage/index?id=project_85aae4b746069044",
    "/pages/workbench/index", "/pages/catalog/index?type=cases&id=case_001&admin=1",
    "/pages/catalog/index?type=cases&id=case_001#fragment", "/pages/catalog/index?type=unknown&id=case_001",
    "/pages/catalog/index?type=cases&id=../other", "/pages/catalog/index?type=cases&id=a&id=b", "%E0%A4%A"]) {
    assert.equal(catalogReturnTo(value), "", value);
    assert.equal(loginPath(value), "/pages/entry/index?mode=login");
  }
});

test("活动与案例游客登录后返回同一详情，移除guest并重新请求有权限的内容", async () => {
  for (const type of ["activities", "cases"]) {
    const target = `/pages/catalog/index?type=${type}&id=item_001`;
    global.wx = fakeWx(options => {
      if (options.url.endsWith("/auth/capabilities")) return ok(options, { capabilities: { wechatLogin: false } });
      if (options.url.endsWith("/login")) return ok(options, { token: "platform-token", user: { id: "u_existing", role: "member", canDownload: true } });
      assert.equal(options.header.Authorization, "Bearer platform-token");
      ok(options, type === "activities"
        ? { activity: { id: "item_001", title: "完整方案", plan: { target: "定位内容" } } }
        : { case: { id: "item_001", title: "案例", media: [] } });
    });
    const guest = pageAt("../pages/catalog/index.js");
    guest.type = type; guest.id = "item_001"; guest.guestMode = true;
    guest.onLogin();
    assert.equal(wx.navigations.at(-1), loginPath(target));
    const entry = pageAt("../pages/entry/index.js");
    await entry.onLoad({ mode: "login", returnTo: encodeURIComponent(`${target}&guest=1`) });
    entry.setData({ username: "existing", password: "platform-secret" });
    await entry.onSubmit();
    assert.equal(wx.navigations.at(-1), target);
    const reloaded = pageAt("../pages/catalog/index.js");
    reloaded.onLoad({ type, id: "item_001" });
    await reloaded.load();
    assert.equal(reloaded.guestMode, false);
    assert.equal(reloaded.data.loggedIn, true);
    if (type === "activities") assert.equal(reloaded.data.planSections.length, 1);
    delete global.wx;
  }
});

test("已有有效会话的受限操作回跳无需重输密码，未知回跳回到正常工作台", async () => {
  const session = { token: "valid", user: { id: "u_existing", role: "member" }, loginMethod: "password" };
  for (const returnTo of ["/pages/catalog/index?type=cases&id=case_001&guest=1", "/pages/manage/index?id=other"]) {
    global.wx = fakeWx(options => ok(options, options.url.endsWith("/me") ? { user: session.user } : { capabilities: { wechatLogin: false } }), session);
    const entry = pageAt("../pages/entry/index.js");
    await entry.onLoad({ mode: "login", returnTo });
    assert.equal(wx.navigations.at(-1), catalogReturnTo(returnTo) || WORKBENCH);
    assert.equal(wx.requests.some(request => request.url.endsWith("/login")), false);
    delete global.wx;
  }
});

test("旧login入口转发保留安全回跳，通用分享落公开内容且不暴露内部相册", () => {
  const target = "/pages/catalog/index?type=activities&id=act_001&guest=1";
  global.wx = fakeWx(() => {});
  const legacy = pageAt("../pages/login/index.js");
  legacy.onLoad({ returnTo: encodeURIComponent(target) });
  assert.equal(wx.navigations.at(-1), loginPath(target));
  const workbench = pageAt("../pages/workbench/index.js");
  assert.equal(workbench.onShareAppMessage({}).path, PUBLIC_HOME);
  workbench.onLogin();
  assert.equal(wx.navigations.at(-1), "/pages/entry/index?mode=login");
  delete global.wx;
});

test("登录说明直达分享相册，上传、播放和保存入口区分照片与录像", () => {
  const view = page => fs.readFileSync(path.join(__dirname, "../pages", page, "index.wxml"), "utf8");
  assert.match(view("entry"), /直接打开主办方分享的相册即可查看，无需注册。/);
  for (const page of ["entry", "workbench", "catalog", "manage", "album", "media"]) assert.doesNotMatch(view(page), /视频/);
  assert.match(view("manage"), /bindtap="onVideo"[^>]*>＋ 上传录像/);
  assert.match(view("album"), /data-tab="video" bindtap="onTab">录像/);
  assert.match(view("catalog"), /保存录像/);
  assert.match(view("media"), /<video .*controls="true"/);
});

test("公开卡片、详情和分享统一用语，保留原文检索、署名和文件地址", async t => {
  t.after(() => { delete global.wx; });
  const { cardView, catalogDetail, sharePayload, filterCatalogCards } = require("../utils/catalog");
  const activity = catalogDetail({
    highlights: ["适合短视频记录", "精彩视频存档"], schedule: [{ time: "10:30", item: "发送照片/视频" }]
  });
  assert.deepEqual(activity.highlights, ["适合短片记录", "精彩录像存档"]);
  assert.deepEqual(activity.schedule, [{ time: "10:30", item: "发送照片和录像" }]);
  const item = {
    id: "case_01", title: "美拍活动短视频素材", category: "活动照片和视频",
    description: "短视频素材", media: [{ type: "video", title: "作者甲｜视频号ID abc", url: "https://example.test/视频.mp4" }]
  };
  const card = cardView(item, "cases");
  assert.equal(card.title, "美拍活动短片素材");
  assert.equal(card.category, "活动照片和录像");
  assert.equal(card.intro, "短片素材");
  for (const q of ["短视频", "短片"]) assert.equal(filterCatalogCards([card], q).length, 1);
  assert.equal(sharePayload(item, "cases").title, card.title + "｜精彩案例");
  const original = JSON.stringify(item);
  const page = pageAt("../pages/catalog/index.js");
  page.id = item.id;
  page.type = "cases";
  page.guestMode = true;
  let nav;
  global.wx = { setNavigationBarTitle({title}) { nav = title; }, request(r) { r.success({statusCode:200,data:{case:item}}); } };
  await page.load();
  assert.equal(nav, card.title);
  assert.equal(page.data.item.title, card.title);
  assert.equal(page.data.shownMedia[0].title, "作者甲｜微信 Channels ID abc");
  assert.equal(page.data.shownMedia[0].url, item.media[0].url);
  assert.equal(page.data.mediaTabs[0].key, "video");
  assert.equal(page.data.mediaTabs[0].label, "录像");
  assert.equal(JSON.stringify(item), original);
});
