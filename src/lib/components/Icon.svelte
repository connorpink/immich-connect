<script lang="ts" module>
  const paths = {
    back: 'M15 5l-7 7 7 7',
    forward: 'M9 5l7 7-7 7',
    close: 'M6 6l12 12M18 6L6 18',
    photo: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01',
    send: 'M4 12l16-8-5 16-3-7z',
    plus: 'M12 5v14M5 12h14',
    logout: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
    trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
    play: 'M8 5l11 7-11 7z',
    check: 'M5 12l5 5 9-10',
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
  stroke-width="1.8"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  <path d={paths[name]} />
</svg>
