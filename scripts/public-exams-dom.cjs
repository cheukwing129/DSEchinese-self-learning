const {JSDOM,VirtualConsole}=require(process.env.JSDOM_PATH || 'jsdom');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const entries=JSON.parse(fs.readFileSync('data/public-exams/index.json','utf8')).years;
const total=entries.reduce((n,y)=>n+y.questionCount,0);
for(const entry of entries){
 const data=JSON.parse(fs.readFileSync(`data/public-exams/${entry.year}.json`,'utf8'));
 assert.equal(data.questions.length,entry.questionCount);
 assert.equal(data.totalMarks,entry.totalMarks);
 assert.equal(data.totalMarks,data.questions.reduce((n,q)=>n+q.marks,0));
 assert.deepEqual(data.questions.map(q=>q.number),Array.from({length:entry.questionCount},(_,i)=>i+1));
 assert(data.questions.every(q=>q.question&&q.answer&&q.scoring&&q.texts.length&&!q.question.includes('乙部')));
 for(const q of data.questions.filter(q=>q.questionTable)){assert(q.questionTable.headers.length>1);assert(q.questionTable.rows.every(row=>row.length===q.questionTable.headers.length));}
}
const base=process.env.EXAM_TEST_URL || 'http://127.0.0.1:4178/';
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,30));}throw Error('DOM wait timed out');}
(async()=>{
 const errors=[];
 const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=await JSDOM.fromURL(base+'#/public-exams',{runScripts:'dangerously',resources:'usable',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){w.fetch=(p)=>fetch(new URL(p,base));w.scrollTo=()=>{};}});
 const w=dom.window,d=w.document;
 await until(()=>d.querySelectorAll('.exam-year-card').length===entries.length);
 for(const {year,questionCount} of entries){
  w.location.hash=`#/public-exams/${year}`;
  await until(()=>d.querySelector('h1')?.textContent===`公開試試題 · ${year}`);
  assert.equal(d.querySelectorAll('.exam-question').length,questionCount);
  const data=JSON.parse(fs.readFileSync(`data/public-exams/${year}.json`,'utf8'));
  assert.equal(d.querySelectorAll('.exam-table').length,data.questions.filter(q=>q.questionTable).length);
  assert.equal(d.querySelectorAll('.exam-answer[open]').length,0);
  d.querySelector('#exam-toggle-answers').click();
  assert.equal(d.querySelectorAll('.exam-answer[open]').length,questionCount);
  d.querySelector('#exam-toggle-answers').click();
  assert.equal(d.querySelectorAll('.exam-answer[open]').length,0);
  const select=d.querySelector('#exam-text-filter');select.selectedIndex=1;select.dispatchEvent(new w.Event('change'));
  const visible=[...d.querySelectorAll('.exam-question')].filter(a=>!a.hidden);
  assert(visible.length>0&&visible.length<questionCount);
  d.querySelector('#exam-toggle-answers').click();assert(visible.every(a=>a.querySelector('details').open));
  select.value='';select.dispatchEvent(new w.Event('change'));
  assert.equal(d.querySelectorAll('.exam-question[hidden]').length,0);
 }
 w.location.hash='#/public-exams/1999';await until(()=>d.querySelector('.is-not-found'));
 w.location.hash='#/';await until(()=>d.querySelectorAll('.chapter-card').length===16);
 assert(d.querySelector('main a[href="#/public-exams"]'));
 w.location.hash='#/public-exams/2026';w.location.hash='#/';await until(()=>d.querySelectorAll('.chapter-card').length===16);
 await new Promise(r=>setTimeout(r,150));assert.equal(d.querySelectorAll('.chapter-card').length,16);
 assert.deepEqual(errors,[]);dom.window.close();
 console.log(`Passed: ${entries.length} years, ${total} questions, data validation, actual built app routes, answer toggles, filters, missing year, homepage and navigation race; no runtime errors.`);
})().catch(e=>{console.error(e);process.exitCode=1;});
