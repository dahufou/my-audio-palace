const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const euroSigned = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
  signDisplay: "exceptZero",
});
const percent = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 1 });

// L'espace fine insécable des milliers est presque invisible dans la police utilisée.
export const wideSpaces = (s: string) => s.replace(/\u202f/g, "\u00a0");

export const formatMoney = (cents: number) => wideSpaces(euro.format(cents / 100));
export const formatSigned = (cents: number) => wideSpaces(euroSigned.format(cents / 100));
export const formatPercent = (ratio: number) => percent.format(ratio);

/** Valeur éditable dans un champ texte : 123450 -> "1234,50". */
export const toInput = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/**
 * Convertit un montant saisi ou importé en centimes ; null si illisible.
 * Accepte "1 234,56", "1.234,56", "1,234.56", "-12,5 €", "12,50-".
 * Un séparateur suivi de trois chiffres est un séparateur de milliers.
 */
export function parseAmount(raw: string): number | null {
  let s = raw.replace(/[\s'’]|€|EUR/gi, "").replace(/[−–]/g, "-");
  let sign = 1;
  if (/^[+-]/.test(s)) {
    if (s[0] === "-") sign = -1;
    s = s.slice(1);
  } else if (s.endsWith("-")) {
    sign = -1;
    s = s.slice(0, -1);
  }
  const m = /^(\d+|\d{1,3}(?:\.\d{3})+|\d{1,3}(?:,\d{3})+)(?:[.,](\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const whole = Number(m[1]!.replace(/[.,]/g, ""));
  const cents = whole * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) return null;
  return cents === 0 ? 0 : sign * cents;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const shiftDay = (iso: string, days: number) =>
  new Date(Date.parse(iso) + days * 86_400_000).toISOString().slice(0, 10);

/** Vérifie qu'une date AAAA-MM-JJ existe et reste dans une plage plausible. */
export function isValidDate(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1970 || y > 2100) return false;
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** Lit JJ/MM/AAAA (ou JJ/MM/AA, séparateurs / - .) et AAAA-MM-JJ, heure éventuelle ignorée. */
export function parseDate(raw: string): string | null {
  const s = raw.trim().split(/[T\s]/)[0] ?? "";
  let iso: string | null = null;
  const ymd = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  const dmy = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(s);
  if (ymd) iso = `${ymd[1]}-${ymd[2]!.padStart(2, "0")}-${ymd[3]!.padStart(2, "0")}`;
  else if (dmy) {
    const year = dmy[3]!.length === 2 ? `20${dmy[3]}` : dmy[3];
    iso = `${year}-${dmy[2]!.padStart(2, "0")}-${dmy[1]!.padStart(2, "0")}`;
  }
  return iso && isValidDate(iso) ? iso : null;
}

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const day = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const monthLong = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const monthShort = new Intl.DateTimeFormat("fr-FR", { month: "short", year: "2-digit", timeZone: "UTC" });

export const formatDay = (iso: string) => day.format(utc(iso));
export const formatMonth = (month: string) => monthLong.format(utc(`${month}-01`));
export const formatMonthShort = (month: string) => monthShort.format(utc(`${month}-01`));

/** Texte comparable : sans accents, ni majuscules, ni marque d'encodage. */
export const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase();
