import { z } from 'zod';
export const TEAMMATE_SLOTS = ['duo', 'squad'];
export const TEAMMATE_PLAYER_TYPES = ['custom', 'full_map', 'cs_rank', 'all'];
export const TEAMMATE_PLAY_STYLES = ['casual', 'dynamic_duo', 'friendship', 'team'];
export const CreateTeammateRequestSchema = z.object({
    slot: z.enum(TEAMMATE_SLOTS),
    playerType: z.enum(TEAMMATE_PLAYER_TYPES),
    playStyle: z.enum(TEAMMATE_PLAY_STYLES),
    aboutMe: z.string().trim().max(500).default(''),
    requirements: z.string().trim().max(500).default(''),
}).strict();
export const TeammateFeedQuerySchema = z.object({
    search: z.string().trim().min(2).max(100).optional(),
    cursor: z.string().trim().max(1024).optional(),
}).strict();
export const TeammateMineQuerySchema = z.object({
    cursor: z.string().trim().max(1024).optional(),
}).strict();
export const TeammateRequestIdSchema = z.string().trim().min(1).max(128);
//# sourceMappingURL=teammate_schemas.js.map