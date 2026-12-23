import { test } from "node:test";
import assert from "node:assert/strict";
import { detectPlatform, assertSafeUrl, isMediaHost, parseMeta, findMediaInHtml } from "../src/index.js";

test("platform detection", () => {
  assert.equal(detectPlatform("www.tiktok.com"), "tiktok");
  assert.equal(detectPlatform("vm.tiktok.com"), "tiktok");
  assert.equal(detectPlatform("x.com"), "x");
  assert.equal(detectPlatform("www.linkedin.com"), "linkedin");
  assert.equal(detectPlatform("www.instagram.com"), "instagram");
  assert.equal(detectPlatform("youtu.be"), "youtube");
  assert.equal(detectPlatform("pin.it"), "pinterest");
  assert.equal(detectPlatform("example.com"), "web");
});

test("ssrf guard", () => {
  assert.throws(() => assertSafeUrl("http://127.0.0.1/admin"));
  assert.throws(() => assertSafeUrl("http://localhost:8080"));
  assert.throws(() => assertSafeUrl("file:///etc/passwd"));
  assert.throws(() => assertSafeUrl("not a url"));
  assert.equal(assertSafeUrl("https://www.tiktok.com/@a/video/1").hostname, "www.tiktok.com");
});

test("media host allowlist", () => {
  assert.equal(isMediaHost("v16-webapp-prime.tiktokcdn.com"), true);
  assert.equal(isMediaHost("video.twimg.com"), true);
  assert.equal(isMediaHost("evil.example.com"), false);
});

test("meta parsing", () => {
  const html = `<title>Hi &amp; bye</title>
    <meta property="og:title" content="A post">
    <meta content="https://cdn.example/v.mp4" property="og:video">
    <meta name="twitter:image" content="https://img.example/x.jpg">`;
  const meta = parseMeta(html);
  assert.equal(meta["og:title"], "A post");
  assert.equal(meta["og:video"], "https://cdn.example/v.mp4");
  assert.equal(meta["twitter:image"], "https://img.example/x.jpg");
});

test("media in html", () => {
  const html = `{"playAddr":"https:\\u002F\\u002Fv16.tiktokcdn.com\\u002Fabc?x=1\\u0026y=2"}
    https://video.twimg.com/ext_tw_video/1/pu/vid/720x1280/abc.mp4?tag=12
    https://pbs.twimg.com/media/XYZ.jpg`;
  const found = findMediaInHtml(html);
  assert.ok(found.some((f) => f.type === "video" && f.url.includes("twimg.com")));
  assert.ok(found.some((f) => f.type === "image"));
});

import { parseXStatus, syndicationToken, parseSyndication, parseFxTwitter, parseVxTwitter } from "../src/index.js";

test("x status parsing and syndication token", () => {
  assert.deepEqual(parseXStatus("https://x.com/willismallz/status/2135475714430292441"), { user: "willismallz", id: "2135475714430292441" });
  assert.deepEqual(parseXStatus("https://twitter.com/i/status/123"), { user: null, id: "123" });
  assert.equal(parseXStatus("https://x.com/home"), null);
  const token = syndicationToken("2135475714430292441");
  assert.ok(token.length > 3 && !token.includes(".") && !token.includes("0"));
});

test("syndication parsing picks highest bitrate mp4", () => {
  const r = parseSyndication({
    text: "hello", user: { name: "Will", screen_name: "willismallz" },
    mediaDetails: [{
      type: "video", media_url_https: "https://pbs.twimg.com/ext_tw_video_thumb/1.jpg",
      video_info: { variants: [
        { bitrate: 832000, content_type: "video/mp4", url: "https://video.twimg.com/low.mp4" },
        { content_type: "application/x-mpegURL", url: "https://video.twimg.com/stream.m3u8" },
        { bitrate: 2176000, content_type: "video/mp4", url: "https://video.twimg.com/high.mp4" },
      ]},
    }, { type: "photo", media_url_https: "https://pbs.twimg.com/media/abc.jpg" }],
  });
  assert.equal(r.author, "Will");
  assert.equal(r.title, "hello");
  assert.equal(r.media[0].url, "https://video.twimg.com/high.mp4");
  assert.equal(r.media[0].quality, "2176kbps");
  assert.equal(r.media[1].type, "image");
  assert.ok(r.thumbnail.includes("pbs.twimg.com"));
});

test("fxtwitter parsing", () => {
  const r = parseFxTwitter({ code: 200, tweet: {
    text: "a clip", author: { name: "Will", screen_name: "willismallz" },
    media: {
      videos: [{ url: "https://video.twimg.com/v.mp4", thumbnail_url: "https://pbs.twimg.com/t.jpg", width: 720, height: 1280 }],
      photos: [{ url: "https://pbs.twimg.com/media/p.jpg" }],
    },
  }});
  assert.equal(r.media.length, 2);
  assert.equal(r.media[0].type, "video");
  assert.equal(r.media[0].quality, "720x1280");
  assert.equal(r.author, "Will");
});

test("vxtwitter parsing", () => {
  const r = parseVxTwitter({
    text: "a clip", user_name: "Will",
    media_extended: [{ type: "video", url: "https://video.twimg.com/v.mp4", thumbnail_url: "https://pbs.twimg.com/t.jpg", size: { width: 720, height: 1280 } }],
  });
  assert.equal(r.media[0].url, "https://video.twimg.com/v.mp4");
  assert.equal(r.media[0].type, "video");
  const fallback = parseVxTwitter({ mediaURLs: ["https://video.twimg.com/x.mp4"] });
  assert.equal(fallback.media[0].type, "video");
});
