import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = process.cwd();
const PORT = 4173;
const HOST = "127.0.0.1";
const baseURL = `http://${HOST}:${PORT}`;
const errors = [];

function fail(message) {
  errors.push(message);
  console.error(`ERROR: ${message}`);
}

function check(condition, message) {
  if (!condition) fail(message);
}

function contentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return ({
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".mp3": "audio/mpeg"
  })[ext] || "application/octet-stream";
}

function safeFilePath(urlPath) {
  let pathname;
  try {
    pathname = decodeURIComponent(urlPath.split("?")[0]);
  } catch {
    return null;
  }
  if (pathname === "/") pathname = "/index.html";
  if (pathname === "/favicon.ico") return "__favicon__";
  const relative = path.posix.normalize(pathname).replace(/^\/+/, "");
  if (!relative || relative.startsWith("..") || relative.includes("/../")) return null;
  const full = path.join(root, relative);
  if (!full.startsWith(root + path.sep) && full !== root) return null;
  return full;
}

const server = http.createServer((req, res) => {
  const filePath = safeFilePath(req.url || "/");
  if (filePath === "__favicon__") {
    res.writeHead(204, { "Cache-Control": "public, max-age=86400" });
    res.end();
    return;
  }
  if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const body = fs.readFileSync(filePath);
  const relative = `/${path.relative(root, filePath).split(path.sep).join("/")}`;
  const headers = {
    "Content-Type": contentType(filePath),
    "Content-Length": String(body.length)
  };
  if (relative.startsWith("/assets/build/")) {
    headers["Cache-Control"] = "public, max-age=31536000, immutable";
  } else if (relative === "/index.html" || relative.startsWith("/data/")) {
    headers["Cache-Control"] = "no-cache";
  }
  res.writeHead(200, headers);
  res.end(body);
});

function listen() {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, HOST, resolve);
  });
}

function closeServer() {
  return new Promise((resolve) => server.close(resolve));
}

async function waitForTitle(page, text) {
  await page.locator(".page-title", { hasText: text }).waitFor({ state: "visible", timeout: 4000 });
  await page.locator(".loading-state").waitFor({ state: "detached", timeout: 4000 }).catch(() => {});
}

async function navigationMetrics(page) {
  return page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    const resources = performance.getEntriesByType("resource").map((r) => ({
      name: r.name,
      initiatorType: r.initiatorType,
      transferSize: r.transferSize,
      encodedBodySize: r.encodedBodySize,
      decodedBodySize: r.decodedBodySize,
      duration: r.duration
    }));
    return {
      domContentLoaded: nav ? nav.domContentLoadedEventEnd : null,
      load: nav ? nav.loadEventEnd : null,
      resources
    };
  });
}

function pathname(url) {
  try { return new URL(url).pathname; } catch { return url; }
}

