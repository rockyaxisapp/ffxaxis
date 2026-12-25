import { GAME_REGIONS } from '../types/user';
import type { FieldErrors, RegisterInput } from '../types/auth';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** 4–20 chars, starts with a letter, letters/digits/underscore only. */
const USERNAME_RE = /^[A-Za-z][A-Za-z0-9_]{3,19}$/;
/** Free Fire UID is a numeric string (typically 8–12 digits). */
const GAME_UID_RE = /^\d{6,15}$/;

export const MIN_PASSWORD_LENGTH = 8;

export function validateRealName(value: string): string | undefined {
  const name = value.trim();
  if (!name) return 'Enter your real name';
  if (name.length < 2) return 'Name must be at least 2 characters';
  if (name.length > 60) return 'Name must be at most 60 characters';
  return undefined;
}

export function validateUsername(value: string): string | undefined {
  const username = value.trim();
  if (!username) return 'Choose a username';
  if (!USERNAME_RE.test(username)) {
    return '4–20 characters, start with a letter (letters, numbers, _ only)';
  }
  return undefined;
}

export function validateEmail(value: string): string | undefined {
  const email = value.trim();
  if (!email) return 'Enter your email address';
  if (!EMAIL_RE.test(email)) return 'Enter a valid email address';
  return undefined;
}

export function validatePassword(value: string): string | undefined {
  if (!value) return 'Create a password';
  if (value.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    return 'Use at least one letter and one number';
  }
  return undefined;
}

export function validateGameIgn(value: string): string | undefined {
  const ign = value.trim();
  if (!ign) return 'Enter your in-game name';
  if (ign.length < 2) return 'In-game name is too short';
  if (ign.length > 20) return 'In-game name must be at most 20 characters';
  return undefined;
}

export function validateGameUid(value: string): string | undefined {
  const uid = value.trim();
  if (!uid) return 'Enter your Free Fire UID';
  if (!GAME_UID_RE.test(uid)) return 'UID must be numeric (6–15 digits)';
  return undefined;
}

export function validateGameRegion(value: string): string | undefined {
  if (!value) return 'Select your game region';
  if (!(GAME_REGIONS as readonly string[]).includes(value)) {
    return 'Choose a region from the list';
  }
  return undefined;
}

export interface RegisterFormErrors extends FieldErrors<RegisterInput> {
  terms?: string;
}

/** Validates the whole registration form. Returns {} when everything is valid. */
export function validateRegisterForm(input: RegisterInput, acceptedTerms: boolean): RegisterFormErrors {
  const errors: RegisterFormErrors = {};

  const realName = validateRealName(input.realName);
  if (realName) errors.realName = realName;

  const username = validateUsername(input.username);
  if (username) errors.username = username;

  const email = validateEmail(input.email);
  if (email) errors.email = email;

  const password = validatePassword(input.password);
  if (password) errors.password = password;

  if (!input.confirmPassword) {
    errors.confirmPassword = 'Confirm your password';
  } else if (input.confirmPassword !== input.password) {
    errors.confirmPassword = 'Passwords do not match';
  }

  const ign = validateGameIgn(input.ign);
  if (ign) errors.ign = ign;

  const gameUid = validateGameUid(input.gameUid);
  if (gameUid) errors.gameUid = gameUid;

  const gameRegion = validateGameRegion(input.gameRegion as string);
  if (gameRegion) errors.gameRegion = gameRegion;

  if (!acceptedTerms) {
    errors.terms = 'You must accept the Terms & Conditions';
  }

  return errors;
}

export function hasErrors(errors: object): boolean {
  return Object.values(errors).some(Boolean);
}
