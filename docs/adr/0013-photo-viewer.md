# 13. The photo viewer zooms by itself

**Decision.** The viewer handles touches itself instead of leaving zoom to the browser. When someone zooms in, it loads the full version of the photo.

**Why.** The browser zooms the whole page: the buttons grow too, the page stays zoomed after closing the photo, and swiping gets mixed up with moving around. Handled here, it works the same on every device. The arithmetic is in `zoom.ts`, apart from the screen, so it can be tested. A library would have been larger than the code it replaces.

**Full version.** Immich makes one only if its administrator turned that on. Otherwise Connect passes on the original, if the browser can show that type. Safari shows HEIC, the format of iPhones; for other browsers these photos stay at preview quality.

**Who gets it.** An original contains its location. So only people who could save the photo anyway get it. Everyone else sees the preview enlarged.

**Cost.** Videos cannot be zoomed, because the player of the phone handles touches on them. The full version can be large, so it is loaded only after zooming in, once, and when the fingers have let go. Unpacking 48 megapixels holds up the screen for a moment, which felt like a freeze while it happened in the middle of a zoom.
