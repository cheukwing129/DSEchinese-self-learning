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
  function coverageTable(index) {
    if (!index.coverage) return '';
    const tags = values => index.typeLegend.filter(t => values.includes(t)).map(t => `<span class="exam-type" data-type="${esc(t)}">${esc(t)}</span>`).join('');
    return `<section class="exam-coverage" aria-labelledby="exam-coverage-title"><div class="exam-coverage-heading"><h2 id="exam-coverage-title">歷年出題篇章一覽</h2><span>16 篇 · ${index.years.length} 年</span></div><p id="exam-coverage-help">每行為篇章，每欄為年份。點選有題型的格子，可查看該年該篇試題。表格可左右捲動。</p><div class="exam-type-legend" aria-label="題型圖例">${tags(index.typeLegend)}</div><p class="exam-coverage-note">「背默」包括摘錄原句及原文填充；「問答」包括以自己的文句填表。選擇題按考核內容細分：內容、手法、詞解、虛詞、句式、體裁及格律；「句式」指文言句式辨識，如倒裝句、被動句。同題含多個分題時，可同時列出多類。跨篇章比較及選項引文均計入；同一篇同一年只計一個出題年份。「—」表示該年甲部未涉及。</p><div class="exam-coverage-scroll" role="region" aria-label="16篇文章歷年出題統計表" aria-describedby="exam-coverage-help" tabindex="0"><table class="exam-coverage-table"><caption>甲部指定閱讀篇章：${index.years.at(-1).year}–${index.years[0].year}</caption><thead><tr><th scope="col">篇章</th>${index.years.map(y => `<th scope="col"><a href="#/public-exams/${y.year}">${y.year}</a></th>`).join('')}<th scope="col">出題年份數</th></tr></thead><tbody>${index.coverage.map(row => `<tr><th scope="row">${esc(row.title)}</th>${index.years.map(y => {
      const questions = row.years[y.year];
      if (!questions) return '<td class="exam-coverage-empty"><span aria-label="未涉及">—</span></td>';
      const labels = [...new Set(questions.flatMap(q => q.types))];
      return `<td><a class="exam-coverage-cell" href="#/public-exams/${y.year}?text=${encodeURIComponent(row.id)}" aria-label="${esc(row.title)}，${y.year}年，${esc(labels.join('、'))}，第${questions.map(q => q.number).join('、')}題">${tags(labels)}<small>第 ${questions.map(q => q.number).join('、')} 題</small></a></td>`;
    }).join('')}<td class="exam-coverage-total">${Object.keys(row.years).length}<small> / ${index.years.length} 年</small></td></tr>`).join('')}</tbody><tfoot><tr><th scope="row">每年涉及篇數</th>${index.years.map(y => `<td class="exam-coverage-total">${index.coverage.filter(row => row.years[y.year]).length}<small> 篇</small></td>`).join('')}<td class="exam-coverage-total">—</td></tr></tfoot></table></div></section>`;
  }
  function textPracticeCards(index) {
    return `<section class="exam-text-practice" aria-labelledby="exam-text-practice-title"><h2 id="exam-text-practice-title" class="exam-practice-title">按篇章練習</h2><p class="exam-intro">集中重溫同一篇章的歷年試題，按年份排列，逐題查看答案。</p><div class="exam-grid exam-text-grid">${index.coverage.map(row => {
      const count = Object.values(row.years).reduce((sum, qs) => sum + qs.length, 0);
      return `<a class="exam-text-card" href="#/public-exams/text/${encodeURIComponent(row.id)}"><h3>${esc(row.title)}</h3><span>${Object.keys(row.years).length} 年 · ${count} 題</span><strong>按篇章練習 →</strong></a>`;
    }).join('')}</div></section>`;
  }
  function inlineText(text) {
    return esc(text).replace(/【([^】]+)】/g, '<strong>【$1】</strong>').replace(/_{3,}|＿{3,}/g, '<span class="exam-blank">$&</span>');
  }
  function questionBody(q) {
    if (q.vocabulary) return vocabularyBody(q);
    const blocks=[];
    const push=(kind,text)=>{
      const previous=blocks.at(-1);
      if ((kind==='options'||kind==='passage') && previous?.kind===kind) previous.items.push(text);
      else blocks.push({kind,items:[text]});
    };
    q.question.split('\n').forEach((line,i)=>{
      if (!line.trim()) return;
      if(q.passageLines?.includes(i)){push('passage',line);return;}
      if(/^[A-D][.．、]/.test(line.trim())){
        line.split(/(?=[A-D][.．、])/).filter(t=>t.trim()).forEach(t=>push('options',t));return;
      }
      push(i===0?'lead':/^(?:\([ivx]+\)|（[ivx]+）)/i.test(line)?'part':/^(?:\([1-9]\)|（[1-9]）)/.test(line)?'statement':'paragraph',line);
    });
    return blocks.map(block=>{
      if(block.kind==='options')return `<ol class="exam-options ${block.items.some(t=>t.length>40)?'exam-options-long':''}" aria-label="選項">${block.items.map(t=>{
        const [,label,body]=t.match(/^([A-D][.．、])(.*)$/s);
        return `<li><span class="exam-option-label">${esc(label)}</span><span>${inlineText(body)}</span></li>`;
      }).join('')}</ol>`;
      if(block.kind==='passage')return `<blockquote class="exam-passage">${block.items.map(t=>`<p>${inlineText(t)}</p>`).join('')}</blockquote>`;
      return `<p class="exam-prompt-${block.kind}">${inlineText(block.items[0])}</p>`;
    }).join('');
  }
  function answerParagraphs(text) {
    return text.split('\n').filter(t=>t.trim()).map(t=>`<p>${inlineText(t)}</p>`).join('');
  }
  function vocabularyBody(q) {
    const isChoice = q.types.includes('選擇（詞解）');
    const items = q.vocabulary.map(item => {
      const before = item.quote.slice(0,item.targetStart);
      const after = item.quote.slice(item.targetStart+item.target.length);
      return `<section class="exam-vocab-item"><div class="exam-vocab-heading">${item.part ? `<span class="exam-vocab-part">（${esc(item.part)}）</span>` : ''}<span>《${esc(item.text)}》</span></div><p class="exam-vocab-quote">${esc(before)}<strong class="exam-vocab-target">${esc(item.target)}</strong>${esc(after)}</p><div class="exam-vocab-task"><span>考問字詞</span><strong>${esc(item.target)}</strong>${isChoice ? '' : '<span class="exam-vocab-response">詞義：<span aria-label="作答橫線"></span></span>'}</div></section>`;
    }).join('');
    // Reuse the option renderer without repeating the original quote or legacy target notation.
    const optionLines = q.question.split('\n').filter(line=>/^[A-D][.．、]/.test(line));
    const options = isChoice ? questionBody({question:['',...optionLines].join('\n')}) : '';
    return `<p class="exam-prompt-lead">${esc(q.question.split('\n')[0])}</p><div class="exam-vocabulary">${items}</div>${options}`;
  }
  function vocabularyAnswers(q) {
    if (!q.vocabulary?.every(item=>item.definition)) return answerParagraphs(q.answer);
    return `<dl class="exam-vocab-answers">${q.vocabulary.map(item=>`<div><dt>${item.part ? `<span>（${esc(item.part)}）</span>` : ''}<strong>${esc(item.target)}</strong></dt><dd>${esc(item.definition)}</dd></div>`).join('')}</dl>`;
  }
  function scopeToText(q, titles) {
    if (!q.vocabulary) return q;
    const items = q.vocabulary.filter(item => titles.includes(item.text));
    if (items.length === q.vocabulary.length) return q;
    const marks = items.reduce((sum,item) => sum + item.marks,0);
    return {...q, vocabulary:items, texts:[...new Set(items.map(item=>item.text))], marks,
      question:q.question.replace(/[（(]\s*\d+\s*分\s*[）)]/,`（${marks}分）`),
      scoring:[q.vocabularyScoring,...items.map(item=>item.scoring)].filter(Boolean).join('\n'),
      scopeNote:`原題共 ${q.marks} 分；本篇只顯示${items.map(item=>`（${item.part}）`).join('、')}，共 ${marks} 分。`};
  }
  function questionCard(q, prefix = '', year = '') {
    return `<article class="exam-question" id="exam-${prefix}q${q.number}" data-number="${q.number}"><header><div class="exam-question-heading"><p class="exam-question-kicker">${year ? `HKDSE ${year}` : 'HKDSE'} · 甲部</p><h2>第 ${q.number} 題</h2></div><span class="exam-marks">${q.marks}<small> 分</small></span></header><div class="exam-question-meta"><div class="exam-question-types">${(q.types||[]).map(t=>`<span class="exam-type" data-type="${esc(t)}">${esc(t)}</span>`).join('')}</div><p>${q.texts.map(t=>`《${esc(t)}》`).join(' · ')}</p></div><div class="exam-question-text">${q.scopeNote ? `<p class="exam-scope-note">${esc(q.scopeNote)}</p>` : ''}<div class="exam-prompt-content">${questionBody(q)}</div>${questionTable(q.questionTable)}</div><details class="exam-answer"><summary>查看答案與評分重點</summary><div class="exam-answer-body"><section class="exam-solution"><p class="section-kicker">${esc(q.answerLabel)}</p><div class="exam-solution-text">${vocabularyAnswers(q)}</div></section><aside class="exam-marking-note"><h3>評分與作答重點</h3>${answerParagraphs(q.scoring)}</aside></div></details></article>`;
  }
  function renderText(index, row, papers) {
    App.setCrumb(`${row.title} · 公開試試題`);
    const groups = papers.map(p => ({...p, questions:p.questions.filter(q => q.texts.some(t => row.examTitles.includes(t))).map(q=>scopeToText(q,row.examTitles))}));
    const count = groups.reduce((sum,p) => sum+p.questions.length,0);
    App.mount(`<section class="exam-archive"><a class="home-text-link" href="#/public-exams">← 公開試試題總覽</a><p class="section-kicker">HKDSE · 按篇章練習</p><h1 class="page-title">${esc(row.title)}</h1><p class="exam-intro">${groups.length} 年 · ${count} 題 · 歷年甲部試題</p><p class="exam-note">詞解題只列本篇分題、對應答案及分值，並保留原分題編號。其餘跨篇章題保留完整內容及整題分值。</p><div class="exam-toolbar"><label for="exam-year-filter">按年份篩選 <select id="exam-year-filter"><option value="">全部年份</option>${groups.map(p => `<option value="${p.year}">${p.year}</option>`).join('')}</select></label><button type="button" class="btn btn-secondary" id="exam-text-toggle-answers">展開全部答案</button></div><p id="exam-text-count" role="status">顯示 ${count} 題</p>${groups.map(p => `<section class="exam-text-year" data-year="${p.year}" aria-labelledby="exam-year-${p.year}"><div class="exam-coverage-heading"><h2 id="exam-year-${p.year}">${p.year} 年</h2><a class="home-text-link" href="#/public-exams/${p.year}?text=${encodeURIComponent(row.id)}">查看該年試題 →</a></div><p class="exam-note">${esc(p.answerNote)}</p>${p.questions.map(q => questionCard(q,`${p.year}-`,p.year)).join('')}</section>`).join('')}</section>`);
    const filter=document.getElementById('exam-year-filter');
    const toggle=document.getElementById('exam-text-toggle-answers');
    const sections=[...document.querySelectorAll('.exam-text-year')];
    const visibleAnswers=()=>sections.filter(s=>!s.hidden).flatMap(s=>[...s.querySelectorAll('.exam-answer')]);
    const sync=()=>{toggle.textContent=visibleAnswers().every(a=>a.open)?'收起全部答案':'展開全部答案';};
    filter.addEventListener('change',()=>{
      sections.forEach(s=>{s.hidden=!!filter.value && s.dataset.year!==filter.value;});
      document.getElementById('exam-text-count').textContent=`顯示 ${visibleAnswers().length} 題`;
      sync();
    });
    toggle.addEventListener('click',()=>{
      const answers=visibleAnswers(),open=!answers.every(a=>a.open);
      answers.forEach(a=>{a.open=open;});sync();
    });
    document.querySelectorAll('.exam-answer').forEach(a=>a.addEventListener('toggle',sync));
  }
  function renderIndex(index) {
    App.setCrumb('公開試試題');
    const views = [
      ['按篇章練習', textPracticeCards(index)],
      ['按年份練習', `<h2 class="exam-practice-title">按年份練習</h2><div class="exam-grid">${index.years.map(y => `<a class="exam-year-card" href="#/public-exams/${y.year}"><span class="section-kicker">香港中學文憑考試</span><h2>${y.year}</h2><p>甲部 · 指定閱讀篇章</p><span>${y.questionCount} 題 · 原始分值 ${y.totalMarks} 分</span><strong>查看題目 →</strong></a>`).join('')}</div>`],
      ['歷年出題統計', coverageTable(index)]
    ];
    App.mount(`<section class="exam-archive">
      <p class="section-kicker">HKDSE · 指定閱讀篇章</p>
      <h1 class="page-title">公開試試題</h1>
      <p class="exam-intro">先作答，再逐題展開答案與評分重點。</p>
      <div class="exam-views" role="group" aria-label="試題瀏覽方式">
        ${views.map(([name],i)=>`<button type="button" aria-pressed="${i===0}" aria-controls="exam-view-${i}">${name}</button>`).join('')}
      </div>
      ${views.map(([,content],i)=>`<div id="exam-view-${i}" ${i?'hidden':''}>${content}</div>`).join('')}
      ${index.scopeNote ? `<p class="exam-note">${esc(index.scopeNote)}</p>` : ''}
    </section>`);
    const buttons = document.querySelectorAll('.exam-views button');
    buttons.forEach(button => button.addEventListener('click', () => {
      buttons.forEach(item => {
        item.setAttribute('aria-pressed', String(item === button));
        document.getElementById(item.getAttribute('aria-controls')).hidden = item !== button;
      });
    }));
  }
  function renderYear(index, data) {
    App.setCrumb(`${data.year} · 公開試試題`);
    const texts = [...new Set(data.questions.flatMap(q => q.texts))];
    App.mount(`<section class="exam-archive"><a class="home-text-link" href="#/public-exams">← 全部年份</a><p class="section-kicker">HKDSE ${data.year} · 甲部</p><h1 class="page-title">公開試試題 · ${data.year}</h1><p class="exam-intro">指定閱讀篇章 · ${data.questions.length} 題 · 原始分值 ${data.totalMarks} 分（佔全卷 ${data.weightPercent}%）</p>${nav(index.years,data.year)}<p class="exam-note">${esc(data.answerNote)}</p><div class="exam-toolbar"><label for="exam-text-filter">按篇章篩選 <select id="exam-text-filter"><option value="">全部篇章</option>${texts.map(t=>`<option>${esc(t)}</option>`).join('')}</select></label><button type="button" class="btn btn-secondary" id="exam-toggle-answers">展開全部答案</button></div><p id="exam-count" role="status">顯示 ${data.questions.length} 題</p><div id="exam-questions">${data.questions.map(q=>questionCard(q,'',data.year)).join('')}</div><p class="exam-note">試題版權屬香港考試及評核局。原始分值與佔全卷比例分開列示，並非將甲部改作30分。</p></section>`);
    const filter = document.getElementById('exam-text-filter');
    const toggle = document.getElementById('exam-toggle-answers');
    let articles = [...document.querySelectorAll('.exam-question')];
    const visible = () => articles.filter(a => !a.hidden);
    function syncToggle() {
      const allOpen = visible().every(a => a.querySelector('details').open);
      toggle.textContent = allOpen ? '收起全部答案' : '展開全部答案';
    }
    filter.addEventListener('change', () => {
      const openStates = new Map(articles.map(a=>[a.dataset.number,a.querySelector('details').open]));
      const questions = data.questions.filter(q=>!filter.value || q.texts.includes(filter.value));
      document.getElementById('exam-questions').innerHTML = questions.map(q=>questionCard(filter.value ? scopeToText(q,[filter.value]) : q,'',data.year)).join('');
      articles = [...document.querySelectorAll('.exam-question')];
      articles.forEach(a=>{
        const details = a.querySelector('details');
        details.open = openStates.get(a.dataset.number) || false;
        details.addEventListener('toggle',syncToggle);
      });
      document.getElementById('exam-count').textContent = `顯示 ${visible().length} 題`;
      syncToggle();
    });
    const requestedText = index.coverage?.find(row => row.id === Router.currentQuery().text);
    const initialText = requestedText && texts.find(t => requestedText.examTitles.includes(t));
    if (initialText) {
      filter.value = initialText;
      filter.dispatchEvent(new Event('change'));
    }
    toggle.addEventListener('click', () => {
      const open = !visible().every(a => a.querySelector('details').open);
      visible().forEach(a => { a.querySelector('details').open = open; });
      syncToggle();
    });
    articles.forEach(a => a.querySelector('details').addEventListener('toggle',syncToggle));
  }
  return { renderIndex, renderYear, renderText };
})();
