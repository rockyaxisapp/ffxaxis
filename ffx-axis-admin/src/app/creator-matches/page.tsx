import { redirect } from 'next/navigation';

export default function CreatorMatchesAdminPage() {
  redirect('/matches?section=creator-matches');
}
