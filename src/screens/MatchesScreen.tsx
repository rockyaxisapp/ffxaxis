import { MatchBrowser } from '../components/matches/MatchBrowser';

/**
 * eSports Matches — only eSports competitions (Normal, MTN, HTN, True Adam,
 * Nepal Best and other admin-created eSports categories). Uses the shared
 * match card and details; Fun Matches / Tournaments / Giveaways / Private
 * matches appear in Competitive Matches instead.
 */
export default function MatchesScreen() {
  return (
    <MatchBrowser
      classification="esports"
      title="Esports Matches"
      subtitle="Register your squad · Win glory"
      leadingIcon="calendar-outline"
    />
  );
}