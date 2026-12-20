// 하루 한 앱 검증 도구 (daily/PLAYBOOK.md 4절).
// 사용법: node daily/tools/check.mjs <url> <출력 폴더>
// 모바일(390x844)·데스크톱(1280x800)·모바일 다크 스크린샷을 남기고,
// 콘솔 오류, 페이지 오류, 실패한 요청, 기본 접근성 항목을 점검한다.
// 문제가 있으면 종료 코드 1.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const [url, out = '/tmp/daily-check'] = process.argv.slice(2);
if (!url) {
  console.error('사용법: node daily/tools/check.mjs <url> <출력 폴더>');
  process.exit(2);
}
mkdirSync(out, { recursive: true });

const runs = [
  { name: 'mobile', viewport: { width: 390, height: 844 }, scheme: 'light', touch: true },
  { name: 'mobile-dark', viewport: { width: 390, height: 844 }, scheme: 'dark', touch: true },
  { name: 'desktop', viewport: { width: 1280, height: 800 }, scheme: 'light', touch: false },
];

const browser = await chromium.launch();
const problems = [];
const shots = [];

for (const run of runs) {
  const ctx = await browser.newContext({
    viewport: run.viewport,
    colorScheme: run.scheme,
    hasTouch: run.touch,
    isMobile: run.touch,
    deviceScaleFactor: 1,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
  });
  const page = await ctx.newPage();
  const tag = (m) => `[${run.name}] ${m}`;
  page.on('console', (m) => { if (m.type() === 'error') problems.push(tag('console: ' + m.text())); });
  page.on('pageerror', (e) => problems.push(tag('pageerror: ' + e.message)));
  page.on('requestfailed', (r) => problems.push(tag(`request failed: ${r.url()} (${r.failure()?.errorText})`)));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(tag(`HTTP ${r.status()}: ${r.url()}`)); });

  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);

  if (run.name === 'mobile') {
    const a11y = await page.evaluate(() => {
      const issues = [];
      if (!document.documentElement.lang) issues.push('html lang 없음');
      if (!document.title.trim()) issues.push('title 없음');
      if (!document.querySelector('meta[name=viewport]')) issues.push('viewport meta 없음');
      document.querySelectorAll('img:not([alt])').forEach((el) => issues.push('alt 없는 img: ' + (el.getAttribute('src') || '').slice(0, 60)));
      document.querySelectorAll('button, a[href], [role=button]').forEach((el) => {
        const name = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').trim();
        const visible = el.getClientRects().length > 0;
        if (visible && !name) issues.push('이름 없는 버튼/링크: ' + el.outerHTML.slice(0, 80));
      });
      document.querySelectorAll('input, select, textarea').forEach((el) => {
        if (el.type === 'hidden') return;
        const labelled = el.labels?.length || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title');
        if (!labelled) issues.push('라벨 없는 입력: ' + el.outerHTML.slice(0, 80));
      });
      const doc = document.scrollingElement;
      if (doc.scrollWidth > window.innerWidth + 1) issues.push(`가로 스크롤 발생 (${doc.scrollWidth}px > ${window.innerWidth}px)`);
      return issues;
    });
    a11y.forEach((m) => problems.push(tag('a11y: ' + m)));
  }

  const file = join(out, `${run.name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  shots.push(file);
  await ctx.close();
}

await browser.close();

console.log('스크린샷:');
shots.forEach((s) => console.log('  ' + s));
if (problems.length) {
  console.log(`\n문제 ${problems.length}개:`);
  [...new Set(problems)].forEach((p) => console.log('  - ' + p));
  process.exit(1);
}
console.log('\n문제 없음');
