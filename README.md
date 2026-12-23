<p align="center">
  <img src="assets/header-logo-v2.svg" alt="Social Scrape logo with Muse badge" width="180">
</p>

<h1 align="center">social scrape</h1>

<p align="center">
  <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white">
  <img alt="MCP" src="https://img.shields.io/badge/MCP-Streamable_HTTP-000000">
  <img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-ES_modules-F7DF1E?logo=javascript&logoColor=black">
  <img alt="14 tests" src="https://img.shields.io/badge/tests-14_passing-0A2457">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-blue">
</p>

<p align="center"><b>Send a social link. Get the media file back.</b></p>

TikTok, X, LinkedIn, Instagram and the rest all make saving a public video
harder than it should be. social scrape is a Cloudflare Worker that is also an
MCP server: an agent sends it a post link, it extracts the direct media URLs
at the quality you asked for, and streams the file back through its own proxy
so the agent can attach it in chat.

<p align="center">
  <a href="#how-it-works">How it works</a> ·
  <a href="#mcp-tools">MCP tools</a> ·
  <a href="#supported-platforms">Platforms</a> ·
  <a href="#honest-limits">Limits</a> ·
  <a href="#local-dev">Local dev</a>
</p>

<sub>Public posts only. No login bypass, no private content, no DRM.</sub>

## How it works

1. **You send a link.** A TikTok, X, LinkedIn or other social post URL, short
   links included.
2. **The Worker extracts.** Public oEmbed, page meta tags, and platform
   fallbacks (Twitter syndication, FxTwitter, VxTwitter for X) find the direct
   media URLs and every quality variant on offer.
3. **You pick the quality.** `best`, `1080`, `720`, `480`, `360` or
   `smallest`. No quality named means best.
4. **The file streams back.** The download proxy re-extracts inside the
   Worker, which signed CDN URLs require, and serves the file as an
   attachment.

Deploy your own copy, then point your MCP client at
`https://<your-worker>.workers.dev/mcp`. No live endpoint is published here
on purpose: whoever deploys it owns the endpoint.

## Endpoints

- `GET /` health check, lists tools
- `POST /mcp` MCP JSON-RPC: `initialize`, `tools/list`, `tools/call`
- `GET /download?u=<encoded media url>&name=<filename>` streams a media file
  with `content-disposition: attachment`. Only known social CDN hosts, only
  video/image/audio content types, 200 MB cap.

## MCP tools

- `extract_media { url, quality? }` returns platform, title, author, thumbnail,
  direct media URLs with type, `formats` variants per media item when known
  (url, width, height, bitrate, label, selected flag), and honest notes when a
  platform blocks extraction.
- `download_media { url, quality? }` same, plus a proxied `download_url` per
  media item pointing at the selected quality.
- `list_formats { url }` variants only, no download.

Quality: `best` (default), `smallest`, or a target `1080` / `720` / `480` /
`360` (numeric height also accepted). Numeric targets match the short side, so
720 means 720x1280 portrait or 1280x720 landscape; closest at or below wins,
else the lowest above. X variants come from syndication/FxTwitter format lists;
TikTok variants are labelled by bitrate when the CDN URL carries it.

## Supported platforms

TikTok (public oEmbed plus page parse for playAddr), X/Twitter (oEmbed, then
public fallbacks in order: Twitter syndication endpoint with computed token,
FxTwitter API, VxTwitter API, then page parse for video variants and images;
all mp4 variants kept as formats, sorted by bitrate, media from video.twimg.com / pbs.twimg.com), LinkedIn, Instagram, Facebook,
Threads, Pinterest (og:video / og:image / twitter:player:stream meta parse),
YouTube (metadata and thumbnail only, no stream extraction).

## Honest limits

- Public content only. No login bypass, no private posts, no DRM circumvention.
- LinkedIn usually requires login and often blocks scraping; expect metadata
  at best.
- X often serves a login wall to datacenter IPs; syndication, FxTwitter and
  VxTwitter public fallbacks cover most public posts, but any of them can
  rate limit or block, and private or age-gated posts stay out of reach.
- Instagram and Facebook frequently block datacenter requests.
- Short links (vm.tiktok.com, t.co, pin.it) are followed via redirects.
- SSRF guard: http/https only, IP and localhost hosts blocked, page fetch
  capped at 2.5 MB and 15 seconds.

## Auth tradeoff (MVP)

The MCP endpoint is public, guarded by platform/CDN allowlists and size caps,
because a bearer token that only exists as a Worker secret cannot be presented
by the Muse client without storing the raw token somewhere. Next step: add
token auth once the client can present a vault-held credential, or put the
Worker behind Cloudflare Access.

## Local dev

```sh
npm test
npx wrangler dev
npx wrangler deploy
```

No secrets in this repo. `wrangler.toml` carries no account id.

## License

MIT

The Muse mark in the header badge belongs to Meta. It is shown only to
indicate that this MCP server connects to Muse.
