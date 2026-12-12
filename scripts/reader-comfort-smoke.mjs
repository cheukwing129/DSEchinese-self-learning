import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const root = process.cwd();
const HOST = "127.0.0.1";
const PORT = 4178;
const baseURL = `http://${HOST}:${PORT}`;
const failures = [];

function check(condition, message) {
  if (!condition) {
    failures.push(message);
    console.error(`ERROR: ${message}`);
  }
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
  try { pathname = decodeURIComponent(urlPath.split("?")[0]); } catch { return null; }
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
  if (filePath === "__favicon__") { res.writeHead(204); res.end(); return; }
  if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  const body = fs.readFileSync(filePath);
  res.writeHead(200, { "Content-Type": contentType(filePath), "Content-Length": String(body.length) });
  res.end(body);
});

const listen = () => new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(PORT, HOST, resolve);
});
const closeServer = () => new Promise((resolve) => server.close(resolve));

await listen();
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });

  page.on("pageerror", (err) => check(false, `page runtime error: ${err.message}`));
  page.on("console", (msg) => { if (msg.type() === "error") check(false, `console error: ${msg.text()}`); });
  page.on("requestfailed", (req) => check(false, `request failed: ${req.method()} ${req.url()}`));

  await page.goto(`${baseURL}/#/unit/yueyanglouji/text`, { waitUntil: "domcontentloaded", timeout: 10000 });
  await page.locator(".reader-shell").waitFor({ state: "visible", timeout: 5000 });
  await page.locator(".reader-comfort-panel").waitFor({ state: "visible", timeout: 5000 });

  const original = await page.locator(".text-passage").allTextContents();
  await page.locator('[data-mode="plain"]').click();
  check(await page.locator(".reader-passage .term, .reader-passage .para-summary").count() === 0, "plain reading hides all glosses and summaries");
  await page.locator('[data-mode="review"]').click();
  await page.locator(".review-glosses > summary").first().click();
  check(await page.locator(".review-glosses details summary").first().isVisible(), "review should offer self-check prompts");
  await page.locator('[data-mode="study"]').click();
  check(await page.locator(".text-passage .term").count() > 0, "study restores clickable words");
  check(JSON.stringify(original) === JSON.stringify(await page.locator(".text-passage").allTextContents()), "switching modes preserves the passage");

  const baseline = await page.locator(".text-passage").first().evaluate((el) => {
    const style = getComputedStyle(el);
    return { fontSize: parseFloat(style.fontSize), lineHeight: parseFloat(style.lineHeight) };
  });

  for (let i = 0; i < 3; i++) await page.locator('[data-reader-control="font"][data-delta="1"]').click();
  await page.locator('[data-reader-control="line"][data-delta="1"]').click();
  await page.waitForFunction(() => document.querySelector(".reader-shell")?.dataset.readerFont === "30" && document.querySelector(".reader-shell")?.dataset.readerLine === "2");
  check(await page.locator('[data-reader-control="font"][data-delta="1"]').isDisabled(), "font increase should stop at 30px");
  check(await page.locator('[data-reader-control="line"][data-delta="1"]').isDisabled(), "line-height increase should stop at 2.0");

  const enlarged = await page.locator(".text-passage").first().evaluate((el) => {
    const style = getComputedStyle(el);
    return { fontSize: parseFloat(style.fontSize), lineHeight: parseFloat(style.lineHeight) };
  });
  check(enlarged.fontSize > baseline.fontSize, `large reader font should exceed baseline (${enlarged.fontSize} <= ${baseline.fontSize})`);
  check(enlarged.lineHeight > baseline.lineHeight, `relaxed line height should exceed baseline (${enlarged.lineHeight} <= ${baseline.lineHeight})`);

  await page.locator("#reader-focus-toggle").click();
  await page.waitForFunction(() => document.querySelector(".reader-shell")?.dataset.readerFocus === "true");
  check(await page.locator(".reader-sidebar").isHidden(), "focus mode should hide reader sidebar");
  check(await page.locator(".reader-hero").isHidden(), "focus mode should hide reader hero");
  check(await page.locator("#reader-focus-exit").isVisible(), "focus mode should expose an exit control inside the paper");
  check(await page.locator(".reader-section-nav").isVisible(), "focus mode should keep previous/next section navigation");
  check(await page.locator(".term").count() > 0, "focus mode should keep annotation terms available");

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("wenmai_reader_preferences_v1") || "{}"));
  check(saved.fontPx === 30, "reader font preference should persist separately in local storage");
  check(saved.lineHeight === 2, "reader line-height preference should persist separately in local storage");
  check(saved.focus === true, "reader focus preference should persist separately in local storage");

  await page.reload({ waitUntil: "domcontentloaded", timeout: 10000 });
  await page.locator(".reader-shell").waitFor({ state: "visible", timeout: 5000 });
  await page.waitForFunction(() => document.querySelector(".reader-shell")?.dataset.readerFocus === "true");
  check(await page.locator("#reader-focus-exit").isVisible(), "focus mode should survive reload with a visible exit control");
  const restored = await page.locator(".text-passage").first().evaluate((el) => {
    const style = getComputedStyle(el);
    return { fontSize: parseFloat(style.fontSize), lineHeight: parseFloat(style.lineHeight) };
  });
  check(restored.fontSize === enlarged.fontSize, "reader font size should survive reload");
  check(restored.lineHeight === enlarged.lineHeight, "reader line height should survive reload");

  const next = page.locator("#reader-next-btn");
  if (!(await next.isDisabled())) {
    await next.click();
    await page.waitForTimeout(50);
    const afterNavigation = await page.locator(".text-passage").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    check(afterNavigation === enlarged.fontSize, "reader preference should remain applied after changing section");
  }

  await page.locator("#reader-focus-exit").click();
  await page.waitForFunction(() => document.querySelector(".reader-shell")?.dataset.readerFocus === "false");
  await page.locator(".reader-comfort-panel").waitFor({ state: "visible", timeout: 5000 });
  check(await page.locator(".reader-sidebar").isVisible(), "exiting focus mode should restore reader tools");

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(overflow <= 1, `reader comfort controls should not create mobile horizontal overflow (${overflow}px)`);
  // Exercise the reader-only additions across every paragraph on a phone viewport.
  for (const unitId of fs.readdirSync(path.join(root, "data/units"))) {
    const text = JSON.parse(fs.readFileSync(path.join(root, "data/units", unitId, "text.json"), "utf8"));
    await page.goto(`${baseURL}/#/unit/${encodeURIComponent(unitId)}/text`, { waitUntil: "domcontentloaded" });
    // Hash navigation may briefly retain the previous reader; wait for this
    // unit's first paragraph before reading its navigation count.
    await page.waitForFunction((firstText) => document.querySelector(".text-passage")?.textContent === firstText, text.paragraphs[0].text);
    const count = await page.locator(".reader-nav button").count();
    let read = 0;
    for (let i = 0; i < count; i++) {
      await page.locator(`.reader-nav button[data-idx="${i}"]`).click();
      for (const block of await page.locator(".reader-paragraph-block").all()) {
        const id = await block.getAttribute("data-paragraph-id");
        const original = text.paragraphs.find((p) => String(p.id) === id);
        check(await block.locator(".text-passage").textContent() === original.text, `${unitId}/${id}: original text intact`);
        read++;
      }
      await page.locator(".reader-extra-notes").evaluateAll((items) => items.forEach((el) => { el.open = true; }));
      for (const block of await page.locator(".reader-paragraph-block").all()) {
        const labels = await block.locator(".reader-extra-notes summary").allTextContents();
        check(labels.length <= 1, `${unitId}/${i}: a paragraph should have at most one extra-notes group`);
        check(labels.every((label) => /^更多注釋（\d+）$/.test(label)), `${unitId}/${i}: extra notes must have a source-neutral label`);
        check(!(await block.innerText()).includes("教師用書補充"), `${unitId}/${i}: note provenance must stay hidden from students`);
      }
      check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${unitId}/${i}: expanded notes fit mobile`);
    }
    check(read === text.paragraphs.length, `${unitId}: every paragraph checked (${read}/${text.paragraphs.length})`);
    await page.goto(`${baseURL}/#/unit/${encodeURIComponent(unitId)}/words`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-word-card]").first().waitFor();
    check(await page.locator("[data-word-card]").count() === text.annotations.length, `${unitId}: vocabulary page remains unchanged`);
  }
  await page.goto(`${baseURL}/#/unit/lianpo-linxiangru/text`, { waitUntil: "domcontentloaded" });
  await page.locator('.reader-nav button[data-idx="1"]').click();
  const readings = await page.locator(".text-passage button.term").evaluateAll((items) => items.map((el) => el.textContent));
  check(readings.filter((s) => s === "嘗").length === 2, "both occurrences of 嘗 are annotated");
  check(readings.filter((s) => s === "計").length === 2, "uncovered noun occurrences of 計 are annotated");
  check(readings.includes("竊計欲亡走燕"), "overlapping EDB phrase takes precedence over supplemental verb 計");
  await page.locator(".reader-extra-notes").evaluateAll((items) => items.forEach((el) => { el.open = true; }));
  await page.getByRole("button", { name: "查看「何以知之」句式", exact: true }).click();
  check((await page.locator(".annotation-explanation").textContent()).includes("以何知之"), "sentence note explains inverted order");
  await page.keyboard.press("Escape");
  check(await page.locator(".annotation-popover").count() === 0, "sentence dialog closes with Escape");
  await page.goto(`${baseURL}/#/unit/shanju-qiuming/text`, { waitUntil: "domcontentloaded" });
  await page.locator(".reader-shell").waitFor();
  await page.locator(".reader-extra-notes").evaluateAll((items) => items.forEach((el) => { el.open = true; }));
  const teacherText = JSON.parse(fs.readFileSync(path.join(root, "data/units/shanju-qiuming/text.json"), "utf8"));
  const teacherEntry = teacherText.reader_annotations.find((a) => a.source === "teacher-book" && a.term === "空山");
  await page.locator(`button[data-anno="${teacherEntry.id}"]`).click();
  check((await page.locator(".annotation-kicker").textContent()).trim() === "字詞注釋", "annotation popup should use content type rather than provenance");
  check(!(await page.locator(".annotation-popover").innerText()).includes("教師用書"), "annotation popup must hide internal provenance and page references");
  check((await page.locator(".annotation-explanation").innerText()).length > 0, "source-neutral popup still explains the note");
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "source-neutral note popup fits mobile screen");
} finally {
  if (browser) await browser.close();
  await closeServer();
}

if (failures.length) process.exit(1);
console.log("Reader comfort smoke passed: font size, line spacing, focus mode and persistence are healthy.");
