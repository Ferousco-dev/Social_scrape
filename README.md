# Social_scrape

Send a TikTok, LinkedIn, X or other social link, get the media file back.

Repo: https://github.com/Ferousco-dev/Social_scrape
Live Worker: https://social-scrape.ferouslos6.workers.dev
MCP endpoint: https://social-scrape.ferouslos6.workers.dev/mcp

A Cloudflare Worker that is also an MCP server (Streamable HTTP). Muse calls it,
extracts direct media URLs from the public post page, downloads the file through
the Worker proxy, and attaches it in chat.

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
