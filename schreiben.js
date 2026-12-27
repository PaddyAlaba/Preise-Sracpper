/** Erst vollständig unter anderem Namen schreiben, dann umbenennen: Bricht der Lauf ab (Zeitlimit), bleibt die alte Datei ganz. */
const fs = require("node:fs");
function sicherSchreiben(datei, text) { const neu = `${datei}.neu`; try { fs.writeFileSync(neu, text, "utf-8"); fs.renameSync(neu, datei); } catch (e) { fs.rmSync(neu, { force: true }); throw e; } }
module.exports = { sicherSchreiben };
