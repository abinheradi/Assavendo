import type { PasswordReport } from './types';

/** Heuristic password strength (0–5) with actionable advice, in the requested locale. */
export function passwordStrength(password: string, locale: 'fr' | 'en'): PasswordReport['strength'] {
  const fr = locale === 'fr';
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  const length = password.length;
  let score = 0;
  if (length >= 8) score += 1;
  if (length >= 12) score += 1;
  if (length >= 16) score += 1;
  if (classes >= 2) score += 1;
  if (classes >= 3) score += 1;
  if (classes >= 4) score += 1;
  score = Math.min(5, score);
  const sequential = /(1234|abcd|qwerty|azerty|password|motdepasse|admin|0000|1111)/i.test(password);
  const repeats = /(.)\1{2,}/.test(password);
  if (sequential || repeats) score = Math.max(0, score - 1);
  if (length > 0 && length < 8) score = Math.min(score, 1);
  const labels = fr
    ? ['Très faible', 'Faible', 'Moyen', 'Correct', 'Solide', 'Très solide']
    : ['Very weak', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong'];
  const advice: string[] = [];
  if (length < 12) {
    advice.push(fr ? 'Utilisez au moins 12 caractères (une phrase de passe de 4 mots est idéale).' : 'Use at least 12 characters (a 4-word passphrase is ideal).');
  }
  if (classes < 3 && length >= 12) {
    advice.push(fr ? 'Mélanger lettres, chiffres et symboles renforce encore le mot de passe.' : 'Mixing letters, digits and symbols strengthens it further.');
  }
  if (sequential || repeats) {
    advice.push(fr ? 'Évitez les suites (« 1234 », « azerty ») et les caractères répétés.' : 'Avoid sequences (“1234”, “qwerty”) and repeated characters.');
  }
  advice.push(fr ? 'Utilisez un mot de passe différent pour chaque site, dans un gestionnaire de mots de passe.' : 'Use a different password for each site, in a password manager.');
  advice.push(fr ? 'Activez la double authentification (2FA) sur les comptes importants.' : 'Enable two-factor authentication (2FA) on important accounts.');
  return { score, label: labels[score] ?? labels[0], advice };
}
