// Looks for the fewest ramps that solve a layout, off the main thread so dragging stays smooth.
import { search } from "./bells.js";
onmessage = ({ data: { key, start, bells } }) => {
  for (const [max, tries] of [[1, 1500], [2, 6000], [3, 10000], [6, 25000]]) {
    const found = search(start, bells, max, tries);
    if (found) return postMessage({ key, ramps: found.length });
  }
  postMessage({ key, ramps: 0 });
};
