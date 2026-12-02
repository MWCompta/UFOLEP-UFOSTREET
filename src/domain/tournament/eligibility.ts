export type GenderRule = "mixed" | "female" | "any";
export type CategoryRule = {
  label: string;
  birthYearMin: number;
  birthYearMax: number;
  genderRule: GenderRule;
};
export type PlayerFacts = {
  /** YYYY-MM-DD */
  birthDate: string;
  gender: "F" | "M" | "X" | null;
};
export type EligibilityIssue =
  | "BIRTH_YEAR_OUT_OF_RANGE"
  | "GENDER_REQUIRED"
  | "GENDER_NOT_ALLOWED"
  | "BIRTH_DATE_INVALID";

/** Analyse YYYY-MM-DD à la main (pas de dérive de fuseau) ; null si impossible. */
function parseYmd(value: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1) return null;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  if (d > days) return null;
  return { y, m, d };
}

function ymdKey(y: number, m: number, d: number): number {
  return y * 10000 + m * 100 + d;
}

export function checkEligibility(
  player: PlayerFacts,
  category: CategoryRule,
  today: Date,
): EligibilityIssue[] {
  const birth = parseYmd(player.birthDate);
  const todayKey = ymdKey(today.getFullYear(), today.getMonth() + 1, today.getDate());
  if (!birth || ymdKey(birth.y, birth.m, birth.d) > todayKey) return ["BIRTH_DATE_INVALID"];

  const issues: EligibilityIssue[] = [];
  if (birth.y < category.birthYearMin || birth.y > category.birthYearMax) {
    issues.push("BIRTH_YEAR_OUT_OF_RANGE");
  }
  if (category.genderRule === "female") {
    if (player.gender === null) issues.push("GENDER_REQUIRED");
    else if (player.gender !== "F") issues.push("GENDER_NOT_ALLOWED");
  }
  return issues;
}

export const ELIGIBILITY_MESSAGES: Record<EligibilityIssue, string> = {
  BIRTH_YEAR_OUT_OF_RANGE: "L'année de naissance ne correspond pas à la catégorie.",
  GENDER_REQUIRED: "Le genre doit être renseigné pour cette catégorie.",
  GENDER_NOT_ALLOWED: "Cette catégorie n'est pas ouverte à ce genre.",
  BIRTH_DATE_INVALID: "La date de naissance est invalide.",
};
