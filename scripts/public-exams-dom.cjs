const {JSDOM,VirtualConsole}=require(process.env.JSDOM_PATH || 'jsdom');
const assert=require('node:assert/strict');
const base=process.env.EXAM_TEST_URL || 'http://127.0.0.1:4178/';
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,30));}throw Error('DOM wait timed out');}
(async()=>{
 const errors=[];
 const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=await JSDOM.fromURL(base+'#/public-exams',{runScripts:'dangerously',resources:'usable',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){w.fetch=(p)=>fetch(new URL(p,base));w.scrollTo=()=>{};}});
 const w=dom.window,d=w.document;
 await until(()=>d.querySelectorAll('.exam-year-card').length===3);
 for(const year of [2026,2025,2024]){
  w.location.hash=`#/public-exams/${year}`;
  await until(()=>d.querySelector('h1')?.textContent===`公開試試題 · ${year}`);
  assert.equal(d.querySelectorAll('.exam-question').length,8);
  assert.equal(d.querySelectorAll('.exam-answer[open]').length,0);
  d.querySelector('#exam-toggle-answers').click();
  assert.equal(d.querySelectorAll('.exam-answer[open]').length,8);
  d.querySelector('#exam-toggle-answers').click();
  assert.equal(d.querySelectorAll('.exam-answer[open]').length,0);
  const select=d.querySelector('#exam-text-filter');select.selectedIndex=1;select.dispatchEvent(new w.Event('change'));
  const visible=[...d.querySelectorAll('.exam-question')].filter(a=>!a.hidden);
  assert(visible.length>0&&visible.length<8);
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
 console.log('Passed: actual built app routes, 24 questions, answer toggles, filters, missing year, homepage and navigation race; no runtime errors.');
})().catch(e=>{console.error(e);process.exitCode=1;});
