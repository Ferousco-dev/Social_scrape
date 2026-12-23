// social-scrape: public social media link to direct media URLs, as an MCP server.
// Public content only. No login bypass, no DRM circumvention.

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const MAX_HTML = 2_500_000;
const MAX_DOWNLOAD = 200_000_000;

const PLATFORMS = [
  ["tiktok", /(^|\.)tiktok\.com$/],
  ["x", /(^|\.)(x\.com|twitter\.com|t\.co)$/],
  ["linkedin", /(^|\.)linkedin\.com$/],
  ["instagram", /(^|\.)instagram\.com$/],
  ["facebook", /(^|\.)(facebook\.com|fb\.watch)$/],
  ["youtube", /(^|\.)(youtube\.com|youtu\.be)$/],
  ["threads", /(^|\.)threads\.(net|com)$/],
  ["pinterest", /(^|\.)(pinterest\.[a-z.]+|pin\.it)$/],
];

const MEDIA_HOST_SUFFIXES = [
  "tiktokcdn.com", "tiktokcdn-us.com", "tiktok.com", "muscdn.com", "twimg.com", "fbcdn.net",
  "cdninstagram.com", "googlevideo.com", "ytimg.com", "pinimg.com", "licdn.com",
  "vimeocdn.com", "akamaized.net", "cloudfront.net",
];

export function detectPlatform(hostname) {
  const h = String(hostname || "").toLowerCase();
  for (const [name, re] of PLATFORMS) if (re.test(h)) return name;
  return "web";
}

export function assertSafeUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error("Invalid URL"); }
  if (!["http:", "https:"].includes(u.protocol)) throw new Error("Only http/https URLs are allowed");
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) throw new Error("Blocked host");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(":")) throw new Error("IP hosts are blocked");
  if (h === "metadata.google.internal") throw new Error("Blocked host");
  return u;
}

export function isMediaHost(hostname) {
  const h = String(hostname || "").toLowerCase();
  return MEDIA_HOST_SUFFIXES.some((s) => h === s || h.endsWith("." + s));
}

function decodeEntities(s) {
  return String(s || "")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

export function parseMeta(html) {
  const meta = {};
  const re = /<meta[^>]+(?:property|name)=["']([^"']+)["'][^>]*content=["']([^"']*)["'][^>]*>|<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    const key = (m[1] || m[4] || "").toLowerCase();
    const val = decodeEntities(m[2] ?? m[3] ?? "");
    if (key && !(key in meta)) meta[key] = val;
  }
  const t = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (t) meta.title = decodeEntities(t[1].trim());
  return meta;
}

