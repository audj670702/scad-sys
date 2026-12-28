import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const script = fs.readFileSync(new URL('../pwa/instalacion/install.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../pwa/instalacion/install.css', import.meta.url), 'utf8');
function events(object = {}) {
  const listeners = new Map();
  return Object.assign(object, {
    addEventListener(type, listener) {
      const list = listeners.get(type) || [];
      list.push(listener);
      listeners.set(type, list);
    },
    emit(type, data = {}) {
      return Promise.all((listeners.get(type) || []).map(fn => fn(data)));
    }
  });
}
function element(tag) {
  return events({
    tag, children: [], attributes: {}, hidden: false, disabled: false, open: false,
    append(...args) { this.children.push(...args); },
    setAttribute(name, value) { this.attributes[name] = value; },
    showModal() { this.open = true; },
    close() { this.open = false; return this.emit('close'); },
    pause() { this.paused = true; }
  });
}
function environment({ ios = false, standalone = false, storage = new Map() } = {}) {
  const display = events({ matches: standalone });
  const body = element('body');
  const target = element('div');
  const window = events({
    document: { createElement: element, body },
    navigator: { userAgent: ios ? 'iPhone' : 'Android', platform: '', maxTouchPoints: 1 },
    matchMedia: () => display,
    localStorage: {
      getItem: key => storage.get(key) || null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key)
    }
  });
  vm.runInNewContext(script, { window });
  const mount = (context = 'HUB') => {
    const controller = window.SCAD_PWA_INSTALL.mount({ target, app: 'TVD', context, name: 'TV Digital' });
    return { controller, button: target.children[0], indicator: target.children[1], message: target.children[2] };
  };
  return { window, mount, display, storage, body };
}
function promptEvent(choice = 'accepted') {
  return {
    prevented: false, calls: 0,
    preventDefault() { this.prevented = true; },
    prompt() { this.calls++; return Promise.resolve(); },
    userChoice: Promise.resolve({ outcome: choice })
  };
}

test('captura temprana y Android: un toque ejecuta prompt nativo inmediatamente', async () => {
  const e = environment();
  const event = promptEvent();
  await e.window.emit('beforeinstallprompt', event);
  assert.equal(event.prevented, true);
  const { controller, button, indicator } = e.mount();
  assert.equal(controller.state(), 'ready');
  const click = button.emit('click');
  assert.equal(event.calls, 1);
  assert.equal(button.disabled, false);
  assert.equal(button.attributes['aria-disabled'], 'true');
  await click;
  assert.equal(controller.state(), 'unavailable');
  assert.equal(indicator.hidden, true);
  assert.equal(e.storage.size, 0);
  assert.equal(e.body.children.length, 0);
  await e.window.emit('appinstalled');
  assert.equal(controller.state(), 'installed');
  assert.equal(button.hidden, true);
  assert.equal(indicator.hidden, false);
  assert.equal(indicator.children[1].textContent, 'App instalada');
  assert.equal(e.storage.get('scad.pwa.instalada.TVD.HUB'), '1');
});
test('Android sin evento: control inhabilitado, sin modal ni instrucciones', async () => {
  const e = environment();
  const { controller, button, indicator } = e.mount();
  assert.equal(controller.state(), 'unavailable');
  assert.equal(button.disabled, true);
  assert.equal(indicator.hidden, true);
  await button.emit('click');
  assert.equal(e.body.children.length, 0);
});
test('cancelación y rechazo de prompt no se registran como instalación', async () => {
  const e = environment();
  const { controller, button, message } = e.mount();
  await e.window.emit('beforeinstallprompt', promptEvent('dismissed'));
  await button.emit('click');
  assert.equal(controller.state(), 'unavailable');
  assert.equal(e.storage.size, 0);
  const rejected = promptEvent();
  rejected.prompt = () => Promise.reject(Error('no disponible'));
  await e.window.emit('beforeinstallprompt', rejected);
  await button.emit('click');
  assert.equal(controller.state(), 'unavailable');
  assert.equal(e.body.children.length, 0);
  assert.equal(e.storage.size, 0);
  assert.match(message.textContent, /No se abrió la instalación/);
  assert.equal(message.hidden, false);
});
test('iPhone: abre tutorial común y no declara instalada al cerrar', async () => {
  const e = environment({ ios: true });
  const { controller, button } = e.mount();
  assert.equal(controller.state(), 'ready');
  await button.emit('click');
  const dialog = e.body.children[0];
  const video = dialog.children[1];
  assert.equal(dialog.open, true);
  assert.equal(video.src, 'https://app.scad.mx/tutorial-ios/iphone-install.mp4');
  assert.equal(video.controls, true);
  await dialog.children[3].emit('click');
  assert.equal(dialog.open, false);
  assert.equal(video.paused, true);
  assert.equal(controller.state(), 'ready');
  assert.equal(e.storage.size, 0);
});
test('instalada: referencia local por identidad; nuevo evento reactiva instalación', async () => {
  const storage = new Map();
  const installed = environment({ standalone: true, storage });
  const a = installed.mount('EO017');
  assert.equal(a.controller.state(), 'installed');
  assert.equal(a.indicator.hidden, false);
  const fresh = environment({ storage });
  const b = fresh.mount('EO017');
  assert.equal(b.controller.state(), 'installed');
  await fresh.window.emit('beforeinstallprompt', promptEvent());
  assert.equal(b.controller.state(), 'ready');
  assert.equal(storage.size, 0);
  storage.set('scad.pwa.instalada.TVD.EO017', '1');
  const other = environment({ storage });
  assert.notEqual(other.mount('EO018').controller.state(), 'installed');
});
test('estilo: controles discretos, estado no interactivo y mínimo táctil', () => {
  assert.match(css, /min-height:\s*44px/);
  assert.match(css, /:disabled/);
  assert.match(css, /\[hidden\]/);
  assert.doesNotMatch(css, /animation:/);
});

