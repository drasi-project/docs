export function sitePath(value: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  if (/^(?:https?:|mailto:|#)/.test(value)) return value;
  return `${base}/${value.replace(/^\/+/, '')}`;
}

export function pageVersion(id: string): '0.9' | '0.10' | undefined {
  return id === '0.9' || id.startsWith('0.9/') ? '0.9' :
    id === '0.10' || id.startsWith('0.10/') ? '0.10' : undefined;
}
