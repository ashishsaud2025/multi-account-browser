const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { createFakeElectron } = require('./helpers/fake-electron');

const fake = createFakeElectron();
const windowsOnly = { skip: process.platform !== 'win32' };
let pointer = { x: -700, y: 300 };
fake.electron.screen.getCursorScreenPoint = () => pointer;
fake.electron.systemPreferences = { getAnimationSettings: () => ({ prefersReducedMotion: Boolean(fake.log.reducedMotion) }) };
test.before(async () => {
  const load = Module._load;
  Module._load = function (request, ...args) { return request === 'electron' ? fake.electron : load.call(this, request, ...args); };
  try { require('../src/main/index.js'); } finally { Module._load = load; }
  await new Promise(setImmediate);
  win().getContentBounds = () => ({ x: -1100, y: 40, width: 1280, height: 860 });
  win().setFullScreen = () => { throw Error('immersive mode must not enter native fullscreen'); };
});

const win = () => fake.log.windows[0];
const menu = (group, label) => fake.log.menus.at(-1).find((m) => m.label === group)?.submenu.find((m) => m.label === label);
const chrome = () => fake.log.views.find((v) => v.opts.webPreferences?.preload?.endsWith('window-chrome.js'));
const site = () => fake.log.views.find((v) => v.opts.webPreferences?.partition);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(predicate, note) {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await pause(12);
  }
  assert.fail(note);
}

test('F11 changes chrome layout without replacing the site or entering native fullscreen', windowsOnly, async () => {
  assert.equal(menu('View', 'Immersive mode')?.accelerator, 'F11');
  const before = site();
  assert.equal(before.webContents.emit('before-input-event', { type: 'keyDown', key: 'F11' }), true);
  assert.deepEqual(site().bounds, { x: 0, y: 0, width: 1280, height: 860 });
  assert.equal(chrome().visible, false);
  pointer = { x: -700, y: 41 }; // a window on a monitor left of the primary display
  await until(() => chrome().bounds.y === 0 && chrome().visible, 'hover reveals title and tabs');
  assert.deepEqual(site().bounds, { x: 0, y: 0, width: 1280, height: 860 });
  assert.equal(site(), before);
  assert.equal(win().isFullScreen(), false);

  await fake.handlers['chrome:menu']({ sender: chrome().webContents }, 'View', 30, 30);
  pointer = { x: -700, y: 450 };
  await pause(320);
  assert.equal(chrome().bounds.y, 0, 'a native popup pins the chrome');
  fake.log.popup.options.callback();
  await until(() => !chrome().visible, 'leaving top controls hides the chrome after the popup closes');
  menu('View', 'Immersive mode').click();
  assert.ok(chrome().visible);
  assert.equal(site().bounds.y, 88);
});

test('lifting reduced motion is optional and blur hides the immersive controls', windowsOnly, async () => {
  fake.log.reducedMotion = true;
  pointer = { x: -700, y: 41 };
  menu('View', 'Immersive mode').click();
  await until(() => chrome().visible, 'the first visible frame lands directly at the open position');
  assert.equal(chrome().bounds.y, 0);
  win().blurred = true;
  win().emit('blur');
  assert.equal(chrome().visible, false);
  win().blurred = false;
  win().emit('focus');
  await until(() => chrome().visible, 'focus resumes edge tracking');
  menu('View', 'Immersive mode').click();
  fake.log.reducedMotion = false;
});
