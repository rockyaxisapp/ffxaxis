import { z } from 'zod';

import type { CustomFieldType } from '../schemas/match_schemas.js';

/**
 * Reusable Match Configuration Engine.
 *
 * Independent of the eSports page UI so future competition sections
 * (Fun Matches, tournaments, private competitions) can reuse the same
 * option catalogs, default templates and custom-field validation.
 */

export interface OptionCatalog {
  key: string;
  label: string;
  type: 'single' | 'multi';
  options: { value: string; label: string }[];
  allowCustom: boolean;
  allowYesNo: boolean;
}

/** Built-in option catalogs for the match configuration builder. */
export const MATCH_OPTION_CATALOGS: OptionCatalog[] = [
  {
    key: 'gameMode',
    label: 'Game Mode',
    type: 'single',
    allowCustom: true,
    allowYesNo: false,
    options: [
      { value: 'battle_royale', label: 'Battle Royale' },
      { value: 'clash_squad', label: 'Clash Squad' },
      { value: 'lone_wolf', label: 'Lone Wolf' },
      { value: 'craftland', label: 'Craftland' },
      { value: 'custom', label: 'Custom Mode' },
    ],
  },
  {
    key: 'maps',
    label: 'Map Selection',
    type: 'multi',
    allowCustom: true,
    allowYesNo: false,
    options: [
      { value: 'bermuda', label: 'Bermuda' },
      { value: 'nexterra', label: 'Nexterra' },
      { value: 'purgatory', label: 'Purgatory' },
      { value: 'kalahari', label: 'Kalahari' },
      { value: 'solara', label: 'Solara' },
      { value: 'custom', label: 'Custom Map' },
    ],
  },
  {
    key: 'team.mode',
    label: 'Team Mode',
    type: 'single',
    allowCustom: true,
    allowYesNo: false,
    options: [
      { value: 'solo', label: 'Solo' },
      { value: 'duo', label: 'Duo' },
      { value: 'squad', label: 'Squad' },
      { value: 'custom', label: 'Custom' },
    ],
  },
  {
    key: 'team.presetMode',
    label: 'Preset Mode',
    type: 'single',
    allowCustom: false,
    allowYesNo: false,
    options: [
      { value: 'classic', label: 'Classic' },
      { value: 'custom', label: 'Custom' },
    ],
  },
  yesNo('gameplay.movementSpeed', 'Movement Speed'),
  yesNo('gameplay.hp', 'HP'),
  yesNo('gameplay.jumpHeight', 'Jump Height'),
  yesNo('gameplay.ep', 'EP'),
  yesNo('gameplay.revival', 'Revival'),
  yesNo('gameplay.supplyGadget', 'Supply Gadget'),
  yesNo('gameplay.ammoLimit', 'Ammo Limit'),
  yesNo('rules.warChest', 'War Chest'),
  yesNo('rules.loadout', 'Loadout'),
  yesNo('rules.friendlyFire', 'Friendly Fire'),
  yesNo('rules.headshot', 'Headshot'),
  yesNo('rules.gunAttributes', 'Gun Attributes'),
  yesNo('rules.genericEnemyOutfit', 'Generic Enemy Outfit'),
  yesNo('rules.inGameMission', 'In-game Mission'),
  yesNo('rules.preciseAim', 'Precise Aim'),
  yesNo('rules.inMatchQuests', 'In-match Quests'),
  {
    key: 'characterSkills',
    label: 'Character Skills',
    type: 'single',
    allowCustom: true,
    allowYesNo: true,
    options: [
      { value: 'allow', label: 'Allow' },
      { value: 'ban', label: 'Ban' },
      { value: 'custom', label: 'Custom' },
    ],
  },
  {
    key: 'voice',
    label: 'Voice Communication',
    type: 'single',
    allowCustom: true,
    allowYesNo: false,
    options: [
      { value: 'all', label: 'All' },
      { value: 'team', label: 'Team' },
      { value: 'custom', label: 'Custom' },
    ],
  },
  {
    key: 'environment',
    label: 'Environment',
    type: 'single',
    allowCustom: true,
    allowYesNo: false,
    options: [
      { value: 'day', label: 'Day' },
      { value: 'night', label: 'Night' },
      { value: 'custom', label: 'Custom' },
    ],
  },
  yesNo('event.eventGameplay', 'Event Gameplay'),
  yesNo('event.airdrop', 'Airdrop'),
  yesNo('event.quitOutPenalty', 'Quit-out Penalty'),
  {
    key: 'event.zoneShrinkSpeed',
    label: 'Zone Shrink Speed',
    type: 'single',
    allowCustom: true,
    allowYesNo: false,
    options: [
      { value: 'no_zone_shrink', label: 'No Zone Shrink' },
      { value: 'standard', label: 'Standard' },
      { value: 'custom', label: 'Custom' },
    ],
  },
  yesNo('event.vehicles', 'Vehicles'),
  {
    key: 'event.outOfZoneDamage',
    label: 'Out-of-zone Damage',
    type: 'single',
    allowCustom: true,
    allowYesNo: false,
    options: [
      { value: 'standard', label: 'Standard' },
      { value: 'high', label: 'High' },
      { value: 'custom', label: 'Custom' },
    ],
  },
  yesNo('event.highTierLootZone', 'High-tier Loot Zone'),
  yesNo('event.movingSafeZone', 'Moving Safe Zone'),
  yesNo('event.deathSpectate', 'Death Spectate'),
  yesNo('event.switchPositions', 'Switch Positions'),
  {
    key: 'event.blockEmulators',
    label: 'Block Emulators',
    type: 'single',
    allowCustom: true,
    allowYesNo: true,
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No' },
      { value: 'custom', label: 'Custom' },
    ],
  },
];

