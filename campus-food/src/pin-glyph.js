const glyphs = {
  canteen: '<path d="M4 3v6a3 3 0 0 0 6 0V3M7 3v18m12 0V3c-4 3-5 7-5 11h5"/>',
  entrance:
    '<path d="m3 12 7-8a3 3 0 0 1 4 0l7 8v3H3zM4 15l3 2 3-2 4 2 3-2 3 1M3 19h18"/>',
  coffee:
    '<path d="M3 9h13v6a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM16 10h2a3 3 0 1 1 0 6h-2M6 3l1 3m4-3 1 3"/>',
  alt: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
};

export function pinGlyph(id) {
  return (
    '<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">' +
    (glyphs[id] ?? glyphs.alt) +
    "</svg>"
  );
}
