import fs from 'node:fs';
import assert from 'node:assert/strict';
const root='data/public-exams/';
const index=JSON.parse(fs.readFileSync(root+'index.json','utf8'));
const curriculum=JSON.parse(fs.readFileSync('data/curriculum.json','utf8')).units;
const types=['詞解','背默','問答','語譯','選擇（內容）','選擇（手法）','選擇（詞解）','選擇（虛詞）','選擇（句式）','選擇（體裁）','選擇（格律）'];
const normalize=s=>s.replace(/（[^）]*）/g,'').replace(/[・·‧]/g,'').replace(/秋情$|元夕$/g,'');
const coverage=curriculum.map(u=>({id:u.id,title:u.title,examTitles:[],years:{}}));
for(const entry of index.years){
 const data=JSON.parse(fs.readFileSync(`${root}${entry.year}.json`,'utf8'));
 assert.equal(data.questions.length,entry.questionCount);
 for(const q of data.questions){
  assert(q.types?.length,`${entry.year} Q${q.number}: missing types`);
  assert(!q.textTypes || Object.keys(q.textTypes).every(t=>q.texts.includes(t)),'Unknown override title');
  for(const title of q.texts){
   const row=coverage.find(u=>normalize(u.title)===normalize(title));
   assert(row,`Unknown title: ${title}`);
   if(!row.examTitles.includes(title))row.examTitles.push(title);
   const tags=q.textTypes?.[title] || q.types;
   assert(tags.length && tags.every(t=>types.includes(t)),`Unknown type: ${tags}`);
   (row.years[entry.year] ||= []).push({number:q.number,types:tags});
  }
 }
}
assert.equal(coverage.length,16);
const result={...index,typeLegend:types,coverage};
const output=JSON.stringify(result,null,2)+'\n';
if(process.argv.includes('--write'))fs.writeFileSync(root+'index.json',output);
else assert.equal(fs.readFileSync(root+'index.json','utf8'),output,'Run node scripts/build-exam-coverage.mjs --write');
console.log(`Verified coverage: ${coverage.length} texts, ${index.years.length} years; all questions classified, including per-text mixed formats.`);