function yesNo(key: string, label: string): OptionCatalog {
  return {
    key,
    label,
    type: 'single',
    allowCustom: true,
    allowYesNo: true,
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No' },
      { value: 'custom', label: 'Custom' },
    ],
  };
}

/** Built-in configuration sections (admin can add/rename/reorder/disable custom ones). */
export const BUILT_IN_SECTIONS = [
  { id: 'basic', title: 'Basic Information', order: 0 },
  { id: 'schedule', title: 'Schedule', order: 1 },
  { id: 'gameMode', title: 'Game Mode', order: 2 },
  { id: 'maps', title: 'Map Selection', order: 3 },
  { id: 'team', title: 'Team Configuration', order: 4 },
  { id: 'gameplay', title: 'Gameplay Attributes', order: 5 },
  { id: 'rules', title: 'Gameplay Rules', order: 6 },
  { id: 'characterSkills', title: 'Character Skills', order: 7 },
  { id: 'voice', title: 'Voice Communication', order: 8 },
  { id: 'environment', title: 'Environment', order: 9 },
  { id: 'event', title: 'Event Gameplay Settings', order: 10 },
  { id: 'links', title: 'Links & Streaming', order: 11 },
  { id: 'eligibility', title: 'Eligibility & Capacity', order: 12 },
] as const;

export const DEFAULT_SQUAD_SIZE = 4;

/** Team sizes used to compute player counters from team registrations. */
export function playerCountForTeamSize(teamSize: number): number {
  return Math.max(1, Math.floor(teamSize));
}

/** Validates a value against a custom field definition type. Returns an error message or null. */
export function validateCustomFieldValue(
  type: CustomFieldType,
  value: unknown,
  options: string[],
  required: boolean,
): string | null {
  const isEmpty =
    value === undefined ||
    value === null ||
    value === '' ||
    (Array.isArray(value) && value.length === 0);
  if (isEmpty) return required ? 'This field is required' : null;

  switch (type) {
    case 'short_text':
    case 'long_text':
      if (typeof value !== 'string') return 'Must be text';
      if (value.length > 4000) return 'Text is too long';
      return null;
    case 'number': {
      const n = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(n)) return 'Must be a number';
      return null;
    }
    case 'yes_no':
      if (typeof value !== 'boolean' && value !== 'yes' && value !== 'no' && value !== 'true' && value !== 'false') {
        return 'Must be Yes or No';
      }
      return null;
    case 'dropdown':
      if (typeof value !== 'string') return 'Must be a single choice';
      if (options.length > 0 && !options.includes(value)) return 'Choose one of the available options';
      return null;
    case 'multi_select':
      if (!Array.isArray(value)) return 'Must be a list of choices';
      if (options.length > 0 && value.some((v) => typeof v !== 'string' || !options.includes(v))) {
        return 'Contains an invalid choice';
      }
      return null;
    case 'date':
      if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) return 'Must be a valid date';
      return null;
    case 'time':
      if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return 'Must be a valid time (HH:MM)';
      return null;
    case 'datetime':
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value) || Number.isNaN(Date.parse(value))) return 'Must be a valid date and time';
      return null;
    case 'url':
      if (typeof value !== 'string' || !/^(https?:\/\/|mailto:|tel:)/i.test(value)) return 'Must be a valid URL';
      return null;
    case 'image':
    case 'video':
      if (typeof value !== 'string' || !/^(https?:\/\/|\/uploads\/)/i.test(value)) return 'Must be a valid media URL';
      return null;
    default:
      return null;
  }
}

/**
 * Validates a full custom-values map against the current field definitions.
 * Unknown keys are ignored (forward compatibility when definitions change);
 * missing required fields are reported.
 */
export function validateCustomValues(
  definitions: { id: string; type: CustomFieldType; options: string[]; required: boolean; visible: boolean }[],
  values: Record<string, unknown>,
): { errors: { fieldId: string; message: string }[]; cleaned: Record<string, unknown> } {
  const errors: { fieldId: string; message: string }[] = [];
  const cleaned: Record<string, unknown> = {};
  for (const def of definitions) {
    const value = values[def.id];
    const message = validateCustomFieldValue(def.type, value, def.options, def.required && def.visible);
    if (message) errors.push({ fieldId: def.id, message });
    else if (value !== undefined) cleaned[def.id] = value;
  }
  return { errors, cleaned };
}

/** Zod helper for the match custom values map. */
export const CustomValuesSchema = z.record(z.string().max(64), z.unknown());