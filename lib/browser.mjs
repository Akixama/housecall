// Drives the installed Chrome or Edge over its own debugging protocol. No packages needed.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir, constants, setPriority } from 'node:os';
import { join } from 'node:path';
import { fence } from './fence.mjs';
import { ACTIVE, AT, CHOOSE, LOOK, POINT, TAME } from './look.mjs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PLACES = [process.env.CROWD_CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);

export const SCREENS = {
  phone: { width: 390, height: 760, mobile: true },
  computer: { width: 1200, height: 800, mobile: false },
};

// name: [key code, text it types]
export const KEYS = { Enter: [13, '\r'], Space: [32, ' '], Escape: [27], Tab: [9], Backspace: [8], Delete: [46],
  ArrowUp: [38], ArrowDown: [40], ArrowLeft: [37], ArrowRight: [39], PageUp: [33], PageDown: [34], Home: [36], End: [35] };

// Five browsers and five Claudes are heavy, so whatever the person is using goes first.
export function polite(proc) { if (proc.pid) setPriority(proc.pid, constants.priority.PRIORITY_BELOW_NORMAL); }

export class Browser {
  // fenced keeps it to public websites. Used when strangers pick the link.
  static async launch(fenced = false) {
    const exe = PLACES.find(existsSync);
    if (!exe) throw new Error('Chrome or Edge was not found on this computer');
    const b = new Browser();
    if (fenced) b.fence = await fence();
    b.dir = await mkdtemp(join(tmpdir(), 'crowd-chrome-'));
    b.proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${b.dir}`,
      '--no-first-run', '--no-default-browser-check', '--mute-audio', '--hide-scrollbars',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      ...(b.fence ? [`--proxy-server=http://127.0.0.1:${b.fence.port}`, '--proxy-bypass-list=<-loopback>', '--webrtc-ip-handling-policy=disable_non_proxied_udp'] : []),
      '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: 'ignore', windowsHide: true });
    polite(b.proc);
    // Wait for Chrome to write its debug port. 30s, not 10: on a loaded machine (other browsers,
    // other runs) Chrome can take a while to boot, and a tight deadline fails a launch that would
    // have worked a second later.
    let info;
    for (let i = 0; i < 300 && !info; i++) {
      await sleep(100);
      info = await readFile(join(b.dir, 'DevToolsActivePort'), 'utf8').catch((e) => {
        if (e.code === 'ENOENT' || e.code === 'EBUSY') return null;
        throw e;
      });
    }
    if (!info) { b.proc.kill(); b.fence?.close(); throw new Error('Chrome did not start within 30 seconds'); }
    const [port, path] = info.trim().split('\n');
    b.next = 1; b.pending = new Map(); b.listeners = new Map();
    b.ws = new WebSocket(`ws://127.0.0.1:${port}${path.trim()}`);
    await new Promise((res, rej) => { b.ws.onopen = res; b.ws.onerror = () => rej(new Error('Could not talk to Chrome')); });
    b.ws.onmessage = (m) => b.read(JSON.parse(m.data));
    b.ws.onclose = () => { for (const p of b.pending.values()) p.reject(new Error('Chrome closed')); b.pending.clear(); };
    b.version = (await b.send('Browser.getVersion')).product.split('/')[1];
    await b.send('Browser.setDownloadBehavior', { behavior: 'deny' });
    return b;
  }

