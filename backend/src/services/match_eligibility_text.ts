import type { MatchEligibility } from '../schemas/match_schemas.js';

/**
 * Human-readable eligibility requirements for the match details page.
 * Pure and reusable (works for any competition type).
 */
export function describeEligibility(
  eligibility: MatchEligibility,
  categoryNames: Map<string, string>,
  teamSize: number,
): string[] {
  const out: string[] = [];
  if (eligibility.allTeams) {
    out.push('Open to all active teams');
  } else if (eligibility.categoryIds.length > 0) {
    const names = eligibility.categoryIds.map((id) => categoryNames.get(id) ?? id);
    out.push(`Teams from: ${names.join(', ')}`);
  }
  if (eligibility.minTeamRanking !== null && eligibility.minTeamRanking > 0) {
    out.push(`Team rank: #${eligibility.minTeamRanking} or better`);
  }
  if (eligibility.maxTeamRanking !== null && eligibility.maxTeamRanking > 0) {
    out.push(`Team rank: up to #${eligibility.maxTeamRanking}`);
  }
  if (eligibility.minTeamMembers !== null) {
    out.push(`Minimum ${eligibility.minTeamMembers} active players`);
  }
  if (eligibility.maxTeamMembers !== null) {
    out.push(`Maximum ${eligibility.maxTeamMembers} active players`);
  }
  if (eligibility.requireFreeFireProfile) {
    out.push('All members need a complete Free Fire profile (IGN + UID)');
  }
  if (eligibility.allowlistTeamIds.length > 0) {
    out.push(`Invitation-only: ${eligibility.allowlistTeamIds.length} selected team${eligibility.allowlistTeamIds.length === 1 ? '' : 's'}`);
  }
  if (eligibility.blocklistTeamIds.length > 0) {
    out.push(`${eligibility.blocklistTeamIds.length} team${eligibility.blocklistTeamIds.length === 1 ? '' : 's'} blocked`);
  }
  if (!eligibility.minTeamMembers && !eligibility.maxTeamMembers) {
    out.push(`Squad of ${teamSize} players required`);
  }
  if (eligibility.customRequirements) {
    out.push(eligibility.customRequirements);
  }
  return out;
}