function unescapeUrl(s) {
  return decodeEntities(s.replace(/\\u0026/gi, "&").replace(/\\u002f/gi, "/").replace(/\\\//g, "/").replace(/\\u003d/gi, "="));
}

export function findMediaInHtml(html) {
  const found = new Map();
  const add = (url, type, quality) => {
    try {
      const u = assertSafeUrl(unescapeUrl(url));
      if (!found.has(u.href)) found.set(u.href, { url: u.href, type, ...(quality ? { quality } : {}) });
    } catch { /* skip */ }
  };
  // TikTok playAddr / downloadAddr
  for (const key of ["playAddr", "downloadAddr", "play_addr"]) {
    const re = new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`, "g");
    let m; while ((m = re.exec(html))) add(m[1], "video");
  }
  // Direct mp4/mov/webm URLs (X variants, generic)
  const vre = /https?:\\?\/\\?\/[^\s"'<>\\]+?\.(?:mp4|mov|webm)(?:\?[^\s"'<>\\]*)?/gi;
  let m; while ((m = vre.exec(html))) add(m[0], "video");
  // X image media
  const ire = /https?:\/\/pbs\.twimg\.com\/media\/[^\s"'<>]+/gi;
  while ((m = ire.exec(html))) add(m[0].replace(/&amp;/g, "&"), "image");
  return [...found.values()].slice(0, 20);
}

async function fetchText(url, accept = "text/html,application/json") {
  const res = await fetch(url, {
    redirect: "follow",
    headers: { "user-agent": UA, accept, "accept-language": "en-US,en;q=0.9" },
    signal: AbortSignal.timeout(15000),
  });
  const buf = await res.arrayBuffer();
  const text = new TextDecoder().decode(buf.slice(0, MAX_HTML));
  const cookies = typeof res.headers.getSetCookie === "function"
    ? res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ")
    : (res.headers.get("set-cookie") || "").split(/,(?=[^;]+?=)/).map((c) => c.split(";")[0].trim()).join("; ");
  return { status: res.status, finalUrl: res.url, text, cookies, contentType: res.headers.get("content-type") || "" };
}

async function tryOEmbed(endpoint) {
  try {
    const r = await fetchText(endpoint, "application/json");
    if (r.status !== 200) return null;
    return JSON.parse(r.text);
  } catch { return null; }
}

// --- X / Twitter public fallbacks ---
export function parseXStatus(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const m = u.pathname.match(/\/(?:([^/]+)\/)?status(?:es)?\/(\d+)/);
    if (!m) return null;
    return { user: m[1] && m[1] !== "i" ? m[1] : null, id: m[2] };
  } catch { return null; }
}

export function syndicationToken(id) {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
}

function bestMp4Variants(variants) {
  return (variants || [])
    .filter((v) => v && v.url && (!v.content_type || v.content_type.includes("mp4")) && !String(v.url).includes(".m3u8"))
    .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
}

export function parseSyndication(data) {
  const out = { title: null, author: null, thumbnail: null, media: [] };
  if (!data || typeof data !== "object") return out;
  out.title = data.text || null;
  out.author = data.user?.name || data.user?.screen_name || null;
  for (const item of data.mediaDetails || []) {
    if (item.type === "video" || item.type === "animated_gif") {
      const variants = bestMp4Variants(item.video_info?.variants);
      if (variants.length) {
        out.media.push({ url: variants[0].url, type: "video", quality: variants[0].bitrate ? `${Math.round(variants[0].bitrate / 1000)}kbps` : undefined });
        out.thumbnail = out.thumbnail || item.media_url_https || null;
      }
    } else if (item.media_url_https) {
      out.media.push({ url: item.media_url_https, type: "image" });
      out.thumbnail = out.thumbnail || item.media_url_https;
    }
  }
  if (!out.media.length && data.video?.variants) {
    const variants = bestMp4Variants(data.video.variants);
    if (variants.length) out.media.push({ url: variants[0].url, type: "video", quality: variants[0].bitrate ? `${Math.round(variants[0].bitrate / 1000)}kbps` : undefined });
  }
  for (const photo of data.photos || []) {
    const url = typeof photo === "string" ? photo : photo.url;
    if (url && !out.media.some((m) => m.url === url)) out.media.push({ url, type: "image" });
    out.thumbnail = out.thumbnail || url || null;
  }
  return out;
}

export function parseFxTwitter(data) {
  const out = { title: null, author: null, thumbnail: null, media: [] };
  const tweet = data?.tweet || data;
  if (!tweet || typeof tweet !== "object") return out;
  out.title = tweet.text || null;
  out.author = tweet.author?.name || tweet.author?.screen_name || null;
  const media = tweet.media || {};
  for (const v of media.videos || []) {
    if (v.url) out.media.push({ url: v.url, type: "video", quality: v.width && v.height ? `${v.width}x${v.height}` : undefined });
    out.thumbnail = out.thumbnail || v.thumbnail_url || null;
  }
  for (const ph of media.photos || []) {
    if (ph.url) out.media.push({ url: ph.url, type: "image" });
    out.thumbnail = out.thumbnail || ph.url || null;
  }
  if (!out.media.length) {
    for (const item of media.all || []) {
      if (!item.url) continue;
      out.media.push({ url: item.url, type: item.type === "photo" ? "image" : "video" });
      out.thumbnail = out.thumbnail || item.thumbnail_url || null;
    }
  }
  return out;
}

export function parseVxTwitter(data) {
  const out = { title: null, author: null, thumbnail: null, media: [] };
  if (!data || typeof data !== "object") return out;
  out.title = data.text || null;
  out.author = data.user_name || data.user_screen_name || null;
  for (const item of data.media_extended || []) {
    if (!item.url) continue;
    const type = item.type === "image" ? "image" : "video";
    out.media.push({ url: item.url, type, quality: item.size?.width && item.size?.height ? `${item.size.width}x${item.size.height}` : undefined });
    out.thumbnail = out.thumbnail || item.thumbnail_url || (type === "image" ? item.url : null);
  }
  if (!out.media.length) {
    for (const url of data.mediaURLs || []) {
      out.media.push({ url, type: /\.(mp4|mov|webm)(\?|$)/i.test(url) ? "video" : "image" });
    }
  }
  return out;
}

async function fetchJson(url) {
  try {
    const r = await fetchText(url, "application/json");
    let data = null;
    try { data = JSON.parse(r.text); } catch { /* non-json */ }
    return { status: r.status, data };
  } catch (e) {
    return { status: 0, data: null, error: e.message };
  }
}

async function tryXFallbacks(input, notes) {
  const parsed = parseXStatus(input.href);
  if (!parsed) return null;
  const { user, id } = parsed;
  const attempts = [
    ["syndication", `https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=${syndicationToken(id)}`, parseSyndication],
    ...(user ? [["fxtwitter", `https://api.fxtwitter.com/${encodeURIComponent(user)}/status/${id}`, parseFxTwitter]] : []),
    ["vxtwitter", `https://api.vxtwitter.com/${user ? encodeURIComponent(user) + "/" : ""}status/${id}`, parseVxTwitter],
  ];
  for (const [name, url, parse] of attempts) {
    const { status, data, error } = await fetchJson(url);
    if (status === 200 && data) {
      const result = parse(data);
      if (result.media.length) {
        notes.push(`X media via ${name} fallback.`);
        return result;
      }
      notes.push(`X ${name} fallback returned no media.`);
    } else {
      notes.push(`X ${name} fallback returned HTTP ${status || "error"}${error ? `: ${error}` : ""}.`);
    }
  }
  return null;
}

export async function extractMedia(rawUrl, origin) {
  const input = assertSafeUrl(rawUrl);
  const platform = detectPlatform(input.hostname);
  const notes = [];
  let title = null, author = null, thumbnail = null;
  const media = new Map();
  const addMedia = (url, type, quality) => {
    if (!url) return;
    try {
      const u = assertSafeUrl(unescapeUrl(String(url)));
      if (!media.has(u.href)) media.set(u.href, { url: u.href, type, ...(quality ? { quality } : {}) });
    } catch { /* skip */ }
  };

  if (platform === "tiktok") {
    const oe = await tryOEmbed(`https://www.tiktok.com/oembed?url=${encodeURIComponent(input.href)}`);
    if (oe) { title = oe.title || title; author = oe.author_name || author; thumbnail = oe.thumbnail_url || thumbnail; }
  }
  if (platform === "x") {
    const oe = await tryOEmbed(`https://publish.twitter.com/oembed?url=${encodeURIComponent(input.href)}&omit_script=1`);
    if (oe) { author = oe.author_name || author; }
  }
  if (platform === "x") {
    const fx = await tryXFallbacks(input, notes);
    if (fx) {
      title = fx.title || title;
      author = fx.author || author;
      thumbnail = fx.thumbnail || thumbnail;
      for (const item of fx.media) addMedia(item.url, item.type, item.quality);
    }
  }
  if (platform === "youtube") {
    const oe = await tryOEmbed(`https://www.youtube.com/oembed?url=${encodeURIComponent(input.href)}&format=json`);
    if (oe) { title = oe.title || title; author = oe.author_name || author; thumbnail = oe.thumbnail_url || thumbnail; }
    notes.push("YouTube video streams are not extracted (no DRM or signature bypass). Thumbnail and metadata only.");
  }

  let finalUrl = input.href;
  if (platform === "x" && media.size) {
    // fallback already found media; skip login-walled page fetch
  } else try {
    const page = await fetchText(input.href);
    finalUrl = page.finalUrl || input.href;
    if (page.status >= 400) notes.push(`Page fetch returned HTTP ${page.status}; platform may be blocking datacenter requests or the post is private.`);
    const meta = parseMeta(page.text);
    title = title || meta["og:title"] || meta["twitter:title"] || meta.title || null;
    author = author || meta["author"] || null;
    thumbnail = thumbnail || meta["og:image"] || meta["twitter:image"] || null;
    addMedia(meta["og:video:secure_url"] || meta["og:video:url"] || meta["og:video"], "video");
    addMedia(meta["twitter:player:stream"], "video");
    if (!media.size && meta["og:image"]) addMedia(meta["og:image"], "image");
    for (const item of findMediaInHtml(page.text)) addMedia(item.url, item.type, item.quality);
  } catch (e) {
    notes.push(`Page fetch failed: ${e.message}`);
  }

  if (platform === "linkedin") notes.push("LinkedIn usually requires login and often blocks scraping; only public og:video/og:image metadata is returned when present.");
  if (platform === "x" && !media.size) notes.push("X often serves a login wall to datacenter IPs; no video variant found in the public page.");
  if (!media.size) notes.push("No direct media URL found. The post may be private, login-walled, or the platform blocked the request.");

  const list = [...media.values()].map((item) => ({
    ...item,
    download_url: origin ? `${origin}/download?src=${encodeURIComponent(input.href)}&u=${encodeURIComponent(item.url)}` : null,
  }));
  return { platform, source_url: input.href, final_url: finalUrl, title, author, thumbnail, media: list, notes };
}

async function handleDownload(url) {
  // Preferred path: re-extract from the source post in this same request so
  // signed CDN URLs and cookies belong to this session (TikTok requires it).
  const src = url.searchParams.get("src");
  let cookie = "";
  let targetRaw = url.searchParams.get("u") || "";
  if (src) {
    const source = assertSafeUrl(src);
    try {
      const page = await fetchText(source.href);
      cookie = page.cookies || "";
    } catch { /* cookies optional */ }
    try {
      const extracted = await extractMedia(source.href, null);
      const items = extracted.media || [];
      const exact = items.find((i) => i.url === targetRaw);
      const best = exact || items.find((i) => i.type === "video") || items[0];
      if (best) targetRaw = best.url;
    } catch { /* keep supplied target */ }
  }
  const target = assertSafeUrl(targetRaw);
  if (!isMediaHost(target.hostname)) {
    return json({ error: "Download proxy only serves known social media CDN hosts" }, 403);
  }
  const res = await fetch(target.href, {
    redirect: "follow",
    headers: {
      "user-agent": UA,
      accept: "video/*,image/*,*/*;q=0.8",
      referer: target.hostname.includes("tiktok") ? "https://www.tiktok.com/" : target.hostname.endsWith("twimg.com") ? "https://x.com/" : "https://www.google.com/",
      ...(cookie ? { cookie } : {}),
    },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok || !res.body) return json({ error: `Upstream returned HTTP ${res.status}` }, 502);
  const type = res.headers.get("content-type") || "application/octet-stream";
  if (!/^(video|image|audio)\//.test(type)) return json({ error: `Refusing non-media content type: ${type}` }, 415);
  const len = Number(res.headers.get("content-length") || 0);
  if (len > MAX_DOWNLOAD) return json({ error: "File exceeds 200 MB proxy cap" }, 413);
  const ext = type.includes("mp4") ? "mp4" : type.split("/")[1]?.split(";")[0] || "bin";
  const name = (url.searchParams.get("name") || `social-media.${ext}`).replace(/[^\w.-]+/g, "_");
  return new Response(res.body, {
    headers: {
      "content-type": type,
      "content-disposition": `attachment; filename="${name}"`,
      ...(len ? { "content-length": String(len) } : {}),
      "cache-control": "no-store",
    },
  });
}

const TOOLS = [
  {
    name: "extract_media",
    description: "Extract direct media URLs (video/image), title, author and thumbnail from a public TikTok, X, LinkedIn, Instagram, Facebook, YouTube, Threads or Pinterest link. Public content only.",
    inputSchema: { type: "object", properties: { url: { type: "string", description: "Social post URL" } }, required: ["url"] },
  },
  {
    name: "download_media",
    description: "Same as extract_media, plus a proxied download_url per media item that streams the file with content-disposition so the caller can fetch and attach it.",
    inputSchema: { type: "object", properties: { url: { type: "string", description: "Social post URL" } }, required: ["url"] },
  },
];

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
}

async function handleMcp(request, origin) {
  let body;
  try { body = await request.json(); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }
  const { id, method, params } = body || {};
  const reply = (result) => json({ jsonrpc: "2.0", id: id ?? null, result });
  if (method === "initialize") {
    return reply({
      protocolVersion: params?.protocolVersion || "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "social-scrape", version: "1.0.0" },
    });
  }
  if (method === "notifications/initialized" || method === "ping") {
    return method === "ping" ? reply({}) : new Response(null, { status: 202 });
  }
  if (method === "tools/list") return reply({ tools: TOOLS });
  if (method === "tools/call") {
    const name = params?.name;
    const url = params?.arguments?.url;
    if (!TOOLS.some((t) => t.name === name)) {
      return reply({ content: [{ type: "text", text: `Unknown tool: ${name}` }], isError: true });
    }
    if (!url) return reply({ content: [{ type: "text", text: "Missing required argument: url" }], isError: true });
    try {
      const result = await extractMedia(url, origin);
      return reply({ content: [{ type: "text", text: JSON.stringify(result, null, 2) }], structuredContent: result });
    } catch (e) {
      return reply({ content: [{ type: "text", text: `Error: ${e.message}` }], isError: true });
    }
  }
  return json({ jsonrpc: "2.0", id: id ?? null, error: { code: -32601, message: `Method not found: ${method}` } });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const origin = url.origin;
    if (url.pathname === "/" && request.method === "GET") {
      return json({ name: "social-scrape", status: "ok", mcp: `${origin}/mcp`, tools: TOOLS.map((t) => t.name) });
    }
    if (url.pathname === "/mcp" && request.method === "POST") return handleMcp(request, origin);
    if (url.pathname === "/download" && request.method === "GET") {
      try { return await handleDownload(url); }
      catch (e) { return json({ error: e.message }, 400); }
    }
    return json({ error: "Not found. Use GET /, POST /mcp, GET /download?u=<media url>" }, 404);
  },
};
