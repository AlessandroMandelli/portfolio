// Le CMap originali di PDF.js sono raggruppate per semplificare il caricamento
// del progetto su GitHub. I dati e la licenza originali sono conservati.
let packedMaps;
async function getMaps() {
  if (!packedMaps) packedMaps = (async () => {
    const response = await fetch(new URL('../vendor/pdfjs/cmaps.bin', import.meta.url));
    if (!response.ok) throw new Error('Dati CMap non disponibili.');
    const buffer = await response.arrayBuffer();
    const length = new DataView(buffer).getUint32(0, true);
    const index = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
    return { buffer, index, start: 4 + length };
  })().catch(error => { packedMaps = null; throw error; });
  return packedMaps;
}

export class LocalBinaryDataFactory {
  constructor(options) { this.options = options; }
  async fetch({ kind, filename }) {
    if (kind === 'cMapUrl') {
      const { buffer, index, start } = await getMaps();
      const entry = Object.hasOwn(index, filename) ? index[filename] : null;
      if (!entry) throw new Error(`CMap non disponibile: ${filename}`);
      // Copia necessaria: PDF.js può trasferire e scollegare il buffer al worker.
      return new Uint8Array(buffer, start + entry[0], entry[1]).slice();
    }
    if (!['standardFontDataUrl', 'wasmUrl'].includes(kind)) throw new Error('Tipo di dati non supportato.');
    const response = await fetch(new URL(filename, this.options[kind]));
    if (!response.ok) throw new Error(`Dati PDF non disponibili: ${filename}`);
    return new Uint8Array(await response.arrayBuffer());
  }
}
