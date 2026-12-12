const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.EXAM_TEST_URL || 'http://127.0.0.1:4178/';
(async () => {
  for (const year of [2024,2025,2026]) {
    const data = JSON.parse(fs.readFileSync(`data/public-exams/${year}.json`, 'utf8'));
    assert.equal(data.questions.length, 8);
    assert.equal(data.totalMarks, data.questions.reduce((n,q) => n + q.marks,0));
    assert(data.questions.every(q => q.question && q.answer && q.scoring));
  }
  const data2025 = JSON.parse(fs.readFileSync('data/public-exams/2025.json','utf8'));
  assert(data2025.questions[4].question.includes('頸聯'));
  assert(data2025.questions[4].answer.startsWith('D'));
  const browser = await chromium.launch({headless:true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})});
  try {
    for (const width of [390,1280]) {
      const page = await browser.newPage({viewport:{width,height:900}});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto(base+'#/public-exams');
      await page.locator('.exam-year-card').first().waitFor();
      assert.equal(await page.locator('.exam-year-card').count(),3);
      for (const year of [2026,2025,2024]) {
        await page.goto(base+`#/public-exams/${year}`);
        await page.locator('.exam-question').first().waitFor();
        assert.equal(await page.locator('.exam-question').count(),8);
        assert.equal(await page.locator('.exam-answer[open]').count(),0);
        await page.locator('#exam-toggle-answers').click();
        assert.equal(await page.locator('.exam-answer[open]').count(),8);
        await page.locator('#exam-toggle-answers').click();
        assert.equal(await page.locator('.exam-answer[open]').count(),0);
        await page.locator('.exam-answer summary').first().click();
        assert.equal(await page.locator('.exam-answer[open]').count(),1);
        const select=page.locator('#exam-text-filter');
        await select.selectOption({index:1});
        assert((await page.locator('.exam-question:visible').count())<8);
        await select.selectOption('');
        assert.equal(await page.locator('.exam-question:visible').count(),8);
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      await page.goto(base+'#/public-exams/1999');
      await page.locator('.is-not-found').waitFor();
      await page.goto(base+'#/');
      await page.locator('.chapter-card').first().waitFor();
      assert.equal(await page.locator('.chapter-card').count(),16);
      assert(await page.locator('main a[href="#/public-exams"]').count());
      await page.goto(base+'#/public-exams/2025');
      await page.locator('.exam-question').first().waitFor();
      await page.screenshot({path:`/workspace/scratch/c5a8a3cfabc2/tmp/exams-${width}.png`,fullPage:false});
      assert.deepEqual(errors,[]);
      await page.close();
    }
    console.log('Passed: data, all three years, answer toggles, filters, unknown year, home, mobile overflow, runtime errors.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
