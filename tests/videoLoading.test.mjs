import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = await readFile(new URL('../src/components/ScrollVideo.tsx', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
});

function mount(disabled = false) {
  const effects = [], listeners = new Map();
  let loads = 0, plays = 0, pauses = 0;
  const video = {
    readyState: 0, currentTime: 0, duration: NaN,
    setAttribute() {}, pause() { pauses++; },
    load() { loads++; },
    play() { plays++; return Promise.reject(new Error('not ready')); },
    addEventListener() {}, removeEventListener() {},
  };
  const jsx = (type, props) => {
    if (type === 'video') props.ref.current = video;
    return { type, props };
  };
  const module = { exports: {} };
  const context = {
    exports: module.exports,
    require(name) {
      if (name === 'react') return {
        useRef: current => ({ current }),
        useState: value => [value, () => {}],
        useEffect: fn => effects.push(fn),
      };
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
      if (name === 'gsap') return { gsap: { registerPlugin() {} } };
      if (name === 'gsap/ScrollTrigger') return { ScrollTrigger: {} };
      if (name.endsWith('videoScrub')) return { SEEK_EPSILON: 1/120 };
      throw new Error(name);
    },
    window: {
      addEventListener(name, fn) { listeners.set(name, fn); },
      removeEventListener(name) { listeners.delete(name); },
      requestAnimationFrame() { return 1; }, cancelAnimationFrame() {},
    },
    document: { addEventListener() {}, removeEventListener() {} },
    HTMLMediaElement: { HAVE_METADATA: 1, HAVE_CURRENT_DATA: 2 },
    console,
  };
  vm.runInNewContext(outputText, context);
  const tree = module.exports.ScrollVideo({
    disabled, posterSrc: '/poster.webp', preload: 'auto',
    scrollAreaRef: { current: {} }, videoSrc: '/original.mp4',
    resetSignal: 0, onProgressChange() {},
  });
  const cleanups = effects.map(fn => fn()).filter(Boolean);
  return { tree, listeners, video, counts: () => ({ loads, plays, pauses }), cleanup: () => cleanups.forEach(fn => fn()) };
}

test('mount does not restart the browser media request', () => {
  const app = mount();
  assert.equal(app.counts().loads, 0);
  app.cleanup();
});
test('early gestures and scroll preserve Safari priming without reloading video', async () => {
  const app = mount();
  assert.equal(app.listeners.has('scroll'), true);
  app.listeners.get('pointerdown')();
  await Promise.resolve(); await Promise.resolve();
  app.listeners.get('touchstart')();
  app.listeners.get('scroll')();
  assert.equal(app.counts().loads, 0);
  assert.ok(app.counts().plays > 0);
  app.cleanup();
});
test('reduced motion never assigns a video source or installs video gesture listeners', () => {
  const app = mount(true);
  const video = app.tree.props.children[0];
  assert.equal(video.props.src, undefined);
  assert.equal(video.props.preload, 'none');
  assert.equal(app.listeners.size, 0);
});
test('existing video and poster are preserved, and first poster gets high priority', () => {
  const app = mount();
  const [video, poster] = app.tree.props.children;
  assert.equal(video.props.src, '/original.mp4');
  assert.equal(poster.props.src, '/poster.webp');
  assert.equal(poster.props.fetchPriority, 'high');
  app.cleanup();
});

test('cleanup pauses media even when gesture playback is still pending', () => {
  const app = mount();
  app.video.play = () => new Promise(() => {});
  app.listeners.get('pointerdown')();
  app.cleanup();
  assert.equal(app.counts().pauses, 1);
});
