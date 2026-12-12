/* 跨篇章原文搜尋：按原句位置配對既有注釋，不推斷未提供的字義。 */
const TextSearch = (() => {
  "use strict";
  const esc = (value) => App.escapeHTML(String(value == null ? "" : value));

  function positions(source, term) {
    if (!term) return [];
    const hits = [];
    let cursor = 0, start;
    while ((start = source.indexOf(term, cursor)) !== -1) {
      hits.push({ start, end: start + term.length });
      cursor = start + term.length;
    }
    return hits;
  }

  function highlight(source, term) {
    let html = "", cursor = 0;
    positions(source, term).forEach(({ start, end }) => {
      html += esc(source.slice(cursor, start)) + `<mark>${esc(source.slice(start, end))}</mark>`;
      cursor = end;
    });
    return html + esc(source.slice(cursor));
  }

  function findInText(text, query) {
    const term = query.trim();
    if (!term) return [];
    const notes = new Map([...(text.annotations || []).map((note) => [note.id, { ...note, origin: "篇章注釋" }]),
      ...(text.reader_annotations || []).map((note) => [note.id, { ...note, origin: "閱讀補註" }])]);
    return (text.paragraphs || []).flatMap((paragraph) => {
      const hits = positions(paragraph.text, term);
      if (!hits.length) return [];
      const locatedNotes = [...(paragraph.annotation_ids || []), ...(paragraph.reader_annotation_ids || [])]
        .map((id) => notes.get(id)).filter((note) => note && note.term)
        .map((note) => ({ note, range: positions(paragraph.text, note.term)[(note.occurrence || 1) - 1] }))
        .filter((item) => item.range);
      // 句號、問號、感嘆號和分號分句；保留逗號前後的語境及原有標點。
      const sentences = /[。！？；\n]/u.test(term)
        ? [{ 0: paragraph.text, index: 0 }]
        : [...paragraph.text.matchAll(/[^。！？；\n]+[。！？；\n]?[」』”’）】]*/gu)];
      return sentences.flatMap((sentence) => {
        const start = sentence.index, end = start + sentence[0].length;
        const sentenceHits = hits.filter((hit) => hit.start < end && hit.end > start);
        if (!sentenceHits.length) return [];
        const seen = new Set();
        const matchingNotes = locatedNotes.filter(({ range }) => sentenceHits.some((hit) =>
          range.start < hit.end && range.end > hit.start)).map(({ note }) => note)
          .filter((note) => {
            const key = `${note.term}\u0000${note.explanation}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
        return [{ paragraphId: paragraph.id,
          label: [paragraph.section, paragraph.label || `第${paragraph.id}段`].filter(Boolean).join(" · "),
          sentence: sentence[0], count: sentenceHits.length, notes: matchingNotes }];
      });
    });
  }

  function heading(table, compare = false) {
    return `<header class="text-search-head">
      <p class="section-kicker">指定文言篇章</p>
      <h1 class="page-title">字詞</h1>
      <nav class="vocab-switch" aria-label="字詞功能">
        <a href="#/search" ${table && !compare ? 'aria-current="page"' : ''}>篇章字詞表</a>
        <a href="#/search?view=compare" ${compare ? 'aria-current="page"' : ''}>一詞多義</a>
        <a href="#/search?view=original" ${table ? '' : 'aria-current="page"'}>跨篇章搜尋</a>
      </nav>
    </header>`;
  }

  // Preserve the highlighted occurrences, including two targets in one extract.
  function excerpt(row) {
    let cursor = 0, html = "";
    for (const start of row.starts) {
      html += esc(row.sentence.slice(cursor, start)) + `<mark>${esc(row.term)}</mark>`;
      cursor = start + row.term.length;
    }
    return html + esc(row.sentence.slice(cursor));
  }

  function examLink(row, id) {
    if (!row.exam) return "";
    const [year, number, part] = row.exam;
    return `<a class="vocab-year" href="#/public-exams/${year}?text=${encodeURIComponent(id)}">${year} 年 第 ${number} 題${part ? "（"+esc(part)+"）" : ""} ↗</a>`;
  }

  function comparison(root, groups, names, query) {
    const index = new Map();
    for (const group of groups) for (const row of group.rows) {
      if (!row.sense) continue;
      if (!index.has(row.term)) index.set(row.term, new Map());
      const senses = index.get(row.term);
      if (!senses.has(row.sense)) senses.set(row.sense, []);
      senses.get(row.sense).push({row, group});
    }
    const terms = [...index.keys()].sort((a,b) => index.get(b).size - index.get(a).size);
    let active = index.has(query.word) ? query.word : "顧";
    let masked = query.mask === "1";
    root.innerHTML = `
      <div class="sense-tools">
        <label>選擇字詞<select id="sense-word">${terms.map(w => `<option value="${esc(w)}">${esc(w)}（${index.get(w).size} 義）</option>`).join("")}</select></label>
        <button class="btn btn-secondary" id="sense-mask" type="button"></button>
      </div>
      <div class="sense-quick">常見比較 ${["顧","負","或","所以","固","引","去","患"].map(w=>`<button type="button" data-word="${w}">${w}</button>`).join("")}</div>
      <div id="sense-list" aria-live="polite"></div>
      <details class="sense-index"><summary>全部比較字詞（${terms.length}）</summary>${terms.map(w=>`<button type="button" data-word="${esc(w)}">${esc(w)}</button>`).join("")}</details>`;
    const select = root.querySelector("select"), toggle = root.querySelector("#sense-mask");
    function draw() {
      select.value = active;
      const senses = index.get(active);
      toggle.textContent = masked ? "顯示全部字義" : "遮住字義";
      toggle.setAttribute("aria-pressed", String(masked));
      root.querySelectorAll("[data-word]").forEach(b => b.setAttribute("aria-pressed",String(b.dataset.word === active)));
      const url = new URLSearchParams({view:"compare",word:active});
      if (masked) url.set("mask","1");
      window.history.replaceState(null,"","#/search?"+url);
      root.querySelector("#sense-list").innerHTML = `<section class="vocab-section">
        <div class="vocab-heading"><h2>${esc(active)}　<small>${senses.size} 種用法</small></h2>
        <a href="#/search?q=${encodeURIComponent(active)}">搜尋全文 →</a></div>
        ${[...senses].map(([sense,examples],i)=>`<article class="sense-row">
          <div class="sense-meaning"><span>${String(i+1).padStart(2,"0")}</span>
            ${masked ? `<details><summary>查看字義</summary>${esc(sense)}</details>` : esc(sense)}</div>
          <div>${examples.map(({row,group})=>`<div class="sense-example">
            <div>${excerpt(row)}</div>
            <a href="#/unit/${esc(group.unit)}/text">${esc(group.unit === "lunyu-renxiaojunzi" ? group.title : names.get(group.unit))} →</a>
            ${examLink(row,group.unit)}
          </div>`).join("")}</div>
        </article>`).join("")}</section>`;
    }
    select.onchange=()=>{ active=select.value; draw(); };
    toggle.onclick=()=>{ masked=!masked; draw(); };
    root.addEventListener("click",e=>{
      const button=e.target.closest("[data-word]");
      if(!button) return;
      active=button.dataset.word;
      draw();
      if(button.closest(".sense-index")) {
        select.focus({preventScroll:true});
        root.scrollIntoView({block:"start"});
      }
    });
    draw();
  }

  async function glossary(units, query) {
    App.mount(`<div class="text-search-page" id="text-search-page">
      ${heading(true, query.view === "compare")}
      <section class="vocab-directory" aria-label="DSE 十二篇字詞表">
        <p role="status">正在載入字詞表…</p>
      </section>
    </div>`);
    const root = document.querySelector(".vocab-directory");
    let groups;
    try {
      groups = await App.fetchJSON("data/dse-vocabulary.json");
    } catch {
      if (!root.isConnected) return;
      root.innerHTML = '<p role="alert">字詞表暫時未能載入，仍可使用跨篇章搜尋。</p><button type="button" class="btn btn-secondary">重新載入</button>';
      root.querySelector("button").onclick = () => glossary(units, query);
      return;
    }
    if (!root.isConnected) return;
    const names = new Map(units.map(u => [u.id, u.title]));
    if (query.view === "compare") return comparison(root, groups, names, query);
    const total = groups.reduce((n, g) => n + g.rows.length, 0);
    root.innerHTML = `
      <div class="vocab-tools">
        <label>篇章<select id="vocab-unit"><option value="">全部篇章</option>
          ${units.map(u => `<option value="${esc(u.id)}">${esc(u.title)}</option>`).join("")}
        </select></label>
        <label>篩選字詞表<input type="search" id="vocab-filter" maxlength="80" placeholder="輸入字詞、例句或字義"></label>
        <button type="button" class="btn btn-secondary" id="vocab-hide" aria-pressed="false">遮住字義</button>
      </div>
      <div class="vocab-types" role="group" aria-label="字詞類別">
        <button type="button" data-kind="all">全部</button>
        <button type="button" data-kind="exam">歷屆曾考</button>
        <button type="button" data-kind="focus">重點字詞</button>
        <button type="button" data-kind="added">補充字詞</button>
        <button type="button" data-kind="original">原表</button>
      </div>
      <p class="vocab-guide">點按字詞搜尋全文，按「比較」對照不同用法。★ 表示建議優先溫習，年份連至該篇公開試題。</p>
      <div class="vocab-info"><span role="status" id="vocab-count"></span>
        <button type="button" id="vocab-reset">重設篩選</button>
      </div>
      <div id="vocab-list"></div>`;
    const unit = root.querySelector("select"), filter = root.querySelector("input");
    const hide = root.querySelector("#vocab-hide"), list = root.querySelector("#vocab-list");

    unit.value = names.has(query.book) ? query.book : "";
    filter.value = (query.filter || "").slice(0,80);
    let masked = query.mask === "1";

    const types = [...root.querySelectorAll("[data-kind]")];
    let kind = types.some(b => b.dataset.kind === query.kind) ? query.kind : "all";
    types.forEach(b => b.onclick = () => { kind = b.dataset.kind; refresh(); });
    function refresh() {
      types.forEach(b => b.setAttribute("aria-pressed",String(b.dataset.kind === kind)));
      const keyword = filter.value.trim().normalize();
      const params = new URLSearchParams();
      if (kind !== "all") params.set("kind",kind);
      if (unit.value) params.set("book", unit.value);
      if (keyword) params.set("filter", keyword);
      if (masked) params.set("mask", "1");
      window.history.replaceState(null, "", "#/search" + (params.toString() ? "?" + params : ""));
      hide.setAttribute("aria-pressed", String(masked));
      hide.textContent = masked ? "顯示全部字義" : "遮住字義";
      let count = 0;
      list.innerHTML = groups.map(group => {
        if (unit.value && group.unit !== unit.value) return "";
        const rows = group.rows.filter(r => {
          if (kind === "original" ? r.added : kind !== "all" && !r[kind]) return false;
          return [r.sentence, r.meaning].some(s => s.normalize().includes(keyword));
        });
        if (!rows.length) return "";
        count += rows.length;
        const title = group.unit === "lunyu-renxiaojunzi" ? "論語 · " + group.title : names.get(group.unit);
        return `<section class="vocab-section">
          <div class="vocab-heading"><h2>${esc(title)} <small>${rows.length} 條</small></h2>
            <a href="#/unit/${esc(group.unit)}/text">讀原文 →</a></div>
          <table aria-label="${esc(title)}字詞表">
            <thead><tr><th scope="col">字詞</th><th scope="col">例句</th><th scope="col">字義</th></tr></thead>
            <tbody>${rows.map(r => `<tr>
              <th scope="row">${r.titleOnly
                ? `<a href="#/unit/${esc(group.unit)}/text" aria-label="篇題用字，閱讀${esc(title)}">${esc(r.term)}</a>`
                : `<a href="#/search?q=${encodeURIComponent(r.term.normalize())}" aria-label="搜尋「${esc(r.term)}」的原文用例">${esc(r.term)}</a>`}
                ${r.focus ? '<span class="vocab-star" aria-label="重點字詞">★</span>' : ''}
                ${r.sense ? `<a class="vocab-compare" href="#/search?view=compare&word=${encodeURIComponent(r.term)}${masked ? "&mask=1" : ""}" aria-label="比較「${esc(r.term)}」的不同用法">比較</a>` : ''}</th>
              <td>${excerpt(r)}${examLink(r,group.unit)}</td>
              <td>${masked ? `<details><summary>查看字義</summary>${esc(r.meaning)}</details>` : esc(r.meaning)}</td>
            </tr>`).join("")}</tbody>
          </table>
        </section>`;
      }).join("") || '<p class="text-search-empty">沒有符合的字詞。可重設篩選，或改用跨篇章搜尋查找全文。</p>';
      root.querySelector("#vocab-count").textContent = `DSE 十二篇字詞表 · ${count} / ${total} 條`;
    }
    unit.addEventListener("change", refresh);
    filter.addEventListener("input", e => { if (!e.isComposing) refresh(); });
    filter.addEventListener("compositionend", refresh);
    hide.onclick = () => { masked = !masked; refresh(); };
    root.querySelector("#vocab-reset").onclick = () => { kind = "all"; unit.value = filter.value = ""; refresh(); };
    refresh();
  }

  function render(curriculum, query = {}, loadText) {
    const units = (curriculum.units || []).filter((unit) => unit.status === "available");
    if (query.view !== "original" && query.q === undefined && query.units === undefined) {
      return glossary(units, query);
    }
    const selected = new Set(query.units === undefined ? units.map((unit) => unit.id) : query.units.split(","));
    App.mount(`
      <div class="text-search-page" id="text-search-page">
        ${heading(false)}
        <form id="text-search-form" class="text-search-controls" role="search" aria-label="跨篇章原文搜尋">
          <label for="text-search-query">搜尋字詞</label>
          <div class="text-search-input-row">
            <input id="text-search-query" name="q" type="search" maxlength="80" autocomplete="off" enterkeyhint="search"
              placeholder="輸入字詞，例如：之、而、以、故" value="${esc((query.q || "").slice(0, 80))}" aria-describedby="text-search-help" />
            <button type="submit" class="btn btn-primary">搜尋</button>
          </div>
          <p class="text-search-help" id="text-search-help">按原文字形搜尋；結果顯示含該字詞的原句，並以篇章分類。</p>
          <div class="text-search-examples" aria-label="搜尋例子">試搜：${["之", "而", "以", "故"].map((term) =>
            `<button type="button" data-search-example="${term}">${term}</button>`).join("")}</div>
          <details class="text-search-scope-picker" ${window.matchMedia("(min-width: 640px)").matches ? "open" : ""}>
            <summary>搜尋範圍 <span id="text-search-scope-count"></span><small>選擇篇章</small></summary>
          <fieldset class="text-search-scope">
            <legend class="sr-only">選擇要搜尋的篇章</legend>
            <div class="text-search-scope-actions"><button type="button" data-select-scope="all">全選篇章</button>
              <button type="button" data-select-scope="none">清除選擇</button><span>可單選或同時勾選多篇</span></div>
            <div class="text-search-unit-grid">${units.map((unit) => `
              <label><input type="checkbox" name="unit" value="${esc(unit.id)}" ${selected.has(unit.id) ? "checked" : ""} />
                <span>${esc(unit.title)}</span></label>`).join("")}</div>
          </fieldset>
          </details>
        </form>
        <section class="text-search-results" aria-labelledby="text-search-results-title" aria-busy="false">
          <h2 id="text-search-results-title">搜尋結果</h2>
          <p id="text-search-status" role="status" aria-live="polite" aria-atomic="true"></p>
          <div id="text-search-results"></div>
        </section>
        <a class="home-text-link" href="#/">返回篇章目錄 <span aria-hidden="true">→</span></a>
      </div>`);
    const root = document.getElementById("text-search-page");
    const input = root.querySelector("#text-search-query");
    const form = root.querySelector("form");
    const boxes = [...root.querySelectorAll('input[name="unit"]')];
    const status = root.querySelector("#text-search-status");
    const result = root.querySelector("#text-search-results");
    const region = root.querySelector(".text-search-results");
    let revision = 0, timer, composing = false;

    async function search() {
      clearTimeout(timer);
      const request = ++revision;
      if (!root.isConnected) return;
      const term = input.value.trim();
      const chosen = units.filter((unit) => boxes.some((box) => box.value === unit.id && box.checked));
      root.querySelector("#text-search-scope-count").textContent = `（已選 ${chosen.length} / ${units.length} 篇）`;
      const params = new URLSearchParams();
      if (term) params.set("q", term);
      if (chosen.length !== units.length) params.set("units", chosen.map((unit) => unit.id).join(","));
      if (!term && chosen.length === units.length) params.set("view", "original");
      const suffix = params.toString();
      window.history.replaceState(null, "", `#/search${suffix ? "?" + suffix : ""}`);
      result.innerHTML = "";
      region.setAttribute("aria-busy", "false");
      if (!chosen.length) {
        status.textContent = "尚未選擇篇章，請至少勾選一篇範文。";
        return;
      }
      if (!term) {
        status.textContent = `已選 ${chosen.length} 篇範文，輸入字詞即可搜尋。`;
        return;
      }
      status.textContent = `正在搜尋 ${chosen.length} 篇範文…`;
      region.setAttribute("aria-busy", "true");
      const loaded = await Promise.allSettled(chosen.map((unit) => loadText(unit.id)));
      if (!root.isConnected || request !== revision) return;
      const failed = [], groups = [];
      loaded.forEach((item, index) => {
        if (item.status === "rejected") { failed.push(chosen[index]); return; }
        const rows = findInText(item.value, term);
        if (rows.length) groups.push({ unit: chosen[index], rows, count: rows.reduce((sum, row) => sum + row.count, 0) });
      });
      const count = groups.reduce((sum, group) => sum + group.count, 0);
      const sentences = groups.reduce((sum, group) => sum + group.rows.length, 0);
      status.textContent = failed.length === chosen.length
        ? "篇章未能載入，暫時無法完成搜尋。請重試。"
        : `${failed.length ? "部分結果：" : ""}「${term}」共 ${count} 次，${sentences} 組原句，分布於 ${groups.length} 篇；已搜尋 ${chosen.length - failed.length} / ${chosen.length} 篇。`;
      const failures = failed.length ? `<aside class="text-search-warning"><p>未能載入：${failed.map((unit) => `《${esc(unit.title)}》`).join("、")}。以下結果尚未涵蓋這些篇章。</p><button type="button" class="btn btn-secondary" data-search-retry>重試載入</button></aside>` : "";
      result.innerHTML = failures + (groups.length ? `
        <nav class="text-search-jump" aria-label="按篇章跳至搜尋結果">${groups.map(({ unit, count }) =>
          `<a href="#text-search-group-${esc(unit.id)}" data-result-jump="${esc(unit.id)}">${esc(unit.title)} <span>${count}</span></a>`).join("")}</nav>
        <p class="text-search-help">以下列出全部符合原句。注釋按原文位置配對；同一字詞在不同語境可有不同字義。</p>
        ${groups.map(({ unit, rows, count }) => `
          <section class="text-search-group" id="text-search-group-${esc(unit.id)}" aria-labelledby="text-search-title-${esc(unit.id)}">
            <header><div><h3 id="text-search-title-${esc(unit.id)}" tabindex="-1">《${esc(unit.title)}》</h3><p>${esc(unit.author || "")} · ${count} 次 · ${rows.length} 組原句</p></div>
              <a href="#/unit/${esc(unit.id)}/text">閱讀篇章</a></header>
            <ol>${rows.map((row) => `<li class="text-search-row">
              <div class="text-search-row-meta"><span>${esc(row.label)}${row.count > 1 ? ` · ${row.count} 次` : ""}</span>
                <a href="#/unit/${esc(unit.id)}/text?paragraph=${encodeURIComponent(row.paragraphId)}">查看原段 <span aria-hidden="true">↗</span></a></div>
              <p class="text-search-sentence">${highlight(row.sentence, term)}</p>
              ${row.notes.length ? `<dl class="text-search-notes">${row.notes.map((note) =>
                `<div><dt>${highlight(note.term, term)} <small>${esc(note.origin)}</small></dt><dd>${esc(note.explanation || "")}</dd></div>`).join("")}</dl>`
                : '<p class="text-search-unannotated">此處未有對應字詞注釋，請按原文語境判讀。</p>'}
            </li>`).join("")}</ol>
          </section>`).join("")}`
        : !failed.length ? '<p class="text-search-empty">所選篇章未找到這個字詞。可改用單字、檢查原文字形，或擴大搜尋範圍。</p>' : "");
      region.setAttribute("aria-busy", "false");
    }

    function schedule() {
      ++revision; // 立即使舊請求失效，避免在輸入防抖期間顯示舊結果。
      clearTimeout(timer);
      timer = setTimeout(search, 180);
    }
    input.addEventListener("compositionstart", () => { composing = true; ++revision; clearTimeout(timer); });
    input.addEventListener("compositionend", () => { composing = false; schedule(); });
    input.addEventListener("input", (event) => { if (!composing && !event.isComposing) schedule(); });
    form.addEventListener("submit", (event) => { event.preventDefault(); if (!composing) search(); });
    boxes.forEach((box) => box.addEventListener("change", search));
    root.querySelectorAll("[data-select-scope]").forEach((button) => button.addEventListener("click", () => {
      boxes.forEach((box) => { box.checked = button.dataset.selectScope === "all"; });
      search();
    }));
    root.querySelectorAll("[data-search-example]").forEach((button) => button.addEventListener("click", () => {
      input.value = button.dataset.searchExample;
      search();
    }));
    result.addEventListener("click", (event) => {
      if (event.target.closest("[data-search-retry]")) search();
      const link = event.target.closest("[data-result-jump]");
      if (link) {
        event.preventDefault();
        const heading = document.getElementById(`text-search-title-${link.dataset.resultJump}`);
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: "start" });
      }
    });
    search();
  }

  return { render, findInText, highlight };
})();
