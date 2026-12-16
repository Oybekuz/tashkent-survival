// Loads the family files one by one so that a mistake in one file does not hide every other part (used by the viewer and the exporter;
// the game itself imports all.js). Returns the list of files that failed.
export const FILES = ["fam_street.js", "fam_apt4.js", "fam_apt9.js", "fam_aptpanel.js", "fam_newbuild.js", "fam_glassfront.js", "fam_terrace.js", "fam_school.js", "fam_public.js", "fam_retail.js", "fam_industrial.js", "fam_religious.js", "fam_house.js", "fam_tree.js", "fam_tvtower.js", "fam_market.js", "fam_metroentry.js", "fam_metro.js", "fam_landmark.js", "fam_statue.js"];
export async function loadAll(log = console.warn) {
  const failed = [];
  await import('./grid.js'); await import('./grid_base.js');
  for (const f of FILES) { try { await import('./' + f); } catch (e) { failed.push(f); log('kit file ' + f + ' failed to load: ' + (e && e.message || e)); } }
  return failed;
}
export { PARTS, FAMILIES, getPart, MATERIALS } from './index.js';
export { PIECES, STYLES, GENERATORS, assemble, pickGenerator, CELL, STOREY } from './grid.js';
