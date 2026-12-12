/* ============================================================
   app.js — 入口、資料載入、路由註冊、共用版面元件
   ============================================================ */

const App = (() => {
  const mainEl = () => document.getElementById("app-main");
  const crumbEl = () => document.getElementById("header-crumb");
  let pendingRouteFocus = false, skipInitialHashFocus = !window.location.hash;

  const cache = { curriculum: null, json: {}, scripts: {}, styles: {} };
  const UI_MODULES = Object.freeze({
    publicExams: { script: "/assets/build/public-exams.1367e4037598.js", style: "/assets/build/public-exams-style.9af623a6494d.css" },
    content: "/assets/build/content-renderer.1ccc8ac1511d.js",
    contentReader: { script: "/assets/build/content-renderer.1ccc8ac1511d.js", style: "/assets/build/reader-style.b03d0aede321.css" },
    contentStudy: { script: "/assets/build/content-renderer.1ccc8ac1511d.js", style: "/assets/build/study-style.5921f103ff1e.css" },
    contentProgress: { script: "/assets/build/content-renderer.1ccc8ac1511d.js", style: "/assets/build/progress-style.65bc97eac7d1.css" },
    progressAnalytics: "/assets/build/progress-analytics.2de6dccfcf75.js",
    textSearch: { script: "/assets/build/text-search.9646c61e13af.js", style: "/assets/build/text-search-style.9729147e0a17.css", jsAlt: "/js/text-search.js?v=9646c61e13af", cssAlt: "/css/text-search.css?v=9729147e0a17" },
    questions: { script: "/assets/build/question-engine.686482b85cc0.js", style: "/assets/build/questions-style.69b94a742f77.css" },
    memorisation: "/assets/build/memorisation-engine.049cad9a7a0f.js"
  });

  // ---------- 資料載入 ----------
  async function fetchJSON(path) {
    let res;
    try {
      res = await fetch(path);
    } catch (networkErr) {
      throw new Error(`無法連接到檔案「${path}」（網絡或路徑錯誤）。`);
    }
    if (!res.ok) {
      throw new Error(`找不到檔案「${path}」（伺服器回應 ${res.status}）。請確認此 JSON 檔案存在於正確路徑。`);
    }
    try {
      return await res.json();
    } catch (parseErr) {
      throw new Error(`檔案「${path}」的 JSON 格式有誤，無法解析：${parseErr.message}`);
    }
  }

  function loadJSONCached(path) {
    if (!cache.json[path]) {
      cache.json[path] = fetchJSON(path).catch((err) => {
        delete cache.json[path];
        throw err;
      });
    }
    return cache.json[path];
  }

  function loadScriptCached(src) {
    if (!cache.scripts[src]) {
      cache.scripts[src] = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = src;
        script.async = true;
        script.dataset.uiModule = src;
        script.addEventListener("load", () => resolve(), { once: true });
        script.addEventListener("error", () => {
          delete cache.scripts[src];
          script.remove();
          reject(new Error(`無法載入介面模組「${src}」。`));
        }, { once: true });
        document.head.appendChild(script);
      });
    }
    return cache.scripts[src];
  }

  function loadStyleCached(href) {
    if (!cache.styles[href]) {
      cache.styles[href] = new Promise((resolve, reject) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = href;
        link.dataset.uiStyle = href;
        link.addEventListener("load", () => resolve(), { once: true });
        link.addEventListener("error", () => {
          delete cache.styles[href];
          link.remove();
          reject(new Error(`無法載入介面樣式「${href}」。`));
        }, { once: true });
        document.head.appendChild(link);
      });
    }
    return cache.styles[href];
  }

  function loadUIModules(names = []) {
    return Promise.all([...new Set(names)].map((name) => {
      const module = UI_MODULES[name];
      if (!module) return Promise.reject(new Error(`未知介面模組「${name}」。`));
      const desc = typeof module === "string" ? { script: module, style: null } : module;
      return Promise.all([
        desc.style ? loadStyleCached(desc.style).catch(error => {
          if (!desc.cssAlt) throw error;
          return loadStyleCached(desc.cssAlt);
        }) : Promise.resolve(),
        loadScriptCached(desc.script).catch(error => {
          if (!desc.jsAlt) throw error;
          return loadScriptCached(desc.jsAlt);
        })
      ]);
    }));
  }

  async function loadCurriculum() {
    if (cache.curriculum) return cache.curriculum;
    cache.curriculum = await loadJSONCached("data/curriculum.json");
    return cache.curriculum;
  }

  function unitBase(unitId) {
    return `data/units/${unitId}`;
  }

  function bankFileName(path) {
    const leaf = path.split("/").pop() || "";
    return leaf.replace(/\.json$/i, "");
  }

  async function loadUnitMeta(unitId) {
    return loadJSONCached(`${unitBase(unitId)}/unit.json`);
  }

  async function loadUnitResource(unitId, resource) {
    return loadJSONCached(`${unitBase(unitId)}/${resource}.json`);
  }

  async function loadQuestionBank(unitId, unit, bankName) {
    const file = (unit.question_bank_files || []).find((f) => bankFileName(f) === bankName);
    if (!file) throw new Error(`篇章「${unit.title || unitId}」沒有題庫「${bankName}」。`);
    return loadJSONCached(`${unitBase(unitId)}/${file}`);
  }

  async function loadUnitBundle(unitId, options = {}) {
    const unit = await loadUnitMeta(unitId);
    const resources = [...new Set(options.resources || [])];
    const requestedBanks = [...new Set(options.banks || [])];
    const bankNames = options.allQuestionBanks
      ? (unit.question_bank_files || []).map(bankFileName)
      : requestedBanks;

    const bundle = { unit, banks: {} };

    await Promise.all(resources.map(async (resource) => {
      bundle[resource] = await loadUnitResource(unitId, resource);
    }));

    if (bankNames.length) {
      const results = await Promise.all(bankNames.map((name) => loadQuestionBank(unitId, unit, name)));
      results.forEach((bank, index) => {
        const name = bank.bank || bankNames[index];
        bundle.banks[name] = bank.questions || [];
      });
    }

    if (options.allQuestionBanks) {
      bundle.allQuestions = Object.values(bundle.banks).flat();
    }

    return bundle;
  }

  // ---------- 版面共用元件 ----------
  function mount(html) {
    const main = mainEl();
    main.innerHTML = html;
    if (pendingRouteFocus && !main.querySelector(".loading-state")) {
      pendingRouteFocus = false;
      const target = main.querySelector("h1") || main;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
    }
  }

  function bindKeyboardNavigation() {
    document.querySelector(".skip-link").addEventListener("click", (event) => {
      event.preventDefault();
      mainEl().focus();
    });
    window.addEventListener("hashchange", () => {
      if (skipInitialHashFocus) skipInitialHashFocus = false;
      else pendingRouteFocus = true;
    });
  }

  function syncHeaderState() {
    const path = Router.currentPath();
    const routeKind = path.startsWith("/public-exams") ? "exams" : path === "/search" ? "search" : path.startsWith("/overview") ? "overview" : (path === "/" || path.startsWith("/unit/")) ? "chapters" : "other";
    document.body.dataset.route = routeKind;
    document.querySelectorAll(".header-nav-link").forEach((link) => {
      const active = link.dataset.nav === routeKind;
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }

  function setCrumb(text) {
    const label = text || "";
    crumbEl().textContent = label;
    document.title = label ? `${label} · 文脈` : "文脈 · DSE 經典自學";
    syncHeaderState();
  }

  function renderLoading(label) {
    syncHeaderState();
    const safeLabel = escapeHTML(label || "學習內容");
    mount(`
      <div class="loading-state launch-loading" role="status" aria-live="polite">
        <span class="loading-mark" aria-hidden="true"><span>文</span></span>
        <div><strong>正在整理${safeLabel}</strong><small>只載入這一頁真正需要的內容。</small></div>
      </div>
    `);
  }

  function scheduleLoading(label, navigationId, delay = 120) {
    syncHeaderState();
    const timer = window.setTimeout(() => {
      if (Router.isCurrentNavigation(navigationId)) renderLoading(label);
    }, delay);
    return () => window.clearTimeout(timer);
  }

  function renderFatalError(message) {
    setCrumb("載入失敗");
    mount(`
      <section class="launch-state is-error" role="alert" aria-labelledby="fatal-title">
        <div class="launch-state-mark" aria-hidden="true">!</div>
        <p class="launch-state-kicker">LOAD ERROR</p>
        <h1 id="fatal-title" class="page-title">這一頁暫時未能載入</h1>
        <p class="launch-state-copy">${escapeHTML(message)}</p>
        <p class="launch-state-help">你的本機學習紀錄不會因這次載入失敗而被清除。</p>
        <div class="launch-state-actions">
          <button type="button" class="btn btn-primary" id="retry-page-btn">再試一次</button>
          <a class="btn btn-secondary" href="#/">返回首頁</a>
        </div>
      </section>
    `);
    const retry = document.getElementById("retry-page-btn");
    if (retry) retry.addEventListener("click", () => Router.navigate(Router.currentPath()));
  }

  function renderNotFound(path) {
    setCrumb("找不到頁面");
    mount(`
      <section class="launch-state is-not-found" aria-labelledby="not-found-title">
        <div class="launch-state-code" aria-hidden="true">404</div>
        <p class="launch-state-kicker">LOST IN THE MARGIN</p>
        <h1 id="not-found-title" class="page-title">這一頁不在文脈裡</h1>
        <p class="launch-state-copy">網址「${escapeHTML(path)}」沒有對應的學習頁面。你可以回到篇章地圖，或查看目前的學習總覽。</p>
        <div class="launch-state-actions">
          <a class="btn btn-primary" href="#/">回到篇章</a>
          <a class="btn btn-secondary" href="#/overview">學習總覽</a>
        </div>
      </section>
    `);
  }

  function escapeHTML(str) {
    const div = document.createElement("div");
    div.textContent = String(str == null ? "" : str);
    return div.innerHTML;
  }

  function footerNav(unitId, unitTitle) {
    return `
      <div class="footer-nav">
        ${unitId ? `<a class="btn btn-secondary" href="#/unit/${unitId}">返回《${escapeHTML(unitTitle || "")}》</a>` : ""}
        <a class="btn btn-ghost" href="#/">返回首頁</a>
      </div>
    `;
  }

  function moduleIconGlyph(icon) {
    const map = {
      book: "文", characters: "字", translate: "譯", structure: "構",
      lightbulb: "思", memory: "誦", target: "戰", chart: "統"
    };
    return map[icon] || "頁";
  }

  function learningPathLabel(path) {
    if (!path) return "篇章學習";
    if (path.includes("/words/quiz")) return "字詞與虛詞題庫";
    if (path.includes("/comprehension/quiz")) return "內容理解題庫";
    if (path.includes("/analysis/quiz")) return "結構與手法題庫";
    if (path.includes("/theme/quiz")) return "主旨與思考題庫";
    if (path.includes("/cross-text/quiz")) return "跨篇比較題";
    if (path.endsWith("/text")) return "文章內容";
    if (path.endsWith("/words")) return "字詞與句式";
    if (path.endsWith("/comprehension")) return "文章內容";
    if (path.endsWith("/analysis")) return "結構與鑒賞";
    if (path.endsWith("/theme")) return "主旨與思考";
    if (path.endsWith("/memorisation")) return "背誦精華";
    if (path.endsWith("/challenge")) return "核心篇章挑戰";
    if (path.endsWith("/progress/retry-wrong")) return "錯題重練";
    if (path.endsWith("/progress")) return "我的掌握";
    if (path.endsWith("/cross-text")) return "跨篇比較與進階題";
    return "篇章學習";
  }

  // 文脈藏書閣：獨立輕量線描，不另發圖片網絡請求。
  const BOOKPLATES = {"lunyu-renxiaojunzi":["先秦 · 語錄","仁、孝與君子","bamboo","jade"],"yu-wo-suoyu":["先秦 · 論說","捨生取義","fish","blue"],"xiaoyaoyou":["先秦 · 哲思","乘風逍遙","gourd","sea"],"quanxue":["先秦 · 論說","積學成德","books","umber"],"lianpo-linxiangru":["漢 · 史傳","將相和合","horse","rust"],"shishuo":["唐 · 論說","傳道授業","scroll","gold"],"chushibiao":["三國 · 表奏","忠誠與北伐","standard","blue"],"shide-xishan-yanyouji":["唐 · 遊記","遊觀西山","peaks","jade"],"yueyanglouji":["宋 · 記","洞庭煙波","tower","blue"],"liuguolun":["宋 · 論說","六國興亡","fortress","umber"],"shanju-qiuming":["唐 · 詩","空山新雨","pines","jade"],"yuexia-duzhuo":["唐 · 詩","花間月下","wine","gold"],"denglou":["唐 · 詩","登高望遠","terrace","blue"],"niannujiao-chibihuaigu":["宋 · 詞","大江東去","cliffs","rust"],"shengshengman-qiuqing":["宋 · 詞","梧桐細雨","leaves","umber"],"qingyu'an-yuanxi":["宋 · 詞","東風夜放花千樹","lanterns","gold"]};

  // 16 幅線描共用同一個  SVG 圖庫：首頁 JavaScript 仍保持原有輕量預算。
  function bookplateArt(motif) {
    const type = /^[a-z]+$/.test(motif) ? motif : "peaks";
    return '<svg class="bookplate-illustration" viewBox="0 0 220 132" aria-hidden="true" focusable="false">'
      + '<use href="/assets/brand/bookplate-scenes-v4.svg#art-' + type + '"></use></svg>';
  }

  function bookplateArtForUnit(unitId) {
    const plate = BOOKPLATES[unitId];
    return plate ? bookplateArt(plate[2]) : "";
  }

  function renderChapterCards(units) {
    return units.map((u, i) => {
      const isAvailable = u.status === "available";
      const p = BOOKPLATES[u.id] || ["指定篇章", "文言經典", "peaks", "blue"];
      const tag = isAvailable ? "a" : "div";
      const link = isAvailable ? `href="#/unit/${encodeURIComponent(u.id)}"` : "";
      const badge = isAvailable
        ? '<span class="badge badge-available">可學習</span>'
        : '<span class="badge badge-soon">準備中</span>';
      return `<${tag} class="card map-card chapter-card card-tappable ${isAvailable ? "" : "is-disabled"}"
        data-art-tone="${p[3]}" ${link}>
        <div class="map-card-top">
          <div class="map-card-meta">
            <span class="map-sequence">${String(i + 1).padStart(2, "0")}</span>
            <span class="chapter-era">${escapeHTML(p[0])}</span>
          </div>
          ${badge}
        </div>
        <div class="chapter-card-main">
          <div class="chapter-card-copy">
            <p class="map-title">${escapeHTML(u.title)}</p>
            <p class="map-author">${escapeHTML(u.author)}</p>
            <p class="chapter-caption">${escapeHTML(p[1])}</p>
          </div>
          <div class="chapter-art">${bookplateArt(p[2])}</div>
        </div>
        <div class="chapter-card-footer">
          <span>${isAvailable ? "進入篇章" : "準備中"}</span>
          <span class="map-arrow" aria-hidden="true">↗</span>
        </div>
      </${tag}>`;
    }).join("");
  }

  // ---------- 路由頁面 ----------
  async function pageHome() {
    const navigationId = Router.currentNavigationId();
    setCrumb("");
    const cancelLoading = scheduleLoading("課程地圖", navigationId);
    let curriculum;
    try {
      curriculum = await loadCurriculum();
      if (!Router.isCurrentNavigation(navigationId)) return;
    } catch (e) {
      if (!Router.isCurrentNavigation(navigationId)) return;
      renderFatalError(e.message);
      return;
    } finally {
      cancelLoading();
    }

    const recent = Progress.latestLearning(curriculum.units);
    const recentUnit = recent ? curriculum.units.find((u) => u.id === recent.unitId) : null;
    const firstAvailable = curriculum.units.find((u) => u.status === "available");
    const primaryCard = recent && recentUnit ? `
      <article class="home-action-card home-action-primary">
        <p class="home-action-eyebrow">繼續上次學習</p>
        <h2 class="home-action-title">《${escapeHTML(recentUnit.title)}》</h2>
        <p class="home-action-meta">${escapeHTML(learningPathLabel(recent.path))}</p>
        <a class="btn home-action-button" href="#${escapeHTML(recent.path)}">繼續學習 <span aria-hidden="true">→</span></a>
      </article>` : firstAvailable ? `
      <article class="home-action-card home-action-primary">
        <p class="home-action-eyebrow">開始學習</p>
        <h2 class="home-action-title">《${escapeHTML(firstAvailable.title)}》</h2>
        <p class="home-action-meta">${escapeHTML(firstAvailable.author || "")}</p>
        <a class="btn home-action-button" href="#/unit/${firstAvailable.id}">進入篇章 <span aria-hidden="true">→</span></a>
      </article>` : "";
    const overviewCard = `
      <article class="home-action-card home-action-secondary">
        <div class="home-action-symbol" aria-hidden="true">總</div>
        <div>
          <p class="home-action-eyebrow">學習紀錄</p>
          <h2 class="home-action-title">跨篇章學習總覽</h2>
          <a class="home-text-link" href="#/overview">查看總覽 <span aria-hidden="true">→</span></a>
        </div>
      </article>`;

    const cards = renderChapterCards(curriculum.units);

    mount(`
      <header class="home-simple-head">
        <div>
          <p class="section-kicker">DSE 中文 · 指定文言篇章</p>
          <h1 id="home-title" class="page-title">篇章目錄</h1>
        </div>
        <span class="home-count-pill">${curriculum.units.length} 篇</span>
      </header>
      <section class="home-action-grid" aria-label="學習捷徑">
        ${primaryCard}
        ${overviewCard}
        <article class="home-action-card home-action-secondary">
          <div class="home-action-symbol" aria-hidden="true">字</div>
          <div><p class="home-action-eyebrow">篇章詞解與比較</p><h2 class="home-action-title">字詞</h2>
          <a class="home-text-link" href="#/search">字詞表及搜尋 <span aria-hidden="true">→</span></a></div>
        </article>
        <article class="home-action-card home-action-secondary">
          <div class="home-action-symbol" aria-hidden="true">試</div>
          <div><p class="home-action-eyebrow">歷年 DSE · 甲部課文問答</p><h2 class="home-action-title">公開試試題</h2>
          <a class="home-text-link" href="#/public-exams">按篇章或年份練習 <span aria-hidden="true">→</span></a></div>
        </article>
      </section>
      <section class="home-curriculum" aria-labelledby="curriculum-title">
        <div class="home-section-heading chapter-grid-heading">
          <div><p class="section-kicker">DSE 中文 · 十六篇指定文言</p><h2 id="curriculum-title">選擇篇章</h2></div>
          <span class="chapter-grid-heading-aside">按課程次序排列</span>
        </div>
        <div class="map-grid chapter-grid">${cards}</div>
      </section>
    `);
  }

  async function pageTextSearch(params) {
    const navigationId = Router.currentNavigationId();
    setCrumb("字詞");
    const cancelLoading = scheduleLoading("字詞", navigationId);
    try {
      const [curriculum] = await Promise.all([loadCurriculum(), loadUIModules(["textSearch"])]);
      if (!Router.isCurrentNavigation(navigationId)) return;
      TextSearch.render(curriculum, params.__query, (id) => loadUnitResource(id, "text"));
    } catch (e) {
      if (!Router.isCurrentNavigation(navigationId)) return;
      renderFatalError(e.message);
    } finally {
      cancelLoading();
    }
  }

  async function loadCrossUnitBundles() {
    const curriculum = await loadCurriculum();
    const available = (curriculum.units || []).filter((u) => u.status === "available");
    const unitBundles = await Promise.all(available.map(async (entry) => ({
      entry,
      bundle: await loadUnitBundle(entry.id, { allQuestionBanks: true })
    })));
    return { curriculum, unitBundles };
  }

  async function pageOverview() {
    const navigationId = Router.currentNavigationId();
    setCrumb("跨篇章學習總覽");
    const cancelLoading = scheduleLoading("跨篇章學習總覽", navigationId);
    try {
      const [{ curriculum, unitBundles }] = await Promise.all([
        loadCrossUnitBundles(),
        loadUIModules(["contentProgress", "progressAnalytics"])
      ]);
      if (!Router.isCurrentNavigation(navigationId)) return;
      ContentRenderer.renderCrossUnitOverview(curriculum, unitBundles);
    } catch (e) {
      if (!Router.isCurrentNavigation(navigationId)) return;
      renderFatalError(e.message);
    } finally {
      cancelLoading();
    }
  }

  async function pageCrossUnitRetry(params) {
    const navigationId = Router.currentNavigationId();
    const ability = params.ability === "all" ? null : params.ability;
    setCrumb(ability ? `${ability} · 跨篇章重練` : "跨篇章錯題重練");
    const cancelLoading = scheduleLoading("跨篇章錯題重練", navigationId);
    try {
      const [{ unitBundles }] = await Promise.all([
        loadCrossUnitBundles(),
        loadUIModules(["questions", "progressAnalytics"])
      ]);
      if (!Router.isCurrentNavigation(navigationId)) return;
      QuestionEngine.renderCrossUnitWrongRetry(unitBundles, ability);
    } catch (e) {
      if (!Router.isCurrentNavigation(navigationId)) return;
      renderFatalError(e.message);
    } finally {
      cancelLoading();
    }
  }

  async function withUnitBundle(unitId, options, onReady) {
    const navigationId = Router.currentNavigationId();
    if (typeof options === "function") {
      onReady = options;
      options = {};
    }
    const uiModules = [...new Set(options.uiModules || [])];
    const cancelLoading = scheduleLoading("篇章資料", navigationId);
    let bundle;
    try {
      [bundle] = await Promise.all([
        loadUnitBundle(unitId, options || {}),
        loadUIModules(uiModules)
      ]);
      if (!Router.isCurrentNavigation(navigationId)) return;
    } catch (e) {
      if (!Router.isCurrentNavigation(navigationId)) return;
      renderFatalError(e.message);
      return;
    } finally {
      cancelLoading();
    }
    setCrumb(`《${bundle.unit.title}》`);
    const currentPath = Router.currentPath();
    if (currentPath !== `/unit/${unitId}`) Progress.recordLearningVisit(unitId, currentPath);
    onReady(bundle);
  }

  async function pageUnitHome(params) {
    await withUnitBundle(params.unitId, { resources: ["background"], uiModules: ["content"] }, (bundle) => {
      ContentRenderer.renderUnitHome(bundle, params.unitId);
    });
  }

  async function pageText(params) {
    await withUnitBundle(params.unitId, { resources: ["text"], uiModules: ["contentReader"] }, (bundle) => {
      ContentRenderer.renderTextPage(bundle, params.unitId, params.__query);
    });
  }

  async function pageWords(params) {
    await withUnitBundle(params.unitId, { resources: ["text"], uiModules: ["contentStudy"] }, (bundle) => {
      ContentRenderer.renderWordsPage(bundle, params.unitId);
    });
  }

  async function pageAnalysis(params) {
    await withUnitBundle(params.unitId, { resources: ["structure"], uiModules: ["contentStudy"] }, (bundle) => {
      ContentRenderer.renderAnalysisPage(bundle, params.unitId);
    });
  }

  async function pageTheme(params) {
    await withUnitBundle(params.unitId, { resources: ["appreciation"], uiModules: ["contentStudy"] }, (bundle) => {
      ContentRenderer.renderThemePage(bundle, params.unitId);
    });
  }

  async function pageMemorisation(params) {
    await withUnitBundle(params.unitId, { resources: ["memorisation"], uiModules: ["memorisation"] }, (bundle) => {
      MemorisationEngine.render(bundle, params.unitId);
    });
  }

  async function pageCrossText(params) {
    await withUnitBundle(params.unitId, { uiModules: ["content"] }, (bundle) => {
      ContentRenderer.renderCrossTextPage(bundle, params.unitId);
    });
  }

  async function pageProgress(params) {
    await withUnitBundle(params.unitId, { resources: ["memorisation", "rubrics"], allQuestionBanks: true, uiModules: ["contentProgress"] }, (bundle) => {
      ContentRenderer.renderProgressPage(bundle, params.unitId);
    });
  }

  async function pageWrongRetry(params) {
    await withUnitBundle(params.unitId, { resources: ["rubrics"], allQuestionBanks: true, uiModules: ["questions"] }, (bundle) => {
      QuestionEngine.renderWrongRetry(bundle, params.unitId);
    });
  }

  // quiz pages: bankName 對應 data/units/x/question-banks/<bankName>.json 的 "bank" 值
  async function pageQuiz(params, bankName, title) {
    await withUnitBundle(params.unitId, { resources: ["rubrics"], banks: [bankName], uiModules: ["questions"] }, (bundle) => {
      const questions = bundle.banks[bankName] || [];
      if (!questions.length) {
        mount(`<div class="empty-state">此題庫（${escapeHTML(bankName)}）暫無題目。</div>${footerNav(params.unitId, bundle.unit.title)}`);
        return;
      }
      const startIndex = params.__query.qi ? parseInt(params.__query.qi, 10) : 0;
      QuestionEngine.renderQuizSequence({
        bundle, unitId: params.unitId, questions,
        title, basePath: `#/unit/${params.unitId}`,
        startIndex, listKind: bankName
      });
    });
  }

  async function pageCrossTextQuiz(params) {
    await withUnitBundle(params.unitId, { resources: ["rubrics"], banks: ["cross-text"], uiModules: ["questions"] }, (bundle) => {
      const all = bundle.banks["cross-text"] || [];
      const questions = params.target === "all" ? all : all.filter((q) => q.cross_text_target === params.target);
      if (!questions.length) {
        mount(`<div class="empty-state">找不到對應的跨篇題目。</div>${footerNav(params.unitId, bundle.unit.title)}`);
        return;
      }

      // 錯題本舊連結使用 qi=「完整 cross-text 題庫的 index」。
      // 當頁面再按 target 篩選時，需要把該 index 轉回本頁的 index，否則會跳錯題。
      let startIndex = 0;
      if (params.__query.qid) {
        const byId = questions.findIndex((q) => q.id === params.__query.qid);
        if (byId >= 0) startIndex = byId;
      } else if (params.__query.qi) {
        const rawIndex = parseInt(params.__query.qi, 10);
        if (!Number.isNaN(rawIndex)) {
          if (params.target === "all") {
            startIndex = rawIndex;
          } else {
            const original = all[rawIndex];
            const filteredIndex = original ? questions.findIndex((q) => q.id === original.id) : -1;
            if (filteredIndex >= 0) startIndex = filteredIndex;
          }
        }
      }

      QuestionEngine.renderQuizSequence({
        bundle, unitId: params.unitId, questions,
        title: "跨篇比較與進階題",
        basePath: `#/unit/${params.unitId}`,
        startIndex, listKind: "cross-text"
      });
    });
  }

  async function pageChallengeSetup(params) {
    await withUnitBundle(params.unitId, { resources: ["rubrics"], allQuestionBanks: true, uiModules: ["questions"] }, (bundle) => {
      QuestionEngine.renderChallengeSetup(bundle, params.unitId);
    });
  }

  async function pageChallengeRun(params) {
    await withUnitBundle(params.unitId, { resources: ["rubrics"], allQuestionBanks: true, uiModules: ["questions"] }, (bundle) => {
      QuestionEngine.renderChallengeRun(bundle, params.unitId);
    });
  }

  async function pageChallengeResult(params) {
    await withUnitBundle(params.unitId, { resources: ["rubrics"], allQuestionBanks: true, uiModules: ["questions"] }, (bundle) => {
      QuestionEngine.renderChallengeResult(bundle, params.unitId);
    });
  }

  // ---------- 初始化 ----------
  async function pagePublicExams(params) {
    const navigationId = Router.currentNavigationId();
    setCrumb("公開試試題");
    const cancelLoading = scheduleLoading("公開試試題", navigationId);
    try {
      const [index] = await Promise.all([
        loadJSONCached("data/public-exams/index.json"), loadUIModules(["publicExams"])
      ]);
      if (!Router.isCurrentNavigation(navigationId)) return;
      if (params.unitId) {
        const row = index.coverage.find(item => item.id === params.unitId);
        if (!row) { renderNotFound(Router.currentPath()); return; }
        const years = index.years.filter(entry => row.years[entry.year]);
        const papers = await Promise.all(years.map(entry => loadJSONCached(`data/public-exams/${entry.year}.json`)));
        if (!Router.isCurrentNavigation(navigationId)) return;
        PublicExams.renderText(index, row, papers);
        return;
      }
      if (!params.year) { PublicExams.renderIndex(index); return; }
      if (!index.years.some(y => String(y.year) === params.year)) {
        renderNotFound(Router.currentPath()); return;
      }
      const data = await loadJSONCached(`data/public-exams/${params.year}.json`);
      if (!Router.isCurrentNavigation(navigationId)) return;
      PublicExams.renderYear(index, data);
    } catch (error) {
      if (Router.isCurrentNavigation(navigationId)) renderFatalError(error.message);
    } finally { cancelLoading(); }
  }

  function registerRoutes() {
    Router.register("/", pageHome);
    Router.register("/public-exams", pagePublicExams);
    Router.register("/public-exams/:year", pagePublicExams);
    Router.register("/public-exams/text/:unitId", pagePublicExams);
    Router.register("/overview", pageOverview);
    Router.register("/search", pageTextSearch);
    Router.register("/overview/retry/:ability", pageCrossUnitRetry);
    Router.register("/unit/:unitId", pageUnitHome);
    Router.register("/unit/:unitId/text", pageText);
    Router.register("/unit/:unitId/words", pageWords);
    Router.register("/unit/:unitId/words/quiz", (p) => pageQuiz(p, "words", "字詞與虛詞題庫"));
    // Preserve existing bookmarks without bringing back the duplicate lesson.
    Router.register("/unit/:unitId/comprehension", (p) => Router.navigate(`/unit/${p.unitId}/text`));
    Router.register("/unit/:unitId/comprehension/quiz", (p) => pageQuiz(p, "content", "內容理解題庫"));
    Router.register("/unit/:unitId/analysis", pageAnalysis);
    Router.register("/unit/:unitId/analysis/quiz", (p) => pageQuiz(p, "structure-skill", "結構與手法題庫"));
    Router.register("/unit/:unitId/theme", pageTheme);
    Router.register("/unit/:unitId/theme/quiz", (p) => pageQuiz(p, "theme", "主旨與思考題庫"));
    Router.register("/unit/:unitId/memorisation", pageMemorisation);
    Router.register("/unit/:unitId/challenge", pageChallengeSetup);
    Router.register("/unit/:unitId/challenge/run", pageChallengeRun);
    Router.register("/unit/:unitId/challenge/result", pageChallengeResult);
    Router.register("/unit/:unitId/cross-text", pageCrossText);
    Router.register("/unit/:unitId/cross-text/quiz/:target", pageCrossTextQuiz);
    Router.register("/unit/:unitId/progress", pageProgress);
    Router.register("/unit/:unitId/progress/retry-wrong", pageWrongRetry);
  }

  function init() {
    bindKeyboardNavigation();
    registerRoutes();
    Router.start();
  }

  return {
    init, mount, setCrumb, renderLoading, renderFatalError, renderNotFound,
    escapeHTML, footerNav, moduleIconGlyph, bookplateArtForUnit, fetchJSON
  };
})();

document.addEventListener("DOMContentLoaded", App.init);
