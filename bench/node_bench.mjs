import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import puppeteer from 'puppeteer-core';

const BASE = process.argv[2];
if (!BASE) {
  console.error('usage: node node_bench.mjs <base_url>');
  process.exit(2);
}

function findBrowser() {
  if (process.env.BROWSER) return process.env.BROWSER;
  const candidates = [
    '/usr/bin/chromium-headless-shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Could not find Chrome/Chromium; set BROWSER=/path/to/chrome');
}

const executablePath = findBrowser();
const LAUNCH_OPTS = {
  executablePath,
  headless: executablePath.includes('headless-shell') ? 'shell' : true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
};

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

async function time5(fn) {
  await fn(); // warmup
  const xs = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    await fn();
    xs.push(performance.now() - t0);
  }
  return median(xs);
}

async function benchColdLaunch() {
  const xs = [];
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    const b = await puppeteer.launch(LAUNCH_OPTS);
    const p = await b.newPage();
    await p.goto(`${BASE}/empty.html`);
    await b.close();
    xs.push(performance.now() - t0);
  }
  return median(xs);
}

async function main() {
  const cold_launch = await benchColdLaunch();
  const browser = await puppeteer.launch(LAUNCH_OPTS);
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();

  const navigation = await time5(async () => {
    await page.goto(`${BASE}/empty.html`);
    await page.goto(`${BASE}/empty.html#foo`);
    await page.goto(`${BASE}/empty.html#bar`);
    await page.goto(`${BASE}/grid.html`);
    await page.goBack();
    await page.goForward();
    await page.reload();
  });

  const selectors_1001 = await time5(async () => {
    await page.setContent("<!doctype html><html><body><div id='root'>hello</div></body></html>");
    await page.evaluate(() => {
      for (let i = 0; i <= 1000; i++) {
        const s = document.createElement('section');
        s.textContent = String(i);
        document.body.appendChild(s);
      }
    });
    const sum = await page.$$eval('section', ss => ss.reduce((a, s) => a + Number(s.textContent), 0));
    if (sum !== 500500) throw new Error(`bad sum ${sum}`);
    const txt = await page.$eval('#root', (e, s) => e.textContent + s, '!');
    if (txt !== 'hello!') throw new Error(`bad txt ${txt}`);
    const xp = await page.$$('xpath/html/body/div');
    if (xp.length !== 1) throw new Error('bad xpath');
    for (const h of xp) await h.dispose();
  });

  const cookies_ctx = await time5(async () => {
    const c = await browser.createBrowserContext();
    const p = await c.newPage();
    await p.goto(`${BASE}/empty.html`);
    await p.setCookie(
      { name: 'c1', value: 'v1' },
      { name: 'c2', value: 'v2' },
      { url: 'https://foo.com', name: 'doggo', value: 'woofs' },
      { url: 'https://baz.com', name: 'birdo', value: 'tweets' },
    );
    const cks = await p.cookies();
    if (cks.length !== 2) throw new Error(`bad cookies ${cks.length}`);
    await p.deleteCookie(...cks);
    const two = await p.cookies('https://foo.com', 'https://baz.com');
    if (two.length !== 2) throw new Error(`bad url cookies ${two.length}`);
    await c.close();
  });

  const frames_nested = await time5(async () => {
    await page.goto(`${BASE}/frames/nested-frames.html`);
    const fs = page.frames();
    if (fs.length !== 5) throw new Error(`bad frames ${fs.length}`);
    const u = await fs.find(f => f.name() === 'uno').evaluate(() => window.name);
    const d = await fs.find(f => f.name() === 'dos').evaluate(() => window.name);
    if (u !== 'uno' || d !== 'dos') throw new Error(`bad names ${u},${d}`);
  });

  const emulation = await time5(async () => {
    await page.setUserAgent('NodeBench/1.0');
    await page.emulateTimezone('America/Jamaica');
    await page.emulateMediaType('print');
    await page.emulateMediaFeatures([
      { name: 'prefers-color-scheme', value: 'dark' },
      { name: 'prefers-reduced-motion', value: 'reduce' },
    ]);
    await page.emulateMediaType(undefined);
    for (const dpr of [1, 2, 3]) {
      await page.setViewport({ width: 800, height: 600, deviceScaleFactor: dpr });
      await page.goto(`${BASE}/resolution.html`);
      const fs = await page.evaluate(() => parseInt(getComputedStyle(document.querySelector('p')).fontSize, 10));
      if (fs !== dpr) throw new Error(`bad dpr ${fs}`);
    }
  });

  const input_kbd_mouse = await time5(async () => {
    await page.goto(`${BASE}/input/textarea.html`);
    const text200 = 'Hello world from Blood Puppeteer! Hello world from Blood Puppeteer! Hello world from Blood Puppeteer! Hello world from Blood Puppeteer! Hello world from Blood Puppeteer! 012345678901234567890123456789';
    await page.type('textarea', text200);
    for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowLeft');
    await page.keyboard.down('Shift');
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowLeft');
    await page.keyboard.up('Shift');
    await page.keyboard.press('Backspace');
    await page.click('textarea', { count: 3 });

    await page.goto(`${BASE}/input/wheel.html`);
    const wdiv = await page.$('div');
    const wb = await wdiv.boundingBox();
    await page.mouse.move(wb.x + wb.width / 2, wb.y + wb.height / 2);
    await page.mouse.wheel({ deltaY: -100 });
    await wdiv.dispose();
  });

  const screenshots = await time5(async () => {
    await page.setViewport({ width: 500, height: 500, deviceScaleFactor: 1 });
    await page.goto(`${BASE}/grid.html`);
    const s1 = await page.screenshot({ encoding: 'base64', optimizeForSpeed: true });
    const s2 = await page.screenshot({ encoding: 'base64', optimizeForSpeed: true, clip: { x: 50, y: 100, width: 150, height: 100 } });
    const s3 = await page.screenshot({ encoding: 'base64', optimizeForSpeed: true, clip: { x: 0, y: 0, width: 11, height: 11 } });
    const s4 = await page.screenshot({ encoding: 'base64', optimizeForSpeed: true, fullPage: true });
    const box = await page.$('.box:nth-of-type(3)');
    const s5 = await box.screenshot({ encoding: 'base64', optimizeForSpeed: true });
    await box.dispose();
    if (!s1 || !s2 || !s3 || !s4 || !s5) throw new Error('empty screenshot');
  });

  const dialogs = await time5(async () => {
    const acceptHandler = d => d.accept('answer!');
    page.on('dialog', acceptHandler);
    await page.evaluate(() => alert('yo'));
    const a = await page.evaluate(() => prompt('q?', 'yes.'));
    if (a !== 'answer!') throw new Error(`bad prompt ${a}`);
    page.off('dialog', acceptHandler);

    const dismissHandler = d => d.dismiss();
    page.on('dialog', dismissHandler);
    const d = await page.evaluate(() => prompt('q?'));
    if (d !== null) throw new Error('expected null');
    page.off('dialog', dismissHandler);
  });

  const interception = await time5(async () => {
    await page.setRequestInterception(true);
    const h1 = req => req.continue({ headers: { ...req.headers(), foo: 'bar' } });
    page.on('request', h1);
    await page.goto(`${BASE}/one-style.html`);
    page.off('request', h1);

    const h2 = req => {
      if (req.url().endsWith('/empty.html')) {
        req.respond({ status: 200, contentType: 'text/html', body: '<h1>Intercepted!</h1>' });
      } else {
        req.continue();
      }
    };
    page.on('request', h2);
    await page.goto(`${BASE}/empty.html`);
    page.off('request', h2);
    await page.setRequestInterception(false);
  });

  const pdf_print = await time5(async () => {
    await page.goto(`${BASE}/pdf.html`);
    const bytes = await page.pdf();
    if (bytes.length < 100 || bytes[0] !== 0x25) throw new Error('bad pdf');
  });

  const select_inject = await time5(async () => {
    await page.goto(`${BASE}/input/select.html`);
    const s1 = await page.select('select', 'blue');
    await page.evaluate(() => globalThis.makeMultiple());
    const s2 = await page.select('select', 'blue', 'green', 'red');
    if (s1.length !== 1 || s2.length !== 3) throw new Error('bad select');
    const h1 = await page.addScriptTag({ url: '/injectedfile.js' });
    const h2 = await page.addStyleTag({ url: '/injectedstyle.css' });
    await h1.dispose();
    await h2.dispose();
  });

  const jshandle_ops = await time5(async () => {
    await page.goto(`${BASE}/input/button.html`);
    const h = await page.evaluateHandle(() => ({ one: 1, two: 2, three: 3 }));
    const two = await h.getProperty('two');
    const v = await two.jsonValue();
    const props = await h.getProperties();
    if (v !== 2 || props.size !== 3) throw new Error('bad jshandle');
    await two.dispose();
    await h.dispose();

    const btn = await page.$('button');
    await btn.boundingBox();
    const vis = await btn.isVisible();
    await btn.hover();
    await btn.click();
    await btn.dispose();
    if (!vis) throw new Error('btn not visible');
  });

  const expose_fn_20 = await time5(async () => {
    await page.goto(`${BASE}/empty.html`);
    await page.exposeFunction('benchCompute', (a, b) => a * b);
    const total = await page.evaluate(async () => {
      let s = 0;
      for (let i = 1; i <= 20; i++) s += await window.benchCompute(i, i + 1);
      return s;
    });
    await page.removeExposedFunction('benchCompute');
    if (total !== 3080) throw new Error(`bad expose sum ${total}`);
  });

  const worker_oopif = await time5(async () => {
    const ready = new Promise(resolve => {
      const onMsg = m => {
        if (m.text().includes('workerFunction')) {
          page.off('console', onMsg);
          resolve();
        }
      };
      page.on('console', onMsg);
    });
    await page.goto(`${BASE}/worker/worker.html`);
    await ready;
    const ws = page.workers();
    const wr = await ws[0].evaluate(() => globalThis.workerFunction());
    if (wr !== 'worker function result') throw new Error(`bad worker ${wr}`);

    await page.goto(`${BASE}/empty.html`);
    const cross = BASE.replace('localhost', '127.0.0.1');
    await page.evaluate(url => new Promise(res => {
      const f = document.createElement('iframe');
      f.src = url;
      f.onload = () => res(true);
      document.body.appendChild(f);
    }), `${cross}/empty.html`);
    const child = page.frames().find(f => f.url() === `${cross}/empty.html`);
    const href = await child.evaluate(() => location.href);
    if (href !== `${cross}/empty.html`) throw new Error(`bad oopif ${href}`);
  });

  const locator_actions = await time5(async () => {
    await page.setViewport({ width: 500, height: 500, deviceScaleFactor: 1 });
    await page.setContent("<button onclick=\"this.innerText='clicked'\">test</button><input id='name' value='old'/><select id='sel'><option value='a'>A</option><option value='b'>B</option></select><div id='host'></div><script>(()=>{const s=document.getElementById('host').attachShadow({mode:'open'});s.innerHTML='<button onclick=\"this.innerText=\\'shadow\\'\">go</button>';})();</script>");
    await page.locator('::-p-text(test), ::-p-xpath(/button)').click();
    await page.locator('#name').fill('hello world');
    await page.locator('#sel').fill('b');
    await page.locator('#host >>> button').click();
    const v = await page.$eval('#name', el => el.value);
    if (v !== 'hello world') throw new Error('bad locator fill');
  });

  const a11y_snapshot = await time5(async () => {
    await page.goto(`${BASE}/a11y/landmarks.html`);
    const s1 = await page.accessibility.snapshot({ interestingOnly: true });
    const s2 = await page.accessibility.snapshot({ interestingOnly: false });
    if (!s1 || s1.role !== 'RootWebArea' || !s2 || s2.role !== 'RootWebArea') throw new Error('bad a11y');
  });

  const js_css_coverage = await time5(async () => {
    await page.coverage.startJSCoverage();
    await page.goto(`${BASE}/jscoverage/simple.html`);
    const jsc = await page.coverage.stopJSCoverage();
    if (jsc.length !== 1 || jsc[0].ranges.length !== 2) throw new Error('bad js cov');

    await page.coverage.startCSSCoverage();
    await page.goto(`${BASE}/csscoverage/simple.html`);
    const cssc = await page.coverage.stopCSSCoverage();
    if (cssc.length !== 1 || cssc[0].ranges.length !== 1) throw new Error('bad css cov');
  });

  const tracing_grid = await time5(async () => {
    await page.tracing.start();
    await page.goto(`${BASE}/grid.html`);
    const trace = await page.tracing.stop();
    if (!trace || trace.length < 100) throw new Error('bad trace');
  });

  const touch_drag = await time5(async () => {
    await page.goto(`${BASE}/input/touchscreen.html`);
    await page.tap('button');
    await page.goto(`${BASE}/input/drag-and-drop.html`);
    if (!page.isDragInterceptionEnabled()) {
      await page.setDragInterception(true);
    }
    const d = await page.$('#drag');
    const z = await page.$('#drop');
    await d.dragAndDrop(z);
    const st = await page.$eval('#drag-state', el => parseInt(el.innerHTML, 10));
    await d.dispose();
    await z.dispose();
    if (st !== 12334) throw new Error(`bad drag state ${st}`);
  });

  const cdpsession_ops = await time5(async () => {
    const s = await page.createCDPSession();
    await s.send('Runtime.enable');
    for (let i = 0; i < 5; i++) {
      await s.send('Runtime.evaluate', { expression: `1 + ${i}` });
    }
    await s.detach();
  });

  const metrics_newdoc = await time5(async () => {
    const { identifier } = await page.evaluateOnNewDocument('window.__b5 = 99;');
    await page.goto(`${BASE}/empty.html`);
    const m = await page.metrics();
    await page.evaluate(() => { window.__C5 = class {}; window.__i5 = new window.__C5(); });
    const proto = await page.evaluateHandle(() => window.__C5.prototype);
    const objs = await page.queryObjects(proto);
    await objs.dispose();
    await proto.dispose();
    await page.removeScriptToEvaluateOnNewDocument(identifier);
    if (Object.keys(m).length < 15) throw new Error('bad metrics');
  });

  const emulation_ext = await time5(async () => {
    await page.emulateNetworkConditions(puppeteer.PredefinedNetworkConditions['Fast 3G']);
    await page.emulateNetworkConditions(puppeteer.PredefinedNetworkConditions['Slow 3G']);
    await page.emulateNetworkConditions(null);
    await page.emulateCPUThrottling(4);
    await page.emulateCPUThrottling(null);
    await page.emulateVisionDeficiency('achromatopsia');
    await page.emulateVisionDeficiency('none');
    await page.emulateFocusedPage(true);
    await page.emulateFocusedPage(false);
  });

  const wait_net_frame = await time5(async () => {
    await page.setExtraHTTPHeaders({ 'x-bench': 'wave5' });
    await page.goto(`${BASE}/empty.html`);
    const reqP = page.waitForRequest(r => r.url().includes('/digits/2.png'));
    const respP = page.waitForResponse(r => r.url().includes('/digits/2.png'));
    const frP = page.waitForFrame(f => f.url().includes('/grid.html'));
    await page.evaluate(() => {
      fetch('/digits/2.png');
      const f = document.createElement('iframe');
      f.src = '/grid.html';
      document.body.appendChild(f);
    });
    const [req, resp, fr] = await Promise.all([reqP, respP, frP]);
    await page.setExtraHTTPHeaders({});
    if (!req.url().endsWith('/digits/2.png') || resp.status() !== 200 || !fr.url().endsWith('/grid.html')) {
      throw new Error('bad wait_net_frame');
    }
  });

  const aria_selectors = await time5(async () => {
    await page.setContent("<button id='b1'>Submit</button><button id='b2'>Cancel</button><a href='#x' id='lnk'>Cancel</a>");
    const h1 = await page.$('aria/Submit');
    const h2 = await page.$('aria/Cancel[role="button"]');
    const h3 = await page.$('aria/Cancel[role="link"]');
    const all = await page.$$('aria/[role="button"]');
    await h1.dispose();
    await h2.dispose();
    await h3.dispose();
    for (const h of all) await h.dispose();
    if (all.length !== 2) throw new Error('bad aria count');
  });

  const bfcache_expose = await time5(async () => {
    await page.exposeFunction('bfPing', s => `ok:${s}`);
    await page.goto(`${BASE}/cached/bfcache/index.html`);
    await page.evaluate(() => window.bfPing('1'));
    await Promise.all([page.waitForNavigation(), page.locator('a').click()]);
    await Promise.all([page.waitForNavigation(), page.goBack()]);
    const r = await page.evaluate(() => window.bfPing('2'));
    await page.removeExposedFunction('bfPing');
    if (r !== 'ok:2') throw new Error(`bad bfcache ping ${r}`);
  });

  const heap_snapshot = await time5(async () => {
    await page.goto(`${BASE}/empty.html`);
    const outP = '/tmp/node-bench-heap.heapsnapshot';
    await page.captureHeapSnapshot({ path: outP });
    const st = fs.statSync(outP);
    fs.unlinkSync(outP);
    if (st.size < 1000) throw new Error('bad heap snapshot');
  });

  await ctx.close();
  await browser.close();

  console.log(JSON.stringify({
    cold_launch,
    navigation,
    selectors_1001,
    cookies_ctx,
    frames_nested,
    emulation,
    input_kbd_mouse,
    screenshots,
    dialogs,
    interception,
    pdf_print,
    select_inject,
    jshandle_ops,
    expose_fn_20,
    worker_oopif,
    locator_actions,
    a11y_snapshot,
    js_css_coverage,
    tracing_grid,
    touch_drag,
    cdpsession_ops,
    metrics_newdoc,
    emulation_ext,
    wait_net_frame,
    aria_selectors,
    bfcache_expose,
    heap_snapshot,
  }));
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
