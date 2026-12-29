import { passwordMaxBytes, passwordMin } from '@cottonil/shared';

type Problem = 'blank' | 'short' | 'long';

/** Why a new password cannot be used, as the API would say it, or `null`. */
export function passwordProblem(password: string): Problem | null {
  if (password.trim() === '') return 'blank';
  if ([...password].length < passwordMin) return 'short';
  return new TextEncoder().encode(password).length > passwordMaxBytes ? 'long' : null;
}

export function passwordProblemText(
  problem: Problem,
  t: (en: string, ar: string) => string,
): string {
  if (problem === 'blank')
    return t('Use letters or digits, not only spaces.', 'استخدم حروفًا أو أرقامًا، لا مسافات فقط.');
  return problem === 'short'
    ? t(`Use at least ${passwordMin} characters.`, `استخدم ${passwordMin} أحرف على الأقل.`)
    : t(
        `Too long: at most ${passwordMaxBytes} English letters or digits, or ${passwordMaxBytes / 2} Arabic letters.`,
        `طويلة جدًا: بحد أقصى ${passwordMaxBytes} حرفًا إنجليزيًا أو رقمًا، أو ${passwordMaxBytes / 2} حرفًا عربيًا.`,
      );
}
