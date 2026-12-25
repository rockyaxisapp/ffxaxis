import type { GameRegion } from './user';

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput {
  realName: string;
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
  ign: string;
  gameUid: string;
  gameRegion: GameRegion | '';
  profileImageUrl?: string;
}

/** Field-level validation result. Keys are form field names. */
export type FieldErrors<T> = Partial<Record<keyof T, string>>;
