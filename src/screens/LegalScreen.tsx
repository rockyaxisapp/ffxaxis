import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EsportsScaffold } from '../components/esports/EsportsScaffold';
import { colors, radius, spacing, typography } from '../theme/tokens';

const PRIVACY_SECTIONS: { heading: string; body: string }[] = [
  {
    heading: 'Information we collect',
    body:
      'FFx Axis stores the account details you provide: your name, username, email, profile picture, Free Fire in-game name (IGN), Free Fire UID, game region and optional gaming preferences such as gender and custom HUD code. We also store your team membership, match registrations, chat messages and posts you create.',
  },
  {
    heading: 'How we use your information',
    body:
      'Your profile information is used to show your public player profile, team rosters, match registrations and leaderboards. Player usernames, IGN and UID are shown on team cards, match registration lists and match results as required by the eSports features. We never sell your personal data.',
  },
  {
    heading: 'Public profile',
    body:
      'Your username, display name, profile picture, Free Fire IGN, UID, bio, team and match participation are visible to other signed-in FFx Axis users. Your email, phone and contact details are never shown publicly.',
  },
  {
    heading: 'Private data and credentials',
    body:
      'Match room credentials are encrypted at rest and are only shown to confirmed registered teams after an administrator releases them. Chat messages are visible only to the participants of that conversation.',
  },
  {
    heading: 'Your choices',
    body:
      'You can edit your profile at any time from Edit Profile, and delete your posts or leave teams. You can delete your account directly inside the app: App Settings → Account Settings → Delete account. You will be asked to confirm your identity before your account and personal data are permanently erased.',
  },
  {
    heading: 'Account deletion and data retention',
    body:
      'Deleting your account removes your login, profile, game name (IGN) and game UID, profile picture and uploaded media, team membership (team leadership is handed to another member if you are the leader), match registrations and saved matches, private messages, notifications, device push tokens, nearby-player location and other personal records. Shared records such as match results are kept without your personal details. If you cannot access the app, you can request deletion through the web page at the FFx Axis account-deletion URL (published in the Play Store listing) or through Help & Support. Deletion requests are processed within 30 days.',
  },
  {
    heading: 'Security',
    body:
      'We use server-side authentication, encrypted sessions, access controls and audit logs. Passwords are handled by Firebase Authentication and are never stored by the app.',
  },
  {
    heading: 'Children',
    body:
      'FFx Axis is intended for Free Fire players aged 13 and above. If you believe a child has provided personal information, please contact us so we can remove it.',
  },
  {
    heading: 'Contact',
    body:
      'For privacy questions or data requests, reach us through the Help & Support section inside the app.',
  },
];

const TERMS_SECTIONS: { heading: string; body: string }[] = [
  { heading: 'Using FFx Axis', body: 'FFx Axis is a Free Fire community platform. Do not use it to harass, spam, cheat or share illegal content. Accounts that violate our rules may be restricted or banned.' },
  { heading: 'Teams and matches', body: 'You may belong to one active team at a time. Team leaders are responsible for their roster. Match registrations and results are managed by FFx Axis administrators.' },
  { heading: 'User content', body: 'You are responsible for the content you post. FFx Axis administrators may remove content or accounts that break our rules.' },
  { heading: 'Changes', body: 'We may update these terms and this policy. Continued use of the app means you accept the updated version.' },
];

/**
 * Legal screen — Privacy Policy + Terms of Service (required for the Play Store).
 * variant: 'privacy' | 'terms'
 */
export default function LegalScreen({ variant }: { variant: 'privacy' | 'terms' }) {
  const isPrivacy = variant === 'privacy';
  const sections = isPrivacy ? PRIVACY_SECTIONS : TERMS_SECTIONS;
  return (
    <EsportsScaffold
      title={isPrivacy ? 'Privacy Policy' : 'Terms & Conditions'}
      subtitle={`FFx Axis · Last updated December 2026`}
      leadingIcon={isPrivacy ? 'shield-checkmark-outline' : 'document-text-outline'}
    >
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.intro}>
          <View style={styles.introIcon}>
            <Ionicons name={isPrivacy ? 'lock-closed' : 'document-text'} size={20} color={colors.primaryBright} />
          </View>
          <Text style={styles.introText}>
            {isPrivacy
              ? 'This Privacy Policy explains what information FFx Axis collects, how it is used and the choices you have. By using FFx Axis you agree to this policy.'
              : 'These terms govern your use of the FFx Axis application and its community features.'}
          </Text>
        </View>
        {sections.map((s, i) => (
          <View key={s.heading} style={styles.section}>
            <View style={styles.sectionHead}>
              <View style={styles.sectionNum}>
                <Text style={styles.sectionNumText}>{i + 1}</Text>
              </View>
              <Text style={styles.sectionTitle}>{s.heading}</Text>
            </View>
            <Text style={styles.sectionBody}>{s.body}</Text>
          </View>
        ))}
        <Text style={styles.footer}>© 2026 FFx Axis. All rights reserved.</Text>
      </ScrollView>
    </EsportsScaffold>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
  intro: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, backgroundColor: 'rgba(30, 144, 255, 0.08)', borderWidth: 1, borderColor: 'rgba(56, 182, 255, 0.25)', borderRadius: radius.lg, padding: spacing.md },
  introIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  introText: { flex: 1, color: colors.textMuted, fontSize: 12.5, fontWeight: '600', lineHeight: 18 },
  section: { backgroundColor: 'rgba(13, 17, 25, 0.94)', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.surfaceBorder, padding: spacing.lg, gap: spacing.sm },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  sectionNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  sectionNumText: { color: colors.primaryBright, fontSize: 11, fontWeight: '800' },
  sectionTitle: { flex: 1, color: colors.text, fontSize: typography.body.fontSize, fontWeight: '800' },
  sectionBody: { color: colors.textMuted, fontSize: 13, fontWeight: '500', lineHeight: 20 },
  footer: { color: colors.textFaint, fontSize: 11, fontWeight: '600', textAlign: 'center', marginTop: spacing.sm },
});