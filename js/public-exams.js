/* Public examination archive: loaded only on /public-exams routes. */
const PublicExams = (() => {
  const esc = (value) => App.escapeHTML(value);
  const lines = (text) => esc(text).replace(/\n/g, '<br>');
  function questionTable(table) {
    if (!table) return '';
    return `<div class="exam-table-scroll" role="region" aria-label="題目表格" tabindex="0"><table class="exam-table"><thead><tr>${table.headers.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${table.rows.map(row=>`<tr>${row.map(cell=>`<td>${lines(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function nav(years, selected) {
    return `<nav class="exam-years" aria-label="試題年份">${years.map(y => `<a class="btn ${y.year === selected ? 'btn-primary' : 'btn-secondary'}" ${y.year === selected ? 'aria-current="page"' : ''} href="#/public-exams/${y.year}">${y.year}</a>`).join('')}</nav>`;
  }
  function renderIndex(index) {
    App.setCrumb('公開試試題');
    App.mount(`<section class="exam-archive"><p class="section-kicker">HKDSE · 指定閱讀篇章</p><h1 class="page-title">公開試試題</h1><p class="exam-intro">重溫甲部課文問答。先作答，再逐題展開答案與評分重點。</p>${index.scopeNote ? `<p class="exam-note">${esc(index.scopeNote)}</p>` : ''}<div class="exam-grid">${index.years.map(y => `<a class="exam-year-card" href="#/public-exams/${y.year}"><span class="section-kicker">香港中學文憑考試</span><h2>${y.year}</h2><p>甲部 · 指定閱讀篇章</p><span>${y.questionCount} 題 · 原始分值 ${y.totalMarks} 分</span><strong>查看題目 →</strong></a>`).join('')}</div></section>`);
  }
  function renderYear(index, data) {
    App.setCrumb(`${data.year} · 公開試試題`);
    const texts = [...new Set(data.questions.flatMap(q => q.texts))];
    App.mount(`<section class="exam-archive"><a class="home-text-link" href="#/public-exams">← 全部年份</a><p class="section-kicker">HKDSE ${data.year} · 甲部</p><h1 class="page-title">公開試試題 · ${data.year}</h1><p class="exam-intro">指定閱讀篇章 · ${data.questions.length} 題 · 原始分值 ${data.totalMarks} 分（佔全卷 ${data.weightPercent}%）</p>${nav(index.years,data.year)}<p class="exam-note">${esc(data.answerNote)}</p><div class="exam-toolbar"><label for="exam-text-filter">按篇章篩選 <select id="exam-text-filter"><option value="">全部篇章</option>${texts.map(t=>`<option>${esc(t)}</option>`).join('')}</select></label><button type="button" class="btn btn-secondary" id="exam-toggle-answers">展開全部答案</button></div><p id="exam-count" role="status">顯示 ${data.questions.length} 題</p><div id="exam-questions">${data.questions.map(q=>`<article class="exam-question" id="exam-q${q.number}" data-number="${q.number}"><header><h2>第 ${q.number} 題</h2><span class="exam-marks">${q.marks} 分</span></header><div class="exam-question-text">${lines(q.question)}${questionTable(q.questionTable)}</div><details class="exam-answer"><summary>查看答案與評分重點</summary><div class="exam-answer-body"><p class="section-kicker">${esc(q.answerLabel)}</p><div>${lines(q.answer)}</div><h3>評分與作答重點</h3><p>${lines(q.scoring)}</p></div></details></article>`).join('')}</div><details class="exam-sources"><summary>資料來源</summary><ul>${data.sources.map(s=>`<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a></li>`).join('')}</ul></details><p class="exam-note">試題版權屬香港考試及評核局。原始分值與佔全卷比例分開列示，並非將甲部改作30分。</p></section>`);
    const filter = document.getElementById('exam-text-filter');
    const toggle = document.getElementById('exam-toggle-answers');
    const articles = [...document.querySelectorAll('.exam-question')];
    const visible = () => articles.filter(a => !a.hidden);
    function syncToggle() {
      const allOpen = visible().every(a => a.querySelector('details').open);
      toggle.textContent = allOpen ? '收起全部答案' : '展開全部答案';
    }
    filter.addEventListener('change', () => {
      articles.forEach((a,i) => { a.hidden = !!filter.value && !data.questions[i].texts.includes(filter.value); });
      document.getElementById('exam-count').textContent = `顯示 ${visible().length} 題`;
      syncToggle();
    });
    toggle.addEventListener('click', () => {
      const open = !visible().every(a => a.querySelector('details').open);
      visible().forEach(a => { a.querySelector('details').open = open; });
      syncToggle();
    });
    articles.forEach(a => a.querySelector('details').addEventListener('toggle',syncToggle));
  }
  return { renderIndex, renderYear };
})();
