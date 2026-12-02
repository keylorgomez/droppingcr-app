/**
 * Plantilla de descripción. Las fichas decían cosas como "Lamine Yamal casa
 * Player", que repite el título y no responde lo que el cliente pregunta por
 * chat: medidas reales, material y estado. Lo de la talla según la versión ya
 * lo explica la guía de la ficha, así que no se repite aquí.
 */
export function descriptionTemplate(opts: { isFootball: boolean; sizes: string[] }): string {
  const sizes = [...new Set(opts.sizes.map((size) => size.trim()).filter(Boolean))];
  const measures = (sizes.length ? sizes : ["S", "M", "L"])
    .map((size) => `${size}: __ × __ cm`)
    .join(" · ");
  const lines = opts.isFootball
    ? [
        "Temporada: 20__/__",
        "Material: tela técnica transpirable",
        `Medidas (ancho de axila a axila × largo): ${measures}`,
        "Estado: nueva, con etiquetas",
        "El modelo mide __ cm y usa talla __.",
      ]
    : [
        "Material: ",
        "Fit: regular / oversized",
        `Medidas (ancho × largo): ${measures}`,
        "Estado: nueva, con etiquetas",
        "El modelo mide __ cm y usa talla __.",
      ];
  return lines.join("\n");
}