  read(msg) {
    if (msg.id) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) p?.reject(new Error(`${p.method}: ${msg.error.message}`)); else p?.resolve(msg.result);
    } else this.listeners.get(`${msg.sessionId}:${msg.method}`)?.(msg.params);
  }

  send(method, params = {}, sessionId) {
    if (this.ws.readyState !== 1) return Promise.reject(new Error('Chrome closed'));
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  // mine(url) says whether forms on that page may go through for real.
  async tab(device, mine, onFrame) {
    const { browserContextId } = await this.send('Target.createBrowserContext');
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
    const t = new Tab(this, sessionId, SCREENS[device], mine);
    await t.setup(onFrame);
    return t;
  }

  async close() {
    const gone = new Promise((r) => this.proc.once('exit', r));
    await this.send('Browser.close').catch((e) => { if (e.message !== 'Chrome closed') throw e; });
    await Promise.race([gone, sleep(4000).then(() => this.proc.kill())]);
    this.fence?.close();
    await rm(this.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
      .catch((e) => console.warn(`Left a temporary folder behind: ${this.dir} (${e.code})`));
  }
}

class Tab {
  constructor(browser, sid, screen, mine) { Object.assign(this, { b: browser, sid, screen, mine, held: 0, reel: [], here: '', file: null, note: null }); }
  send(m, p) { return this.b.send(m, p, this.sid); }
  on(event, fn) { this.b.listeners.set(`${this.sid}:${event}`, fn); }

  async setup(onFrame) {
    const { width, height, mobile } = this.screen;
    this.on('Page.javascriptDialogOpening', () => this.quiet('Page.handleJavaScriptDialog', { accept: false }));
    this.on('Page.frameNavigated', (p) => { if (!p.frame.parentId) this.here = p.frame.url; });
    this.on('Fetch.requestPaused', (p) => {
      // Second lock behind the submit hold: nothing carrying the pretend email leaves the browser.
      const body = `${p.request.postData ?? ''} ${p.request.url}`;
      const leak = !this.mine(this.here) && /crowd(\.|%2e)example/i.test(body);
      if (leak) this.held++;
      this.quiet(leak ? 'Fetch.failRequest' : 'Fetch.continueRequest',
        leak ? { requestId: p.requestId, errorReason: 'BlockedByClient' } : { requestId: p.requestId });
    });
    this.on('Page.screencastFrame', (p) => {
      onFrame(p.data);
      this.reel.push(p.data);
      if (this.reel.length > 60) this.reel.shift();
      setTimeout(() => this.quiet('Page.screencastFrameAck', { sessionId: p.sessionId }), 140);
    });
    this.on('Page.fileChooserOpened', (p) => {
      if (!this.mine(this.here) || !this.file) { this.note = 'It asked for a file, and you have none to give.'; return; }
      this.note = 'It asked for a file, so you gave it a picture.';
      this.quiet('DOM.setFileInputFiles', { files: [this.file], backendNodeId: p.backendNodeId });
    });
    await this.send('Page.enable');
    await this.send('Page.setInterceptFileChooserDialog', { enabled: true });
    await this.send('Runtime.enable');
    await this.send('Fetch.enable', { patterns: ['Document', 'XHR', 'Fetch', 'Ping'].map((resourceType) => ({ urlPattern: '*', resourceType })) });
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, mobile, deviceScaleFactor: 1 });
    if (mobile) {
      await this.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await this.send('Emulation.setUserAgentOverride', {
        userAgent: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${this.b.version.split('.')[0]}.0.0.0 Mobile Safari/537.36 CrowdVisitor/0.1`,
        userAgentMetadata: { platform: 'Android', platformVersion: '10', architecture: '', model: '', mobile: true },
      });
    }
    await this.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await this.send('Page.addScriptToEvaluateOnNewDocument', { source: TAME });
    await this.send('Page.startScreencast', { format: 'jpeg', quality: 55, maxWidth: width, maxHeight: height });
  }

  // For fire-and-forget replies to Chrome, which can race with the page or browser going away.
  quiet(m, p) { this.send(m, p).catch((e) => { if (process.env.HOUSECALL_DEBUG) console.warn(e.message); }); }

  async run(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }

  async open(url) {
    const r = await this.send('Page.navigate', { url });
    if (r.errorText) throw new Error(`The site did not open (${r.errorText})`);
    await this.settle();
  }

  // Waits until the page is loaded and has stopped changing, for 8 seconds at most.
  async settle() {
    const end = Date.now() + 8000;
    let last = null;
    await sleep(350);
    while (Date.now() < end) {
      let now = null;
      try { now = await this.run(`document.readyState + location.href + document.body?.innerText.length`); }
      catch (e) { if (e.message === 'Chrome closed') throw e; } // the page is mid-navigation, so look again
      if (now?.startsWith('complete') && now === last) return;
      last = now;
      await sleep(400);
    }
  }

  async look() {
    let page;
    for (let i = 0; !page; i++) {
      try { page = await this.run(LOOK); } catch (e) { if (i === 3) throw e; await sleep(600); }
    }
    const { data } = await this.send('Page.captureScreenshot', { format: 'jpeg', quality: 60 });
    // Up to two pictures of what moved since the last look, so they notice animation
    const r = this.reel.splice(0).slice(0, -1);
    const reel = r.length < 2 ? r : [r[Math.floor(r.length / 3)], r[Math.floor(r.length * 2 / 3)]];
    return { ...page, shot: data, reel };
  }

  point(n) { return this.run(`(${POINT})(${Number(n)})`); }

  at(x, y) { return this.run(`(${AT})(${Number(x)}, ${Number(y)})`); }
  wouldSend() { return this.run(`(${ACTIVE})()`); }
  mouse(type, x, y, more) { return this.send('Input.dispatchMouseEvent', { type, x, y, ...more }); }

  async click({ x, y }, times = 1) {
    await this.mouse('mouseMoved', x, y);
    for (let clickCount = 1; clickCount <= times; clickCount++) {
      await this.mouse('mousePressed', x, y, { button: 'left', clickCount });
      await this.mouse('mouseReleased', x, y, { button: 'left', clickCount });
    }
    await this.settle();
  }

  async type(at, text) {
    await this.click(at);
    await this.run(`(() => { let e = document.activeElement; while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement; if (e && 'select' in e) e.select(); })()`);
    await this.send('Input.insertText', { text: String(text).slice(0, 2000) });
    await sleep(500);
  }

  async press(name) {
    const [windowsVirtualKeyCode, text] = KEYS[name];
    const key = { key: name === 'Space' ? ' ' : name, code: name, windowsVirtualKeyCode };
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', text, ...key });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    await this.settle();
  }

  async choose(n, label) {
    const ok = await this.run(`(${CHOOSE})(${Number(n)}, ${JSON.stringify(label)})`);
    await this.settle();
    return ok;
  }

  async hover({ x, y }) {
    await this.mouse('mouseMoved', x, y);
    await sleep(800);
  }

  async drag(a, b) {
    const steps = Array.from({ length: 12 }, (_, i) => ({ x: a.x + (b.x - a.x) * (i + 1) / 12, y: a.y + (b.y - a.y) * (i + 1) / 12 }));
    if (this.screen.mobile) {
      const touch = (type, ...touchPoints) => this.send('Input.dispatchTouchEvent', { type, touchPoints });
      await touch('touchStart', { x: a.x, y: a.y });
      for (const p of steps) { await touch('touchMove', p); await sleep(20); }
      await touch('touchEnd');
    } else {
      await this.mouse('mouseMoved', a.x, a.y);
      await this.mouse('mousePressed', a.x, a.y, { button: 'left', clickCount: 1 });
      for (const p of steps) { await this.mouse('mouseMoved', p.x, p.y, { button: 'left', buttons: 1 }); await sleep(20); }
      await this.mouse('mouseReleased', b.x, b.y, { button: 'left', clickCount: 1 });
    }
    await this.settle();
  }

  async scroll(dir, at) {
    const { width, height } = this.screen;
    await this.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at?.x ?? width / 2, y: at?.y ?? height / 2, deltaX: 0, deltaY: dir * height * 0.8 });
    await sleep(900);
  }

  async travel(by) {
    const { currentIndex, entries } = await this.send('Page.getNavigationHistory');
    const next = currentIndex + by;
    // Entry 0 is the blank page the tab started on.
    if (next < 1 || !entries[next]) return false;
    await this.send('Page.navigateToHistoryEntry', { entryId: entries[next].id });
    await this.settle();
    return true;
  }
}
