const {JSDOM,VirtualConsole}=require(process.env.JSDOM_PATH || 'jsdom');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const index=JSON.parse(fs.readFileSync('data/public-exams/index.json','utf8'));
const entries=index.years;
const total=entries.reduce((n,y)=>n+y.questionCount,0);
const normalizeText=text=>text.replace(/\s/g,'');
function assertVocabularyScope(root,row,year){
 const paper=JSON.parse(fs.readFileSync(`data/public-exams/${year}.json`,'utf8'));
 for(const q of paper.questions.filter(q=>q.vocabulary&&q.texts.some(t=>row.examTitles.includes(t)))){
  const article=root.querySelector(`.exam-question[data-number="${q.number}"]`);
  const expected=q.vocabulary.filter(item=>row.examTitles.includes(item.text));
  assert.deepEqual([...article.querySelectorAll('.exam-vocab-target')].map(el=>el.textContent),expected.map(item=>item.target));
  assert.deepEqual([...article.querySelectorAll('.exam-vocab-heading>span:last-child')].map(el=>el.textContent),expected.map(item=>`《${item.text}》`));
  assert.equal(Number(article.querySelector('.exam-marks').textContent.replace(/\D/g,'')),expected.reduce((n,item)=>n+item.marks,0));
  if(q.types.includes('詞解'))assert.deepEqual([...article.querySelectorAll('.exam-vocab-answers dd')].map(el=>el.textContent),expected.map(item=>item.definition));
  if(expected.length<q.vocabulary.length){
   assert(article.querySelector('.exam-scope-note'));
   assert.equal(normalizeText([...article.querySelectorAll('.exam-marking-note p')].map(p=>p.textContent).join('')),normalizeText([q.vocabularyScoring,...expected.map(item=>item.scoring)].filter(Boolean).join('')));
  }
 }
}
for(const entry of entries){
 const data=JSON.parse(fs.readFileSync(`data/public-exams/${entry.year}.json`,'utf8'));
 assert.equal(data.questions.length,entry.questionCount);
 assert.equal(data.totalMarks,entry.totalMarks);
 assert.equal(data.totalMarks,data.questions.reduce((n,q)=>n+q.marks,0));
 assert.deepEqual(data.questions.map(q=>q.number),Array.from({length:entry.questionCount},(_,i)=>i+1));
 assert(data.questions.every(q=>!q.types.includes('選擇')&&!q.answerLabel.includes('教師會議')));
 assert(data.questions.every(q=>q.question&&q.answer&&q.scoring&&q.texts.length&&!q.question.includes('乙部')));
 for(const q of data.questions.filter(q=>q.questionTable)){assert(q.questionTable.headers.length>1);assert(q.questionTable.rows.every(row=>row.length===q.questionTable.headers.length));}
 for(const q of data.questions)if(q.passageLines){assert(q.passageLines.every(i=>Number.isInteger(i)&&q.question.split('\n')[i]?.trim()),'Passage indices must refer to existing nonempty question lines');}
 for(const q of data.questions)if(q.vocabulary){
  assert.equal(q.vocabulary.reduce((sum,item)=>sum+item.marks,0),q.marks);
  for(const item of q.vocabulary){
   assert.equal(item.quote.slice(item.targetStart,item.targetStart+item.target.length),item.target);
   assert(q.texts.includes(item.text));
   assert(q.question.replace(/[【】]/g,'').includes(item.quote));
  }
  if(q.types.includes('詞解'))assert.deepEqual(q.vocabulary.map(v=>v.definition),q.answer.split('\n').map(line=>line.replace(/^\([ivx]+\)\s*/,'')));
 }
}
const base=process.env.EXAM_TEST_URL || 'http://127.0.0.1:4178/';
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,30));}throw Error('DOM wait timed out');}
(async()=>{
 const errors=[];
 const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=await JSDOM.fromURL(base+'#/public-exams',{runScripts:'dangerously',resources:'usable',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){w.fetch=(p)=>fetch(new URL(p,base));w.scrollTo=()=>{};}});
 const w=dom.window,d=w.document;
 await until(()=>d.querySelectorAll('.exam-year-card').length===entries.length);
 assert.equal(d.querySelectorAll('.exam-coverage-table tbody tr').length,16);
 assert.equal(d.querySelectorAll('.exam-coverage-table thead th').length,entries.length+2);
 const rows=[...d.querySelectorAll('.exam-coverage-table tbody tr')];
 assert.equal(d.querySelectorAll('.exam-text-card').length,16);
 assert(![...d.querySelectorAll('.exam-type-legend .exam-type')].some(t=>t.textContent==='選擇'));
 assert(d.querySelector('.exam-type-legend').textContent.includes('選擇（句式）'));
 assert(d.querySelector('.exam-type-legend').textContent.includes('選擇（內容）'));
 const practiceTitles=[...d.querySelectorAll('.exam-practice-title')].map(h=>h.textContent);
 assert.deepEqual(practiceTitles,['按篇章練習','按年份練習']);
 for(const [i,row] of index.coverage.entries()){
  assert.equal(rows[i].querySelector('th').textContent,row.title);
  for(const [j,entry] of entries.entries()){
   const cell=rows[i].querySelectorAll('td')[j];
   const expected=row.years[entry.year];
   assert.equal(!!cell.querySelector('a'),!!expected);
   if(expected){
    assert.deepEqual([...cell.querySelectorAll('.exam-type')].map(t=>t.textContent),index.typeLegend.filter(t=>expected.some(q=>q.types.includes(t))));
   }
  }
 }
 // Mixed-format Q6 in 2020: only Yueyanglouji has a multiple-choice part.
 assert.deepEqual(index.coverage.find(r=>r.id==='lunyu-renxiaojunzi').years[2020].find(q=>q.number===6).types,['問答']);
 assert.deepEqual(index.coverage.find(r=>r.id==='yueyanglouji').years[2020].find(q=>q.number===6).types,['選擇（內容）']);
 const matrixLinks=[...d.querySelectorAll('.exam-coverage-cell')].map(a=>({hash:a.getAttribute('href'),label:a.getAttribute('aria-label')}));
 for(const link of matrixLinks){
  w.location.hash=link.hash;
  const [year,query]=link.hash.slice('#/public-exams/'.length).split('?');
  const row=index.coverage.find(r=>r.id===new URLSearchParams(query).get('text'));
  await until(()=>d.querySelector('h1')?.textContent===`公開試試題 · ${year}` && row.examTitles.includes(d.querySelector('#exam-text-filter')?.value));
  assert.deepEqual([...d.querySelectorAll('.exam-question:not([hidden])')].map(a=>Number(a.dataset.number)),row.years[year].map(q=>q.number));
  assertVocabularyScope(d,row,year);
  assert.equal(d.querySelectorAll('.exam-answer[open]').length,0);
 }
 for(const row of index.coverage){
  w.location.hash=`#/public-exams/text/${encodeURIComponent(row.id)}`;
  await until(()=>d.querySelector('h1')?.textContent===row.title);
  assert.equal(d.querySelectorAll('.exam-sources').length,0);
  assert(!d.querySelector('main').textContent.includes('已核對教師會議提示'));
  const expected=Object.entries(row.years).sort((a,b)=>Number(b[0])-Number(a[0]));
  assert.deepEqual([...d.querySelectorAll('.exam-text-year')].map(s=>s.dataset.year),expected.map(([year])=>year));
  assert.equal(d.querySelectorAll('.exam-question').length,expected.reduce((n,[,qs])=>n+qs.length,0));
  assert.equal(d.querySelectorAll('.exam-answer[open]').length,0);
  assert.equal(new Set([...d.querySelectorAll('.exam-question')].map(q=>q.id)).size,d.querySelectorAll('.exam-question').length);
  for(const section of d.querySelectorAll('.exam-text-year')){
   assert.deepEqual([...section.querySelectorAll('.exam-question')].map(q=>Number(q.dataset.number)),row.years[section.dataset.year].map(q=>q.number));
   assertVocabularyScope(section,row,section.dataset.year);
  }
  const toggle=d.querySelector('#exam-text-toggle-answers');toggle.click();
  assert.equal(d.querySelectorAll('.exam-answer[open]').length,d.querySelectorAll('.exam-answer').length);
  const select=d.querySelector('#exam-year-filter');select.selectedIndex=1;select.dispatchEvent(new w.Event('change'));
  assert.equal(d.querySelectorAll('.exam-text-year:not([hidden])').length,1);
  toggle.click();
  assert.equal(d.querySelectorAll('.exam-text-year:not([hidden]) .exam-answer[open]').length,0);
  assert.equal(d.querySelectorAll('.exam-text-year[hidden] .exam-answer[open]').length,d.querySelectorAll('.exam-text-year[hidden] .exam-answer').length);
  select.value='';select.dispatchEvent(new w.Event('change'));
  assert.equal(d.querySelectorAll('.exam-text-year[hidden]').length,0);
 }
 w.location.hash='#/public-exams/text/missing';await until(()=>d.querySelector('.is-not-found'));
 for(const {year,questionCount} of entries){
  w.location.hash=`#/public-exams/${year}`;
  await until(()=>d.querySelector('h1')?.textContent===`公開試試題 · ${year}`);
  assert.equal(d.querySelectorAll('.exam-sources').length,0);
  assert(!d.querySelector('main').textContent.includes('已核對教師會議提示'));
  assert.equal(d.querySelectorAll('.exam-question').length,questionCount);
  const data=JSON.parse(fs.readFileSync(`data/public-exams/${year}.json`,'utf8'));
  for(const q of data.questions){
   const article=d.querySelector(`#exam-q${q.number}`);
   if(q.vocabulary){
    const items=[...article.querySelectorAll('.exam-vocab-item')];
    assert.equal(items.length,q.vocabulary.length);
    items.forEach((item,i)=>{
     assert.equal(item.querySelector('.exam-vocab-quote').textContent,q.vocabulary[i].quote);
     assert.equal(item.querySelector('.exam-vocab-target').textContent,q.vocabulary[i].target);
     assert.equal(item.querySelector('.exam-vocab-task>strong').textContent,q.vocabulary[i].target);
    });
    if(q.types.includes('詞解')){
     assert.equal(article.querySelectorAll('.exam-vocab-response').length,items.length);
     assert.deepEqual([...article.querySelectorAll('.exam-vocab-answers dd')].map(dd=>dd.textContent),q.vocabulary.map(v=>v.definition));
    }else{
     assert.equal(article.querySelectorAll('.exam-vocab-response').length,0);
     assert.equal(article.querySelectorAll('.exam-options li').length,4);
     assert.equal(normalizeText(article.querySelector('.exam-solution-text').textContent),normalizeText(q.answer));
    }
    assert(!article.querySelector('.exam-prompt-content').textContent.includes('粗體字以【】標示'));
   }else{
    assert.equal(normalizeText(article.querySelector('.exam-prompt-content').textContent),normalizeText(q.question),`${year} Q${q.number}: prompt text changed by formatting`);
    assert.equal(normalizeText(article.querySelector('.exam-solution-text').textContent),normalizeText(q.answer),`${year} Q${q.number}: answer text changed`);
   }
   assert.equal(normalizeText([...article.querySelectorAll('.exam-marking-note p')].map(p=>p.textContent).join('')),normalizeText(q.scoring));
   assert.equal(article.querySelectorAll('.exam-passage p').length,q.vocabulary?0:q.passageLines?.length||0);
  }
  assert.equal(d.querySelectorAll('.exam-table').length,data.questions.filter(q=>q.questionTable).length);
  assert.equal(d.querySelectorAll('.exam-answer[open]').length,0);
  d.querySelector('#exam-toggle-answers').click();
  assert.equal(d.querySelectorAll('.exam-answer[open]').length,questionCount);
  d.querySelector('#exam-toggle-answers').click();
  assert.equal(d.querySelectorAll('.exam-answer[open]').length,0);
  const select=d.querySelector('#exam-text-filter');select.selectedIndex=1;select.dispatchEvent(new w.Event('change'));
  const visible=[...d.querySelectorAll('.exam-question')].filter(a=>!a.hidden);
  assert(visible.length>0&&visible.length<questionCount);
  const row=index.coverage.find(row=>row.examTitles.includes(select.value));
  assertVocabularyScope(d,row,year);
  d.querySelector('#exam-toggle-answers').click();assert(visible.every(a=>a.querySelector('details').open));
  select.value='';select.dispatchEvent(new w.Event('change'));
  assert.equal(d.querySelectorAll('.exam-question[hidden]').length,0);
  for(const q of data.questions.filter(q=>q.vocabulary))assert.equal(d.querySelector(`#exam-q${q.number} .exam-marks`).textContent.replace(/\D/g,''),String(q.marks));
 }
 w.location.hash='#/public-exams/1999';await until(()=>d.querySelector('.is-not-found'));
 w.location.hash='#/';await until(()=>d.querySelectorAll('.chapter-card').length===16);
 assert(d.querySelector('main a[href="#/public-exams"]'));
 assert.equal(d.querySelectorAll('.home-action-grid').length,1);
 assert.equal(d.querySelectorAll('.home-action-grid > article').length,4);
 assert.deepEqual([...d.querySelectorAll('.home-action-grid > article a')].slice(1).map(a=>a.getAttribute('href')),['#/overview','#/search','#/public-exams']);
 w.location.hash='#/public-exams/2026';w.location.hash='#/';await until(()=>d.querySelectorAll('.chapter-card').length===16);
 await new Promise(r=>setTimeout(r,150));assert.equal(d.querySelectorAll('.chapter-card').length,16);
 assert.deepEqual(errors,[]);dom.window.close();
 console.log(`Passed: 16 chapter practice pages and four ordered home cards, 16-text coverage table, ${matrixLinks.length} filtered matrix links, ${entries.length} years, ${total} questions, data validation, actual built app routes, answer toggles, filters, missing year, homepage and navigation race; no runtime errors.`);
})().catch(e=>{console.error(e);process.exitCode=1;});
