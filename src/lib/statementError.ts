import { normalize } from "./format";

/** Cellules d'un fichier, avec leur position horizontale pour un PDF. */
export type Structure = { text: string; at?: number }[][];

/** Fichier refusé. `structure` permet de comprendre son format, une fois anonymisée. */
export class StatementError extends Error {
  structure?: Structure;
  constructor(message: string, structure?: Structure) {
    super(message);
    this.structure = structure;
  }
}

const KEPT = new Set(
  `date dates operation operations comptable valeur libelle libelles debit credit montant montants solde ancien nouveau
  precedent initial final total totaux euro euros eur devise compte releve carte cartes differe categorie reference
  mouvement mouvements page au du de des le la en a et dateop dateval label amount category`.split(/\s+/),
);

/** Garde les titres de colonnes et masque le reste : lettres remplacées par x, chiffres par 9. */
export function anonymize(structure: Structure): string {
  const mask = (text: string) =>
    text
      .replace(/\p{L}+/gu, (word) => (KEPT.has(normalize(word)) ? word : "x".repeat(word.length)))
      .replace(/\d/g, "9");
  return structure
    .map((cells) => cells.map((c) => (c.at === undefined ? mask(c.text) : `${c.at}:${mask(c.text)}`)).join(" | "))
    .join("\n");
}
