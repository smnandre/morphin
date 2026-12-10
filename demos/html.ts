const entities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function html(value: string) {
  return value.replace(/[&<>"']/g, (character) => entities[character]);
}

export function link(path: string, values: Record<string, string | number>) {
  const query = new URLSearchParams(
    Object.entries(values).map(([key, value]) => [key, String(value)]),
  );
  return html(path + '?' + query);
}

export function integer(value: string | null, fallback: number, min: number, max: number) {
  if (value === null || !/^\d+$/.test(value)) return fallback;
  return Math.min(max, Math.max(min, Number(value)));
}

export const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function option(value: string, label: string, selected: string) {
  return `<option value="${html(value)}"${value === selected ? ' selected' : ''}>${html(label)}</option>`;
}
