import { MatchBrowser } from '../components/matches/MatchBrowser';

/**
 * Competitive Matches — Fun Matches, Tournaments, Giveaways, Private Matches
 * and any admin-created competition types. Uses the same shared match card and
 * match details design as eSports Matches, with advanced filtering.
 */
export default function CompetitiveMatchesScreen() {
  return (
    <MatchBrowser
      classification="competitive"
      title="Competitive Matches"
      subtitle="Fun matches · Tournaments · Giveaways · Private"
      leadingIcon="trophy-outline"
      advancedFilters
    />
  );
}