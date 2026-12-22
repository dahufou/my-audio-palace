import { open, rename } from "node:fs/promises";

/** Écrit à côté puis renomme : une coupure de courant laisse l'ancien fichier intact. */
export async function writeAtomic(path: string, content: string) {
  const temp = `${path}.tmp`;
  const file = await open(temp, "w", 0o600);
  try {
    await file.writeFile(content);
    await file.sync();
  } finally {
    await file.close();
  }
  await rename(temp, path);
}
