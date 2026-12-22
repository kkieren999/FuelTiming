// Shared by both transports. Check on registration and on every send so a
// previously stored subscription cannot direct requests to arbitrary hosts.
export function trustedEndpoint(value: string): boolean {
  if (value.length > 2048 || !value.startsWith("https://")) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.href !== value || url.port || url.username || url.password || url.hash) return false;
  switch (url.hostname) {
    case "fcm.googleapis.com":
      return /^\/(fcm\/send|wp)\/.+/.test(url.pathname);
    case "updates.push.services.mozilla.com":
      return url.pathname.startsWith("/wpush/");
    case "web.push.apple.com":
      return url.pathname.length > 1;
    default:
      return (
        /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname) && url.pathname.startsWith("/w/")
      );
  }
}
