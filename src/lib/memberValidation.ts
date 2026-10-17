export function normalizeUsername(value: string) {
  return value.trim().toLowerCase();
}

export function isValidUsername(value: string) {
  return /^[a-z0-9_]{3,30}$/.test(value);
}

export function normalizePhoneNumber(value: string): string | null {
  const input = value.trim().replace(/[\s().-]/g, "");

  if (/^\+\d+$/.test(input)) return isValidE164(input) ? input : null;
  if (/^00\d+$/.test(input)) {
    const international = `+${input.slice(2)}`;
    return isValidE164(international) ? international : null;
  }
  if (!/^\d+$/.test(input)) return null;

  if (/^01[3-9]\d{8}$/.test(input)) return `+880${input.slice(1)}`;
  if (/^1[3-9]\d{8}$/.test(input)) return `+880${input}`;
  if (/^8801[3-9]\d{8}$/.test(input)) return `+${input}`;
  return null;
}

export function isValidE164(value: string) {
  return /^\+[1-9]\d{7,14}$/.test(value);
}

export function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function validatePassword(value: string) {
  if (value.length < 10) return "Use at least 10 characters.";
  if (!/[a-z]/.test(value) || !/[A-Z]/.test(value) || !/\d/.test(value)) {
    return "Include an uppercase letter, a lowercase letter, and a number.";
  }
  return null;
}