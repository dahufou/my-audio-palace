import { existsSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "./app.ts";
import { backupDir, dataDir, distDir, host, port } from "./config.ts";

if (!existsSync(join(dataDir, "auth.json"))) {
  console.error("Aucun mot de passe défini. Lancez d'abord : npm run password");
  process.exit(1);
}

const app = await createApp({ dataDir, backupDir, distDir });
app.server.listen(port, host, () => console.log(`Suivi financier : http://${host}:${port}`));

// Vérifie chaque heure que la copie du jour existe, même sans nouvelle saisie.
setInterval(() => void app.backup(), 60 * 60 * 1000);
