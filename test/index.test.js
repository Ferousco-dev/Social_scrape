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
