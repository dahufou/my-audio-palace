import { useState, type FormEvent, type ReactNode } from "react";
import { Dashboard } from "./components/Dashboard";
import { downloadBackup } from "./components/DataDialog";
import { Field } from "./components/Modal";
import { browserData } from "./lib/data";
import { useFinance } from "./useFinance";

export function App() {
  const finance = useFinance();
  switch (finance.status) {
    case "ready":
      return <Dashboard finance={finance} />;
    case "login":
      return <Login onLogin={finance.login} />;
    case "unreachable":
      return (
        <Gate>
          <p className="text-sm">
            Le serveur ne répond pas. Vérifiez qu'il est allumé et que vous êtes sur son réseau.
          </p>
          <button type="button" className="btn btn-primary mt-4 w-full" onClick={() => void finance.reload()}>
            Réessayer
          </button>
        </Gate>
      );
    default:
      return null;
  }
}

function Login({ onLogin }: { onLogin: (password: string) => Promise<string | null> }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(await onLogin(password));
    setBusy(false);
  }

  return (
    <Gate>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Mot de passe">
          <input
            type="password"
            autoComplete="current-password"
            autoFocus
            className="field"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary w-full" disabled={busy || !password}>
          Se connecter
        </button>
      </form>
    </Gate>
  );
}

function Gate({ children }: { children: ReactNode }) {
  const [old] = useState(browserData);
  return (
    <main className="mx-auto max-w-sm px-4 py-16 sm:py-24">
      <h1 className="mb-4 text-xl font-semibold">Suivi financier</h1>
      <div className="card">{children}</div>
      {old && (
        <div className="mt-4 text-sm text-muted">
          <p>
            Ce navigateur contient des données de l'ancienne version. Téléchargez-les, puis restaurez-les sur le serveur
            depuis « Mes données ».
          </p>
          <button type="button" className="btn mt-3 text-ink" onClick={() => downloadBackup(old)}>
            Télécharger ces données
          </button>
        </div>
      )}
    </main>
  );
}