test('API nativa moderna: ejecución inmediata sin deshabilitar el control antes de solicitar', async () => {
  const e = environment();
  let calls = 0, button;
  e.window.navigator.install = () => {
    calls++;
    assert.equal(button.disabled, false);
    assert.equal(button.attributes['aria-busy'], 'false');
    return Promise.resolve();
  };
  const mounted = e.mount(); button = mounted.button;
  assert.equal(mounted.controller.state(), 'ready');
  await button.emit('click');
  assert.equal(calls, 1);
  assert.equal(mounted.controller.state(), 'ready');
  assert.match(mounted.message.textContent, /sin confirmación/);
  assert.equal(e.storage.size, 0);
});
test('API moderna tiene prioridad y conserva beforeinstallprompt para nuevo toque si falla', async () => {
  const e = environment(), event = promptEvent();
  await e.window.emit('beforeinstallprompt', event);
  let directCalls = 0;
  e.window.navigator.install = () => {
    directCalls++;
    return Promise.reject(Object.assign(Error('No activation'), {name:'NotAllowedError'}));
  };
  const {button,controller,message} = e.mount();
  await button.emit('click');
  assert.equal(directCalls, 1); assert.equal(event.calls, 0);
  assert.equal(controller.state(), 'ready');
  assert.match(message.textContent, /NotAllowedError/);
  await button.emit('click');
  assert.equal(event.calls, 1); assert.equal(directCalls, 1);
  assert.equal(e.storage.size, 0);
});
test('respuesta exitosa verificable de API nativa se refleja como instalada', async () => {
  const e = environment();
  e.window.navigator.install = () => Promise.resolve({manifestId:'https://tvd.scad.mx/'});
  const {button,controller,indicator} = e.mount();
  await button.emit('click');
  assert.equal(controller.state(), 'installed');
  assert.equal(indicator.hidden, false);
  assert.equal(e.storage.get('scad.pwa.instalada.TVD.HUB'), '1');
});
test('DataError sin evento no mantiene el botón activo ni silencia el rechazo', async () => {
  const e = environment();
  e.window.navigator.install = () => Promise.reject(Object.assign(Error('manifest'),{name:'DataError'}));
  const {button,controller,message} = e.mount();
  await button.emit('click');
  assert.equal(controller.state(), 'unavailable');
  assert.equal(button.disabled, true);
  assert.match(message.textContent,/DataError/);
  assert.equal(e.storage.size,0);
});
