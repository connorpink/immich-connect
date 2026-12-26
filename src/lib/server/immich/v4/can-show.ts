const EVERY_BROWSER = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
/** Safari shows these and says so. Others would only download them. */
const IF_ACCEPTED = ['image/heic', 'image/heif', 'image/jxl'];

/** Whether a browser that sent this Accept header can display a file of this type. */
export function canShow(contentType: string, accept: string): boolean {
  const type = contentType.split(';')[0]!.trim().toLowerCase();
  if (EVERY_BROWSER.includes(type)) return true;
  const accepted = accept.split(',').map((part) => part.split(';')[0]!.trim().toLowerCase());
  return IF_ACCEPTED.includes(type) && accepted.includes(type);
}
