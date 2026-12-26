<!--
@component
One of the icons drawn in this file. Always decorative: the button around it carries the label.
-->
<script lang="ts" module>
  const paths = {
    back: 'M15 5l-7 7 7 7',
    forward: 'M9 5l7 7-7 7',
    close: 'M6 6l12 12M18 6L6 18',
    photo: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
    send: 'M4 12l16-8-5 16-3-7z',
    plus: 'M12 5v14M5 12h14',
    logout: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
    save: 'M12 4v11M7 11l5 5 5-5M5 20h14',
    group:
      'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19c0-3 3-5 6-5s6 2 6 5M16 5.5a3 3 0 0 1 0 5.5M18 14.5c2 .7 3 2.3 3 4.5',
    trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
    play: 'M8 5l11 7-11 7z',
    bell: 'M6 17V11a6 6 0 0 1 12 0v6l1.5 1.5h-15zM10 21h4',
    'bell-off': 'M6 17V11a6 6 0 0 1 12 0v6l1.5 1.5h-15zM10 21h4M4 4l16 16',
    check: 'M5 12l5 5 9-10',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    reply: 'M10 6l-6 6 6 6M4 12h9a7 7 0 0 1 7 7',
    copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
    search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20',
    devices: 'M3 5h13v4M3 5v10h8M7 19h4M14 11h7v9h-7z',
    chat: 'M4 5h16v11H11l-4 4v-4H4z',
    down: 'M12 5v14M6 13l6 6 6-6',
    edit: 'M4 20l1-5L16 4l4 4L9 19zM13.5 6.5l4 4',
    album: 'M4 8h16v12H4zM7 4h10M12 11v6M9 14h6',
    settings:
      'M10.4 5.6L10.6 2.9L13.4 2.9L13.6 5.6L15.4 6.3L17.4 4.6L19.4 6.6L17.7 8.6L18.4 10.4L21.1 10.6L21.1 13.4L18.4 13.6L17.7 15.4L19.4 17.4L17.4 19.4L15.4 17.7L13.6 18.4L13.4 21.1L10.6 21.1L10.4 18.4L8.6 17.7L6.6 19.4L4.6 17.4L6.3 15.4L5.6 13.6L2.9 13.4L2.9 10.6L5.6 10.4L6.3 8.6L4.6 6.6L6.6 4.6L8.6 6.3zM12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z',
  };
  export type IconName = keyof typeof paths;
</script>

<script lang="ts">
  let { name, size = 22 }: { name: IconName; size?: number } = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill={name === 'play' ? 'currentColor' : 'none'}
  stroke="currentColor"
  stroke-width={name === 'more' ? 3 : 1.8}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  <path d={paths[name]} />
</svg>
