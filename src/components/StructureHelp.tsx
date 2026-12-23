import { useState } from "react";
import { anonymize, type Structure } from "../lib/statementError";

/** Aide à faire évoluer l'application sans jamais montrer le contenu du relevé. */
export function StructureHelp({ structure }: { structure: Structure }) {
  const [text] = useState(() => anonymize(structure));
  return (
    <details className="mt-3 text-sm">
      <summary>Afficher la structure anonymisée du fichier</summary>
      <p className="mt-2">
        Les lettres sont remplacées par « x » et les chiffres par « 9 », sauf les titres de colonnes. Relisez ce texte
        avant de le transmettre.
      </p>
      <textarea
        readOnly
        aria-label="Structure anonymisée"
        className="field mt-2 h-40 py-2 font-mono"
        value={text}
        onFocus={(e) => e.target.select()}
      />
    </details>
  );
}
