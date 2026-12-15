/** Routes whose records and credentials belong to one event. */
export function isEventPath(path: string): boolean {
  if (path === "/tickets/") return true;
  if (/^\/admin\/(?:events|newsletter|login|logout)(?:\/|$)/u.test(path))
    return false;
  if (/^\/api\/(?:admin\/newsletter(?:\/|$)|newsletter\/)/u.test(path))
    return false;
  return /^\/(?:admin(?:\/|$)|api\/|speaker(?:\/|$)|speaker-dinner(?:\/|$)|speaker-review\/|registration(?:\/|$)|qa(?:\/|$)|feedback(?:\/|$)|event-email\/|media\/|slides(?:\/|$)|assets\/(?:slides|social)(?:\/|$))/u.test(
    path,
  );
}

export function eventPath(path: string, id: string): string {
  if (!isEventPath(path)) return path;
  const key = encodeURIComponent(id);
  if (path === "/admin" || path.startsWith("/admin/"))
    return `/admin/events/${key}${path.slice(6) || "/"}`;
  return `/events/${key}${path}`;
}

export function parseEventPath(
  path: string,
): { id: string; path: string } | null {
  const admin = /^\/admin\/events\/([a-z0-9]+(?:-[a-z0-9]+)*)(\/.*)?$/u.exec(
    path,
  );
  if (admin) return { id: admin[1]!, path: `/admin${admin[2] ?? "/"}` };
  const match = /^\/events\/([a-z0-9]+(?:-[a-z0-9]+)*)(\/.*)?$/u.exec(path);
  return match ? { id: match[1]!, path: match[2] ?? "/" } : null;
}
