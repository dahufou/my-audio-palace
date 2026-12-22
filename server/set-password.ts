import { mkdir } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { setPassword } from "./auth.ts";
import { dataDir } from "./config.ts";

// Lit une ligne sur l'entrée standard ; deploy/install.sh s'en sert avec une saisie masquée.
const input = createInterface({ input: process.stdin, output: process.stderr });
const password = await input.question(process.stdin.isTTY ? "Nouveau mot de passe : " : "");
input.close();

try {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  await setPassword(dataDir, password);
  console.error("Mot de passe enregistré.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
