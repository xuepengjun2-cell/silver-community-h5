const { mediaUrl } = require("./urls");

const CATALOG_TYPES = ["activities", "cases"];
const CATALOG_ID = /^[a-z0-9_-]{1,100}$/i;

function catalogPath(type, id) {
  if (!CATALOG_TYPES.includes(type) || !CATALOG_ID.test(String(id || ""))) throw new Error("内容编号无效");
  return `/pages/catalog/index?type=${type}&id=${encodeURIComponent(id)}`;
}

function shareImage(url) {
  const trusted = mediaUrl(url);
  return /\.(?:jpe?g|png)(?:\?|$)/i.test(trusted) ? trusted : "";
}

function catalogCover(item, type) {
  const imageMedia = type === "cases"
    ? (item.media || []).filter(entry => entry.type === "image").map(entry => entry.url)
    : item.images || [];
  const candidates = [item.cover, ...imageMedia].filter(Boolean);
  return mediaUrl(candidates.find(shareImage) || candidates[0] || "");
}

// 只调整公开目录的展示文字，不改文件名、地址、标识或服务器原文。
function catalogText(text) {
  if (typeof text !== "string") return text;
  return text.replace(/视频号ID/g, "微信 Channels ID").replace(/短视频(?!号)/g, "短片")
    .replace(/照片[和/]视频(?!号)/g, "照片和录像")
    .replace(/精彩视频存档/g, "精彩录像存档");
}

function catalogDetail(item) {
  return {
    ...item,
    title: catalogText(item.title), category: catalogText(item.category),
    intro: catalogText(item.intro), description: catalogText(item.description),
    highlights: (item.highlights || []).map(catalogText),
    schedule: (item.schedule || []).map(step => step && typeof step === "object" ? { ...step, item: catalogText(step.item) } : step),
    media: (item.media || []).map(entry => ({
      ...entry, title: catalogText(entry.title), caption: catalogText(entry.caption)
    }))
  };
}

function cardView(item, type) {
  const media = Array.isArray(item.media) ? item.media : [];
  const count = type === "cases" ? media.length : (item.images || []).length + (item.videos || []).length;
  const cover = catalogCover(item, type);
  const title = catalogText(item.title);
  const category = catalogText(item.category);
  const intro = catalogText(item.intro || item.description);
  return {
    id: item.id,
    title: title || "未命名内容",
    city: item.city || "",
    category: category || "",
    intro: intro || "",
    price: item.price || "",
    dateLabel: item.dateLabel || "",
    count,
    cover,
    shareCover: shareImage(cover),
    searchText: [title, category, intro, item.title, item.category, item.city, item.region, item.activityType,
      item.intro, item.description, ...(Array.isArray(item.tags) ? item.tags : [])]
      .filter(Boolean).join(" ").toLocaleLowerCase()
  };
}

function filterCatalogCards(cards, query) {
  const words = String(query || "").trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return cards;
  return cards.filter(card => words.every(word => String(card.searchText || "").includes(word)));
}

function sharePayload(item, type) {
  return {
    title: `${catalogText(item.title) || "活动内容"}｜${type === "cases" ? "精彩案例" : "活动 SOP"}`,
    path: catalogPath(type, item.id),
    ...(shareImage(catalogCover(item, type)) ? { imageUrl: shareImage(catalogCover(item, type)) } : {})
  };
}

module.exports = { catalogPath, catalogDetail, cardView, catalogCover, shareImage, sharePayload, filterCatalogCards };
