/* global window, document, location, sessionStorage, setTimeout */

(() => {
  const KEY = 'fourfold.reloads';
  const DELAYS = [2000, 4000, 8000];
  const LOADING_AFTER_MS = 3000;

  let failed = false;
  let runs = false;
  function tries() {
    if (window.name === KEY) return DELAYS.length;
    try {
      return Number(sessionStorage.getItem(KEY)) || 0;
    } catch {
      return 0;
    }
  }

  function count(done) {
    try {
      sessionStorage.setItem(KEY, String(done + 1));
    } catch {
      window.name = KEY;
    }
  }

  function clear() {
    if (window.name === KEY) window.name = '';
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      return;
    }
  }

  function element(tag, className, text) {
    const created = document.createElement(tag);
    created.className = className;
    created.textContent = text;
    return created;
  }
  function offer() {
    const screen = element('div', 'boot', '');
    const button = element('button', 'boot-button', 'Try again');
    button.type = 'button';
    button.addEventListener('click', () => location.reload());
    screen.append(
      element('h1', 'boot-name', 'Fourfold'),
      element('p', 'boot-status', 'Fourfold was just updated. Tap to try again'),
      button,
    );
    document.body.replaceChildren(screen);
  }
  function offerWhenComplete() {
    if (document.readyState === 'complete') offer();
    else window.addEventListener('load', offer);
  }

  function isPart({ tagName, rel, src, href }) {
    const url =
      tagName === 'SCRIPT'
        ? src
        : tagName === 'LINK' && (rel === 'stylesheet' || rel === 'modulepreload')
          ? href
          : '';
    return Boolean(url) && url.startsWith(`${location.origin}/`);
  }
  window.addEventListener(
    'error',
    (event) => {
      if (runs || failed || !event.target || !isPart(event.target)) return;
      failed = true;
      const done = tries();
      if (done < DELAYS.length) {
        count(done);
        setTimeout(() => location.reload(), DELAYS[done]);
      } else {
        offerWhenComplete();
      }
    },
    true,
  );

  window.addEventListener('load', () => {
    if (failed) return;
    runs = true;
    clear();
  });
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    offerWhenComplete();
  });
  setTimeout(() => {
    const status = document.getElementById('boot-status');
    if (status) status.textContent = 'Loading…';
  }, LOADING_AFTER_MS);
})();
