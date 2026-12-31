/** The German sign for "you are leaving this place": the name crossed out in red. */
export const Pause = ({ class: extra = '' }: { class?: string }) => (
  <span class={`plate ${extra}`} aria-hidden="true">
    <span class="struck">Pause</span>
  </span>
);

export const Up = () => (
  <svg class="up" viewBox="0 0 24 28" aria-hidden="true">
    <path
      d="M12 27V3M3.2 12.6 12 3.4l8.8 9.2"
      fill="none"
      stroke="currentColor"
      stroke-width="4.4"
    />
  </svg>
);
