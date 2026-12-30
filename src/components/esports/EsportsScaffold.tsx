import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ChatBackground } from '../ChatBackground';
import { colors, radius, spacing, typography } from '../../theme/tokens';

/**
 * Shared scaffold for every Esports Teams screen: app background, safe area,
 * premium gradient header with a working back button, title/subtitle and an
 * optional trailing action.
 */
export function EsportsScaffold({
  title,
  subtitle,
  trailing,
  children,
  onBack,
  leadingIcon = 'trophy-outline',
}: {
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
  children: ReactNode;
  onBack?: () => void;
  leadingIcon?: keyof typeof Ionicons.glyphMap;
}) {
  const navigation = useNavigation<NavigationProp<Record<string, object | undefined>>>();
  const handleBack = () => {
    if (onBack) {
      onBack();
      return;
    }
    if (navigation.canGoBack()) navigation.goBack();
  };

  return (
    <ChatBackground>
      <SafeAreaView style={styles.root} edges={['top']}>
        <LinearGradient
          colors={['rgba(24, 75, 135, 0.62)', 'rgba(11, 18, 33, 0.96)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.header}
        >
          <Pressable
            onPress={handleBack}
            hitSlop={10}
            style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={22} color={colors.white} />
          </Pressable>
          <LinearGradient
            colors={['#38B6FF', '#1E67D7']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.headerIcon}
          >
            <Ionicons name={leadingIcon} size={22} color={colors.white} />
          </LinearGradient>
          <View style={styles.headerCopy}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={styles.headerSub} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          {trailing ? <View style={styles.headerTrailing}>{trailing}</View> : null}
        </LinearGradient>
        <View style={styles.body}>{children}</View>
      </SafeAreaView>
    </ChatBackground>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(82, 171, 255, 0.32)',
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    backgroundColor: 'rgba(5, 10, 20, 0.32)',
  },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  headerCopy: { flex: 1, gap: 1 },
  headerTitle: { color: '#F6FAFF', fontSize: 17.5, fontWeight: '800', letterSpacing: 0.2 },
  headerSub: { color: '#B9D9F3', fontSize: typography.tiny.fontSize, fontWeight: '600' },
  headerTrailing: { alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1 },
});