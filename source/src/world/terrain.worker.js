import { generateTerrain } from './terrainGen.js';
self.onmessage = (e) => {
  const out = generateTerrain(e.data);
  self.postMessage(out, [out.H.buffer, out.NRM.buffer, out.BAKE.buffer]);
};
