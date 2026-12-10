import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { inventoryCards, ordersPerPage, renderInventory, renderOrders } from './frames.ts';
import { liveDemos, renderLive, type LiveDemo } from './live.ts';

const staticFiles = new Map<string, readonly [string, URL]>([
  ['/demo.css', ['text/css', new URL('./demo.css', import.meta.url)]],
  ['/demo.js', ['text/javascript', new URL('./browser.js', import.meta.url)]],
  ['/morphin.js', ['text/javascript', new URL('../dist/morphin.js', import.meta.url)]],
  ['/morphin.js.map', ['application/json', new URL('../dist/morphin.js.map', import.meta.url)]],
  [
    '/turbo.js',
    [
      'text/javascript',
      new URL('../node_modules/@hotwired/turbo/dist/turbo.es2017-esm.js', import.meta.url),
    ],
  ],
]);

const frameCopy = {
  title: 'Warehouse frames',
  label: 'Turbo Frames',
  description: `An order queue with ${ordersPerPage} rows per page and an inventory dashboard with ${inventoryCards} cards. Each frame navigates independently.`,
};

function page(active: LiveDemo | 'frames', content: string) {
  const copy = active === 'frames' ? frameCopy : liveDemos[active];
  const nav = [...Object.entries(liveDemos), ['frames', frameCopy] as const];
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${copy.label} · Morphin demos</title>
  <link rel="stylesheet" href="/demo.css">
  <script type="module" src="/demo.js"></script>
</head>
<body>
  <a class="skip" href="#content">Skip to demo</a>
  <header class="masthead">
    <div><a class="brand" href="/">Morphin</a><span>Workload demos</span></div>
    <p id="demo-metrics" role="status"></p>
  </header>
  <div class="shell">
    <nav class="demo-nav" aria-label="Workload demos">
      ${nav.map(([kind, demo]) => `<a href="/${kind}"${active === kind ? ' aria-current="page"' : ''}>${demo.label}</a>`).join('')}
    </nav>
    <main id="content">
      <header class="page-head"><h1>${copy.title}</h1><p>${copy.description}</p></header>
      ${content}
    </main>
  </div>
</body>
</html>`;
}

function frames(path: string, query: URLSearchParams) {
  const orderQuery = path === 'orders' ? query : undefined;
  const stockQuery = path === 'inventory' ? query : undefined;
  return `<div class="frame-stack">
    <label class="scratch" for="scratch">Scratch note <small>Stays outside both frames</small>
      <input id="scratch" name="scratch" placeholder="Type a note before updating a frame">
    </label>
    ${renderOrders(orderQuery)}
    ${renderInventory(stockQuery)}
  </div>`;
}

export function createDemoServer() {
  return createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const send = (status: number, body: string | Buffer, type = 'text/html') => {
      response.writeHead(status, {
        'Content-Type': type + '; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      response.end(body);
    };
    if (request.method !== 'GET') {
      send(405, 'Method not allowed', 'text/plain');
      return;
    }
    const asset = staticFiles.get(url.pathname);
    if (asset) {
      try {
        send(200, await readFile(asset[1]), asset[0]);
      } catch {
        send(500, 'Run pnpm install and pnpm build to prepare the demo assets.', 'text/plain');
      }
      return;
    }
    const path = url.pathname.slice(1) || 'catalog';
    if (Object.hasOwn(liveDemos, path)) {
      const kind = path as LiveDemo;
      const content = renderLive(kind, url.searchParams);
      send(200, request.headers['x-morphin-fragment'] === '1' ? content : page(kind, content));
      return;
    }
    if (path === 'frames' || path === 'orders' || path === 'inventory') {
      if (request.headers['turbo-frame'] === 'orders-frame' && path === 'orders') {
        send(200, renderOrders(url.searchParams));
        return;
      }
      if (request.headers['turbo-frame'] === 'inventory-frame' && path === 'inventory') {
        send(200, renderInventory(url.searchParams));
        return;
      }
      send(200, page('frames', frames(path, url.searchParams)));
      return;
    }
    send(404, 'Unknown demo', 'text/plain');
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.MORPHIN_DEMO_PORT ?? 8785);
  createDemoServer().listen(port, '127.0.0.1', () => {
    console.log(`Morphin demos at http://127.0.0.1:${port}/`);
  });
}