await listen();
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const requestPaths = [];

  page.on("request", (req) => requestPaths.push(pathname(req.url())));
  page.on("requestfailed", (req) => fail(`request failed: ${req.method()} ${req.url()} (${req.failure()?.errorText || "unknown"})`));
  page.on("pageerror", (err) => fail(`page runtime error: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") fail(`console error: ${msg.text()}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) fail(`HTTP ${response.status()}: ${response.url()}`);
  });

  await page.goto(`${baseURL}/#/`, { waitUntil: "domcontentloaded", timeout: 10000 });
  await waitForTitle(page, "篇章目錄");
  const homeReadyMs = await page.evaluate(() => performance.now());
  await page.waitForLoadState("load", { timeout: 10000 });
  const mapCount = await page.locator(".map-card").count();
  check(await page.locator(".chapter-card").count() === 16, "modern chapter grid should include sixteen cards");
  check(await page.locator(".chapter-art .bookplate-illustration").count() === 16, "illustrations are retained across all sixteen cards");
  const gourdArtwork = await page.locator('a[href="#/unit/xiaoyaoyou"] .bookplate-illustration use').getAttribute("href");
  check(gourdArtwork === "/assets/brand/bookplate-scenes-v4.svg#art-gourd", "Xiaoyaoyou should feature a complete gourd drawing");
  const gourdSprite = await page.request.get(`${baseURL}/assets/brand/bookplate-scenes-v4.svg`);
  check(gourdSprite.ok() && (await gourdSprite.text()).includes('id="art-gourd"'), "gourd asset should be accessible to the browser");
  const spriteText = await gourdSprite.text();
  for (const artworkName of ["bamboo","fish","books","horse","scroll","standard","peaks","tower","fortress","pines","wine","terrace","cliffs","leaves","lanterns"]) {
    check(spriteText.includes('id="art-' + artworkName + '"'), 'Missing approved redraw: ' + artworkName);
  }
  for (const [unitId, artId] of [
    ["lunyu-renxiaojunzi","bamboo"],["yu-wo-suoyu","fish"],["quanxue","books"],
    ["lianpo-linxiangru","horse"],["shishuo","scroll"],["chushibiao","standard"],
    ["shide-xishan-yanyouji","peaks"],["yueyanglouji","tower"],["liuguolun","fortress"],
    ["shanju-qiuming","pines"],["yuexia-duzhuo","wine"],["denglou","terrace"],
    ["niannujiao-chibihuaigu","cliffs"],["shengshengman-qiuqing","leaves"],["qingyu'an-yuanxi","lanterns"]]) {
    const href = await page.locator('a[href="#/unit/' + unitId + '"] .bookplate-illustration use').getAttribute("href");
    check(href === "/assets/brand/bookplate-scenes-v4.svg#art-" + artId, 'Wrong illustration for ' + unitId);
  }
  check(await page.locator(".bookcase-plank").count() === 0, "antique bookshelf props should be removed");
  check(await page.locator(".chapter-grid").count() === 1, "chapter cards should use the modern responsive grid");
  check(mapCount === 16, `home should render 16 curriculum cards, got ${mapCount}`);

  const cold = await navigationMetrics(page);
  const coldScripts = cold.resources.filter((r) => r.initiatorType === "script").map((r) => pathname(r.name));
  check(coldScripts.length === 3, `home should request exactly 3 bootstrap scripts, got ${coldScripts.length}: ${coldScripts.join(", ")}`);
  check(coldScripts.every((p) => /^\/assets\/build\/(progress|router|app)\.[0-9a-f]{12}\.js$/.test(p)), `home bootstrap scripts must be fingerprinted progress/router/app assets: ${coldScripts.join(", ")}`);
  for (const heavy of ["content-renderer", "question-engine", "memorisation-engine"]) {
    check(!coldScripts.some((p) => p.includes(heavy)), `${heavy} must not load on the home route`);
  }
  const eagerJsEncoded = cold.resources
    .filter((r) => r.initiatorType === "script" && coldScripts.includes(pathname(r.name)))
    .reduce((sum, r) => sum + r.encodedBodySize, 0);
  check(eagerJsEncoded <= 50000, `browser-observed eager JavaScript budget exceeded: ${eagerJsEncoded} bytes > 50000`);
  check((cold.domContentLoaded ?? Infinity) <= 2500, `DOMContentLoaded too slow on local smoke server: ${cold.domContentLoaded}ms > 2500ms`);
  check((cold.load ?? Infinity) <= 3000, `load event too slow on local smoke server: ${cold.load}ms > 3000ms`);
  check(homeReadyMs <= 1500, `home did not become visibly ready within 1500ms (took ${Math.round(homeReadyMs)}ms)`);

  await page.reload({ waitUntil: "networkidle", timeout: 10000 });
  await waitForTitle(page, "篇章目錄");
  check(await page.locator('link[rel="icon"][href="/assets/brand/wenmai-flow.svg"]').count() === 1, "launch shell should expose the Wenmai favicon");
  const launchMeta = await page.evaluate(() => ({
    canonical: document.querySelector('link[rel="canonical"]')?.href || "",
    ogTitle: document.querySelector('meta[property="og:title"]')?.content || "",
    ogImage: document.querySelector('meta[property="og:image"]')?.content || "",
    theme: document.querySelector('meta[name="theme-color"]')?.content || "",
    chapterCurrent: document.querySelector('[data-nav="chapters"]')?.getAttribute('aria-current') || ""
  }));
  check(launchMeta.canonical.endsWith('/'), "launch shell should expose a canonical URL");
  check(launchMeta.ogTitle.includes("文脈"), "Open Graph title should carry the Wenmai brand");
  check(launchMeta.ogImage.endsWith('/assets/brand/wenmai-share.png'), "Open Graph image should point at the Wenmai share card");
  check(launchMeta.theme.toLowerCase() === '#193a56', "theme-color should match the Wenmai navy");
  check(launchMeta.chapterCurrent === 'page', "home route should mark the chapter navigation as current");
  check(await page.locator('.brand-mark-image').count() === 1, "header should render the Wenmai brand mark");
  check(await page.evaluate(() => fetch('/assets/brand/wenmai-flow.svg').then((r) => r.ok).catch(() => false)), "Wenmai brand mark asset should be fetchable");
  check(await page.evaluate(() => fetch('/assets/brand/wenmai-share.png').then((r) => r.ok).catch(() => false)), "Wenmai share image should be fetchable");
  const warm = await navigationMetrics(page);
  const warmVersioned = warm.resources.filter((r) => pathname(r.name).startsWith("/assets/build/"));
  const warmTransferred = warmVersioned.reduce((sum, r) => sum + r.transferSize, 0);
  check(warmTransferred <= 5000, `fingerprinted CSS/JS should be served from browser cache on warm reload; transferred ${warmTransferred} bytes`);

  await page.evaluate(() => { window.location.hash = "#/unit/yueyanglouji"; });
  await waitForTitle(page, "《岳陽樓記》");
  const articleCardArtwork = page.locator(".unit-feature-reading .unit-feature-art .bookplate-illustration use");
  check(await articleCardArtwork.count() === 1, "reading feature card should show the unit SVG artwork");
  check(await articleCardArtwork.getAttribute("href") === "/assets/brand/bookplate-scenes-v4.svg#art-tower", "Yueyanglouji reading card should use the tower artwork");
  check(await page.locator(".unit-feature-reading .unit-feature-symbol").count() === 0, "reading feature card must no longer show the character 文");
  check(requestPaths.filter((p) => /\/content-renderer\.[0-9a-f]{12}\.js$/.test(p)).length === 1, "content renderer should load exactly once when first entering a content route");

  await page.evaluate(() => { window.location.hash = "#/unit/yueyanglouji/text"; });
  await waitForTitle(page, "文章內容");
  check(await page.locator(".reader-shell").count() === 1, "text route should render the dedicated reader workspace");
  check(await page.locator(".reader-paper").count() === 1, "reader should expose a focused reading paper surface");
  const readerTabs = page.locator(".reader-nav [role=\"tab\"]");
  check(await readerTabs.count() === 5, "Yueyang reader should expose five paragraph navigation tabs");
  const firstReaderLabel = await page.locator("#reader-section-title").textContent();
  await page.locator("#reader-next-btn").click();
  const secondReaderLabel = await page.locator("#reader-section-title").textContent();
  check(firstReaderLabel !== secondReaderLabel, "reader next control should advance the visible section");
  await readerTabs.first().click();
  const term = page.locator("button.term").first();
  await term.waitFor({ state: "visible", timeout: 4000 });
  await term.click();
  await page.locator('.annotation-popover[role="dialog"]').waitFor({ state: "visible", timeout: 2000 });
  await page.keyboard.press("Escape");
  check(await term.evaluate((el) => document.activeElement === el), "closing an annotation with Escape should restore focus to the triggering term");
  check(requestPaths.filter((p) => /\/content-renderer\.[0-9a-f]{12}\.js$/.test(p)).length === 1, "content renderer should stay single-loaded across content routes");

  await page.evaluate(() => { window.location.hash = "#/unit/yueyanglouji/words"; });
  await waitForTitle(page, "字詞與句式");
  check(await page.locator(".study-page-shell.words-study").count() === 1, "words route should render the shared study workspace");
  check(await page.locator("[data-word-card]").count() > 10, "words route should render the annotation bank as study cards");
  check(await page.locator("[data-word-card]:visible").count() === 12, "large word banks should initially show a focused set of twelve cards");
  await page.locator("#word-expand-btn").click();
  check(await page.locator("[data-word-card]:visible").count() > 12, "word bank expand control should reveal the remaining cards");
  await page.locator("#word-expand-btn").click();
  await page.locator("#word-filter").fill("謫守");
  check(await page.locator("[data-word-card]:visible").count() >= 1, "word search should filter the visible annotation cards");
  await page.locator("#word-filter").fill("");

  await page.evaluate(() => { window.location.hash = "#/unit/yueyanglouji/comprehension"; });
  await waitForTitle(page, "文章內容");
  check(await page.locator(".reader-shell").count() === 1, "legacy comprehension bookmarks should open the article content instead");
  check(await page.evaluate(() => location.hash.endsWith("/text")), "legacy comprehension route should normalize to article content");

  await page.evaluate(() => { window.location.hash = "#/unit/yueyanglouji/analysis"; });
  await waitForTitle(page, "結構與鑒賞");
  check(await page.locator(".analysis-flow-node").count() >= 5, "analysis route should render the structural flow");
  check(await page.locator(".analysis-compare-card").count() >= 1, "analysis route should render comparison evidence when available");

  await page.evaluate(() => { window.location.hash = "#/unit/yueyanglouji/theme"; });
  await waitForTitle(page, "主旨與思考");
  check(await page.locator(".theme-core-panel").count() === 1, "theme route should render the core-idea panel");
  check(await page.locator("#theme-reflection").count() === 1, "theme route should preserve the personal reflection editor");

  await page.evaluate(() => { window.location.hash = "#/unit/yueyanglouji/words/quiz"; });
  await page.locator(".q-stem").first().waitFor({ state: "visible", timeout: 5000 });
  check(requestPaths.filter((p) => /\/question-engine\.[0-9a-f]{12}\.js$/.test(p)).length === 1, "question engine should load exactly once when first entering a quiz route");
  const submit = page.locator("#submit-btn");
  await submit.waitFor({ state: "visible", timeout: 2000 });
  await submit.click();
  await page.locator("#reveal-slot .reveal-panel").waitFor({ state: "visible", timeout: 2000 });
  const savedProgress = await page.evaluate(() => localStorage.getItem("ccsl_progress_v1"));
  check(!!savedProgress, "submitting a real browser quiz answer should persist local progress");

  await page.evaluate(() => { window.location.hash = "#/unit/yueyanglouji/progress"; });
  await waitForTitle(page, "待修正");
  check(await page.locator(".unit-progress-hero").count() === 1, "unit progress should render the learning-decision hero");
  check(await page.locator(".evidence-strip").count() === 1, "unit progress should render an evidence summary strip");

  await page.evaluate(() => { window.location.hash = "#/overview"; });
  await page.locator(".overview-hero").waitFor({ state: "visible", timeout: 5000 });
  check(await page.locator(".priority-stack").count() === 1, "cross-unit overview should render priority learning actions");
  check(await page.locator('[data-nav="overview"][aria-current="page"]').count() === 1, "overview route should expose an active header navigation state");

  await page.evaluate(() => { window.location.hash = "#/not-a-real-route"; });
  await page.locator(".launch-state.is-not-found").waitFor({ state: "visible", timeout: 3000 });
  check(await page.locator(".launch-state-code", { hasText: "404" }).count() === 1, "unknown routes should render the branded 404 state");
  await page.evaluate(() => App.renderLoading("測試內容"));
  check(await page.locator(".launch-loading .loading-mark").count() === 1, "loading state should render the branded loading treatment");
  await page.evaluate(() => App.renderFatalError("測試錯誤"));
  check(await page.locator(".launch-state.is-error").count() === 1, "fatal errors should render the branded recovery state");

  await page.evaluate(() => { window.location.hash = "#/unit/yueyanglouji/memorisation"; });
  await waitForTitle(page, "背誦精華");
  check(requestPaths.filter((p) => /\/memorisation-engine\.[0-9a-f]{12}\.js$/.test(p)).length === 1, "memorisation engine should load exactly once when first entering memorisation");
  await page.locator('[data-tab="cloze"]').click();
  await page.locator("#cloze-check-btn").waitFor({ state: "visible", timeout: 3000 });

  // Search runs in its own page so core-route lazy-load counts stay independent.
  // A cached shell may reference files missing during a deployment.
  const recoveryPage = await context.newPage();
  await recoveryPage.route(/\/assets\/build\/text-search(-style)?\.[a-f0-9]{12}\.(css|js)$/, route => route.abort());
  await recoveryPage.goto(`${baseURL}/#/search?view=compare`, { waitUntil: "networkidle" });
  await recoveryPage.locator(".sense-quick").waitFor({ timeout: 4000 });
  check(await recoveryPage.locator("link[href*='css/text-search.css']").count() === 1, "search stylesheet fallback");
  await recoveryPage.close();
  const searchPage = await context.newPage();
  searchPage.on("pageerror", (error) => fail(`search runtime error: ${error.message}`));
  await searchPage.goto(`${baseURL}/#/search`, { waitUntil: "networkidle" });
  await waitForTitle(searchPage, "字詞");
  await searchPage.locator("#vocab-unit").waitFor();
  check(await searchPage.locator(".vocab-section tbody tr").count() === 550, "complete DSE vocabulary table");
  for (const [kind, count] of [["original",329],["added",221],["exam",28],["focus",196],["all",550]]) {
    await searchPage.click(`[data-kind="${kind}"]`);
    check(await searchPage.locator(".vocab-section tbody tr").count() === count, "vocabulary filter " + kind);
  }
  await searchPage.getByRole("link", {name:"一詞多義",exact:true}).click();
  await searchPage.selectOption("#sense-word","顧");
  check(await searchPage.locator(".sense-row").count() === 4, "顧 has four contextual senses");
  await searchPage.click("#sense-mask");
  await searchPage.locator(".sense-meaning summary").first().click();
  check(await searchPage.locator(".sense-row details[open]").count() === 1, "reveal one sense");
  await searchPage.getByRole("link", {name:"篇章字詞表",exact:true}).click();
  await searchPage.selectOption("#vocab-unit", "chushibiao");
  check(await searchPage.locator(".vocab-section tbody tr").count() === 78, "individual chapter filtering");
  await searchPage.fill("#vocab-filter", "志氣");
  await searchPage.click("#vocab-hide");
  await searchPage.locator("#vocab-list summary").first().click();
  check(await searchPage.locator("#vocab-list details[open]").count() === 1, "reveal a single gloss");
  await searchPage.getByRole("link", { name: "跨篇章搜尋", exact: true }).click();
  await searchPage.locator("#text-search-query").waitFor();
  const recordsBeforeSearch = await searchPage.evaluate(() => JSON.stringify(localStorage));
  check(await searchPage.locator('input[name="unit"]:checked').count() === 16, "search defaults to all sixteen works");
  check(await searchPage.evaluate(() => !performance.getEntriesByType("resource").some((r) => /\/units\/.*\/text\.json/.test(r.name))), "empty search must not preload source texts");
  await searchPage.getByRole("button", { name: "故", exact: true }).click();
  await searchPage.locator("#text-search-status", { hasText: "已搜尋 16 / 16 篇" }).waitFor();
  check(await searchPage.locator(".text-search-group").count() === 8, "故 should be grouped under eight works");
  await searchPage.getByRole("button", { name: "清除選擇", exact: true }).click();
  check((await searchPage.locator("#text-search-status").innerText()).includes("至少勾選一篇"), "zero selected works must be explicit");
  await searchPage.getByRole("checkbox", { name: "廉頗藺相如列傳（節錄）", exact: true }).check();
  await searchPage.getByRole("checkbox", { name: "六國論", exact: true }).check();
  await searchPage.locator("#text-search-status", { hasText: "已搜尋 2 / 2 篇" }).waitFor();
  check(await searchPage.locator(".text-search-group").count() === 2, "custom scope must exclude all unselected works");
  check((await searchPage.locator("#text-search-status").innerText()).includes("共 10 次"), "two-work occurrence count must match source texts");
  const lianpoRows = searchPage.locator("#text-search-group-lianpo-linxiangru .text-search-row");
  check((await lianpoRows.filter({ hasText: "一璧之故逆" }).innerText()).includes("原因、緣故"), "noun 故 keeps its own gloss");
  check((await lianpoRows.filter({ hasText: "故臣復取璧" }).innerText()).includes("因此。"), "conjunction 故 keeps its own gloss");
  check(await searchPage.evaluate(() => JSON.stringify(localStorage)) === recordsBeforeSearch, "search must not alter saved learning records");
  await searchPage.reload({ waitUntil: "networkidle" });
  await searchPage.locator("#text-search-status", { hasText: "已搜尋 2 / 2 篇" }).waitFor();
  check(await searchPage.locator('input[name="unit"]:checked').count() === 2, "URL reload restores custom scope");
  await searchPage.locator("#text-search-group-liuguolun .text-search-row").last().getByRole("link", { name: "查看原段" }).click();
  await searchPage.locator("#reader-section-title", { hasText: "第5段" }).waitFor();
  check(await searchPage.locator('#reader-tab-4[aria-selected="true"]').count() === 1, "source links open the exact paragraph");
  await searchPage.goBack();
  await searchPage.locator("#text-search-status", { hasText: "已搜尋 2 / 2 篇" }).waitFor();
  await searchPage.getByRole("searchbox", { name: "搜尋字詞", exact: true }).fill("找不到的字詞");
  await searchPage.getByRole("button", { name: "搜尋", exact: true }).click();
  await searchPage.locator(".text-search-empty").waitFor();
  check(await searchPage.locator(".text-search-group").count() === 0, "no matches must remove old results");

  const unavailable = "**/data/units/chushibiao/text.json";
  const failText = (route) => route.fulfill({ status: 503, body: "Temporarily unavailable" });
  await searchPage.route(unavailable, failText);
  await searchPage.goto(`${baseURL}/#/search?q=故&units=chushibiao,liuguolun`, { waitUntil: "networkidle" });
  await searchPage.reload({ waitUntil: "networkidle" });
  await searchPage.locator("#text-search-status", { hasText: "部分結果" }).waitFor();
  check(await searchPage.locator(".text-search-warning").count() === 1, "partial source failure must not appear as complete results");
  await searchPage.getByRole("checkbox", { name: "六國論", exact: true }).uncheck();
  await searchPage.locator("#text-search-status", { hasText: "暫時無法完成搜尋" }).waitFor();
  await searchPage.unroute(unavailable, failText);
  await searchPage.getByRole("button", { name: "重試載入", exact: true }).click();
  await searchPage.locator("#text-search-status", { hasText: "已搜尋 1 / 1 篇" }).waitFor();
  check(await searchPage.locator(".text-search-warning").count() === 0, "retry recovers failed text requests");
  for (const width of [320, 390, 768, 1024, 1440]) {
    await searchPage.setViewportSize({ width, height: 844 });
    check(await searchPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `search layout overflows at ${width}px`);
  }
  await searchPage.close();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { window.location.hash = "#/"; });
  await waitForTitle(page, "篇章目錄");
  const homeOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(homeOverflow <= 1, `mobile home has horizontal overflow of ${homeOverflow}px`);
  check(await page.locator('.header-nav').count() === 1, "mobile shell should retain compact primary navigation");
  const headerOverflow = await page.evaluate(() => document.querySelector('.header-inner').scrollWidth - document.querySelector('.header-inner').clientWidth);
  check(headerOverflow <= 1, `mobile header has horizontal overflow of ${headerOverflow}px`);
  await page.evaluate(() => { window.location.hash = "#/unit/yueyanglouji/text"; });
  await page.locator(".reader-shell").waitFor({ state: "visible", timeout: 5000 });
  const readerOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(readerOverflow <= 1, `mobile reader has horizontal overflow of ${readerOverflow}px`);
  const contentStudyRoutes = [
    ["#/unit/yueyanglouji/words", ".words-study", "words"],
    ["#/unit/yueyanglouji/analysis", ".analysis-study", "analysis"],
    ["#/unit/yueyanglouji/theme", ".theme-study", "theme"]
  ];
  for (const [route, selector, label] of contentStudyRoutes) {
    await page.evaluate((hash) => { window.location.hash = hash; }, route);
    await page.locator(selector).waitFor({ state: "visible", timeout: 5000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 1, `mobile ${label} study page has horizontal overflow of ${overflow}px`);
  }
  await page.evaluate(() => { window.location.hash = "#/unit/yueyanglouji/words/quiz"; });
  await page.locator(".q-stem").first().waitFor({ state: "visible", timeout: 5000 });
  const quizOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(quizOverflow <= 1, `mobile quiz has horizontal overflow of ${quizOverflow}px`);
  await page.evaluate(() => { window.location.hash = "#/unit/yueyanglouji/progress"; });
  await page.locator(".unit-progress-hero").waitFor({ state: "visible", timeout: 5000 });
  const progressOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(progressOverflow <= 1, `mobile unit progress has horizontal overflow of ${progressOverflow}px`);
  await page.evaluate(() => { window.location.hash = "#/overview"; });
  await page.locator(".overview-hero").waitFor({ state: "visible", timeout: 5000 });
  const overviewOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(overviewOverflow <= 1, `mobile cross-unit overview has horizontal overflow of ${overviewOverflow}px`);

  console.log(`Browser smoke metrics: home ready ${Math.round(homeReadyMs)}ms; DOMContentLoaded ${Math.round(cold.domContentLoaded || 0)}ms; load ${Math.round(cold.load || 0)}ms; eager JS ${eagerJsEncoded} encoded bytes; warm fingerprinted transfer ${warmTransferred} bytes.`);
  console.log(`Browser smoke routes passed: home → unit → reader → three content-study pages → quiz submit → progress → memorisation; mobile overflow checks passed.`);

  await context.close();
} finally {
  if (browser) await browser.close();
  await closeServer();
}

if (errors.length) {
  console.error(`Browser smoke failed with ${errors.length} error(s).`);
  process.exit(1);
}

console.log("Real-browser smoke and performance contract passed.");
