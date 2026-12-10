import { morph } from '/morphin.js';

const metrics = document.getElementById('demo-metrics');
const printTime = (label, start) => {
  metrics.textContent = `${label} updated · ${(performance.now() - start).toFixed(2)} ms DOM work`;
};

if (document.querySelector('[data-morphin-frame]')) {
  document.addEventListener('turbo:before-frame-render', (event) => {
    if (!event.target.matches('[data-morphin-frame]')) return;

    event.detail.render = (current, incoming) => {
      const start = performance.now();
      morph(current, incoming.childNodes, { contentOnly: true, consumeInput: true });
      printTime(current.querySelector('h2').textContent, start);
    };
  });

  const { session } = await import('/turbo.js');
  session.drive = false;
}

const region = document.querySelector('[data-live-demo]');
let pending;
let timer;

async function update(url, moveFocus = false) {
  clearTimeout(timer);
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  region.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch(url, {
      headers: { 'X-Morphin-Fragment': '1' },
      signal: controller.signal,
    });
    if (!response.ok) throw Error(`Request failed (${response.status})`);
    const markup = await response.text();
    if (controller.signal.aborted) return;

    const active = document.activeElement;
    const editing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
    const start = performance.now();
    morph(region, markup, { keepValue: editing ? (field) => field === active : undefined });
    printTime('Demo', start);
    if (moveFocus) {
      const field = region.querySelector('[aria-invalid="true"], #label-field');
      if (field) field.focus();
      else if (!active.isConnected) region.querySelector('#record [data-live-link]')?.focus();
    }
  } catch (error) {
    if (!controller.signal.aborted) metrics.textContent = error.message;
  } finally {
    if (pending === controller) region.removeAttribute('aria-busy');
  }
}

function submit(form, submitter) {
  const url = new URL(form.getAttribute('action'), location.href);
  url.search = new URLSearchParams(new FormData(form, submitter));
  void update(url, Boolean(submitter));
}

region?.addEventListener('submit', (event) => {
  if (!event.target.matches('[data-live-form]')) return;
  event.preventDefault();
  submit(event.target, event.submitter);
});
region?.addEventListener('change', (event) => {
  if (event.target.matches('[data-live-change]')) submit(event.target.form);
});
region?.addEventListener('input', (event) => {
  clearTimeout(timer);
  pending?.abort();
  region.removeAttribute('aria-busy');
  if (event.isComposing || !event.target.matches('[data-live-input]')) return;
  timer = setTimeout(() => submit(event.target.form), 200);
});
region?.addEventListener('click', (event) => {
  const anchor = event.target.closest('a[data-live-link]');
  if (!anchor || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
    return;
  event.preventDefault();
  void update(anchor.href, true);
});
