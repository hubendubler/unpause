/** The table of contents as a timeline. The line fills up to the place that is being read. */

export function followReader() {
  const list = document.querySelector<HTMLElement>('nav ul')!;
  const links = [...list.querySelectorAll('a')];
  const headings = links.map(link => document.querySelector(link.hash)!);

  const update = () => {
    // A section is reached when its heading is above this line, in the upper third of the window.
    const line = innerHeight / 3;
    const tops = headings.map(heading => heading.getBoundingClientRect().top);
    const reached = tops.filter(top => top < line).length;
    links.forEach((link, i) => {
      link.parentElement!.classList.toggle('reached', i < reached);
      if (i === reached - 1) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
    list.style.setProperty('--read', `${findLength(tops, reached, line)}px`);
  };

  /** The length of the line from the top of the list to the place that is being read. */
  const findLength = (tops: number[], reached: number, line: number): number => {
    if (!reached) return 0;
    const top = tops[reached - 1];
    const endOfPage = document.documentElement.getBoundingClientRect().bottom - innerHeight + line;
    const nextTop = tops[reached] ?? endOfPage;
    const share = Math.min(1, (line - top) / Math.max(1, nextTop - top));
    const from = centreOf(links[reached - 1]);
    const to = centreOf(links[reached] ?? links[reached - 1]);
    return from + (to - from) * share;
  };

  update();
  addEventListener('scroll', update, { passive: true });
  addEventListener('resize', update);
}

const centreOf = (link: HTMLElement) => link.offsetTop + link.offsetHeight / 2;
