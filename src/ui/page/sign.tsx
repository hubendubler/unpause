/** Parts of a German town sign. When leaving a town, its name is crossed out in red. */

export function PauseSign() {
  return (
    <span class="plate" aria-hidden="true">
      <span class="struck">Pause</span>
    </span>
  );
}

export function ArrowUp() {
  return (
    <svg class="up" viewBox="0 0 24 28" aria-hidden="true">
      <path
        d="M12 27V3M3.2 12.6 12 3.4l8.8 9.2"
        fill="none"
        stroke="currentColor"
        stroke-width="4.4"
      />
    </svg>
  );
}
