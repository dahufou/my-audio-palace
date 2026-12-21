import { defaultData, isFinanceData } from "./data";
import type { FinanceData } from "./types";

export type Change = (data: FinanceData) => FinanceData;

export interface SyncState {
  status: "loading" | "login" | "unreachable" | "ready";
  data: FinanceData;
  /** Des changements attendent d'être enregistrés et le dernier envoi a échoué. */
  offline: boolean;
  /** Le serveur n'arrive pas à écrire ses copies quotidiennes. */
  backupFailed: boolean;
}

interface Reply {
  revision: number;
  data: FinanceData | null;
  backupFailed: boolean;
}

const RETRY_MS = 5000;

/**
 * Garde les données du serveur et la file des changements pas encore enregistrés.
 *
 * Chaque envoi indique la révision de départ. Si un autre appareil a écrit entre-temps, le
 * serveur refuse et renvoie sa version : on y réapplique nos changements, puis on renvoie.
 * Un changement peut donc être appliqué deux fois et doit rester sans effet la seconde.
 */
export class SyncStore {
  private state: SyncState = { status: "loading", data: defaultData(), offline: false, backupFailed: false };
  private listeners = new Set<() => void>();
  private base = defaultData();
  private revision = 0;
  private pending: Change[] = [];
  private sending = false;
  private retry: ReturnType<typeof setTimeout> | undefined;

  getState = () => this.state;
  hasPending = () => this.pending.length > 0;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<SyncState>) {
    const data = this.pending.reduce((d, change) => change(d), this.base);
    this.state = { ...this.state, ...patch, data };
    this.listeners.forEach((l) => l());
  }

  private accept(reply: Reply) {
    if (reply.data !== null && !isFinanceData(reply.data)) throw new Error("Réponse inattendue du serveur");
    this.base = reply.data ?? defaultData();
    this.revision = reply.revision;
  }

  /** Relit les données : à l'ouverture, au retour sur la page, après connexion. */
  load = async () => {
    // Un envoi en cours ou à venir rapportera de lui-même la dernière version.
    if (this.state.status === "ready" && (this.sending || this.hasPending())) return;
    try {
      const res = await fetch("/api/data", { cache: "no-store" });
      if (res.status === 401) return this.set({ status: "login" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const reply = (await res.json()) as Reply;
      // Un changement local a pu partir pendant la lecture : cette réponse est alors périmée.
      if (this.state.status === "ready" && (this.sending || reply.revision < this.revision)) return;
      this.accept(reply);
      this.set({ status: "ready", offline: false, backupFailed: reply.backupFailed });
      void this.flush();
    } catch {
      if (this.state.status !== "ready") this.set({ status: "unreachable" });
    }
  };

  update = (change: Change) => {
    this.pending.push(change);
    this.set({});
    void this.flush();
  };

  private async flush() {
    if (this.sending) return;
    clearTimeout(this.retry);
    this.sending = true;
    try {
      while (this.pending.length > 0) {
        const count = this.pending.length;
        const data = this.pending.reduce((d, change) => change(d), this.base);
        const res = await fetch("/api/data", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ revision: this.revision, data }),
        });
        if (res.status === 401) return this.set({ status: "login" });
        if (!res.ok && res.status !== 409) throw new Error(`HTTP ${res.status}`);
        const reply = (await res.json()) as Reply;
        if (res.status === 409) {
          this.accept(reply);
        } else {
          this.base = data;
          this.revision = reply.revision;
          this.pending.splice(0, count);
        }
        this.set({ offline: false, backupFailed: reply.backupFailed });
      }
    } catch {
      this.set({ offline: true });
      this.retry = setTimeout(() => void this.flush(), RETRY_MS);
    } finally {
      this.sending = false;
    }
  }

  /** Renvoie null si la connexion réussit, sinon le message à afficher. */
  login = async (password: string): Promise<string | null> => {
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (res.status === 401) return "Mot de passe incorrect.";
      if (res.status === 429) return "Trop d'essais. Réessayez dans 15 minutes.";
      if (!res.ok) return "Le serveur a rencontré une erreur.";
    } catch {
      return "Le serveur ne répond pas.";
    }
    await this.load();
    return null;
  };

  logout = async () => {
    await fetch("/api/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    window.location.reload();
  };
}
