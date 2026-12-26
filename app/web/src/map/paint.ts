/**
 * Reads colour tokens where a canvas needs them. The map's painter knows
 * neither tokens nor OKLCH, and a page may give a token another value inside
 * `box`.
 */
export function painter(box: HTMLElement): (token: string) => string {
  const known = new Map<string, string>();
  const probe = document.createElement("span");
  probe.hidden = true;
  box.append(probe);
  const dot = document.createElement("canvas").getContext("2d", {
    willReadFrequently: true,
  });

  const read = (token: string): string => {
    probe.style.color = `var(${token})`;
    const colour = getComputedStyle(probe).color;
    if (!dot) return colour;

    dot.fillStyle = colour;
    dot.fillRect(0, 0, 1, 1);
    const [red, green, blue] = dot.getImageData(0, 0, 1, 1).data;
    return `rgb(${red}, ${green}, ${blue})`;
  };

  return (token) => {
    const colour = known.get(token) ?? read(token);
    known.set(token, colour);
    return colour;
  };
}
