// Looks for the fewest ramps that solve a layout, off the main thread so dragging stays smooth.
import { search } from "./bells.js";
onmessage = ({ data: { key, start, bells } }) => {
  let seed = 20261214; // fixed, so everyone is told the same number
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const [max, tries] of [[1, 1500], [2, 6000], [3, 15000], [6, 25000]]) {
    const found = search(start, bells, max, tries, rnd);
    if (found) return postMessage({ key, ramps: found.length });
  }
  postMessage({ key, ramps: 0 });
};
