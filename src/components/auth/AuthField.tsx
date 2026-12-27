import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, font, radius, spacing } from '../../theme/tokens';

type IoniconName = keyof typeof Ionicons.glyphMap;

interface AuthFieldProps {
  icon: IoniconName;
  placeholder: string;
  value: string;
  onChangeText: (value: string) => void;
  error?: string;
  compact?: boolean;
  secure?: boolean;
  toggleSecure?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: 'none' | 'words' | 'sentences' | 'characters';
  autoComplete?: 'email' | 'password' | 'username' | 'name' | 'off';
  textContentType?: 'emailAddress' | 'password' | 'username' | 'name' | 'none';
  maxLength?: number;
  rightIcon?: IoniconName;
  onRightPress?: () => void;
  editable?: boolean;
  multiline?: boolean;
  /** Optional small label rendered above the field. */
  label?: string;
}

/**
 * Reference-style input: dark rounded box, icon, divider line, placeholder,
 * optional trailing action. Matches `login page img` / `register page img`.
 */
export function AuthField({
  icon,
  placeholder,
  value,
  onChangeText,
  error,
  compact = false,
  secure = false,
  toggleSecure = false,
  keyboardType = 'default',
  autoCapitalize = 'none',
  autoComplete = 'off',
  textContentType,
  maxLength,
  rightIcon,
  onRightPress,
  editable = true,
  multiline = false,
  label,
}: AuthFieldProps) {
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(secure || toggleSecure);

  const trailing = toggleSecure ? (hidden ? 'eye-off-outline' : 'eye-outline') : rightIcon;
  const onTrailingPress = toggleSecure ? () => setHidden((h) => !h) : onRightPress;

  return (
    <View style={styles.wrap}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View
        style={[
          styles.box,
          compact && styles.boxCompact,
          multiline && styles.boxMultiline,
          focused && styles.boxFocused,
          error ? styles.boxErrored : null,
          !editable && styles.boxDisabled,
        ]}
      >
        <Ionicons
          name={icon}
          size={compact ? 18 : 20}
          color={focused ? colors.authBlue : colors.authLabel}
          style={[styles.icon, multiline && styles.iconMultiline]}
        />
        <View style={[styles.divider, compact && styles.dividerCompact]} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.authPlaceholder}
          style={[styles.input, compact && styles.inputCompact, multiline && styles.inputMultiline, !editable && { color: colors.authPlaceholder }]}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          secureTextEntry={toggleSecure ? hidden : secure}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          autoComplete={autoComplete}
          textContentType={textContentType}
          maxLength={maxLength}
          editable={editable}
          multiline={multiline}
          textAlignVertical={multiline ? 'top' : 'center'}
        />
        {trailing ? (
          <Pressable onPress={onTrailingPress} hitSlop={10} accessibilityRole="button">
            <Ionicons name={trailing} size={compact ? 18 : 20} color={colors.authPlaceholder} />
          </Pressable>
        ) : null}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

interface AuthSelectFieldProps {
  icon: IoniconName;
  placeholder: string;
  value: string;
  onPress: () => void;
  error?: string;
  compact?: boolean;
  trailingIcon?: IoniconName;
}

/** Pressable dropdown field with the same reference styling. */
export function AuthSelectField({
  icon,
  placeholder,
  value,
  onPress,
  error,
  compact = false,
  trailingIcon = 'chevron-down',
}: AuthSelectFieldProps) {
  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        style={[
          styles.box,
          compact && styles.boxCompact,
          error ? styles.boxErrored : null,
        ]}
      >
        <Ionicons name={icon} size={compact ? 18 : 20} color={colors.authLabel} style={styles.icon} />
        <View style={[styles.divider, compact && styles.dividerCompact]} />
        <Text
          style={[
            styles.selectText,
            compact && styles.inputCompact,
            !value && { color: colors.authPlaceholder },
          ]}
          numberOfLines={1}
        >
          {value || placeholder}
        </Text>
        <Ionicons name={trailingIcon} size={compact ? 18 : 20} color={colors.authPlaceholder} />
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 5 },
  label: {
    color: colors.authMuted,
    fontFamily: font.semibold,
    fontSize: 12,
    marginLeft: 4,
  },
  boxDisabled: { opacity: 0.7 },
  boxMultiline: {
    height: undefined,
    minHeight: 96,
    alignItems: 'flex-start',
    paddingTop: 10,
    paddingBottom: 10,
  },
  iconMultiline: { marginTop: 2 },
  inputMultiline: { minHeight: 72, paddingTop: 0 },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(94, 112, 222, 0.4)',
    backgroundColor: 'rgba(12, 18, 42, 0.94)',
    paddingHorizontal: spacing.lg,
  },
  boxCompact: {
    height: 36,
    borderColor: 'rgba(105, 105, 210, 0.34)',
    backgroundColor: 'rgba(12, 16, 40, 0.96)',
    paddingHorizontal: spacing.md,
  },
  boxFocused: { borderColor: colors.authBlue, backgroundColor: 'rgba(10, 18, 40, 0.98)' },
  boxErrored: { borderColor: colors.danger },
  icon: { marginRight: spacing.md },
  divider: {
    width: StyleSheet.hairlineWidth,
    height: 24,
    backgroundColor: 'rgba(255,255,255,0.18)',
    marginRight: spacing.md,
  },
  dividerCompact: { height: 20 },
  input: {
    flex: 1,
    color: colors.white,
    fontFamily: font.medium,
    fontSize: 15,
    paddingVertical: 0,
  },
  inputCompact: { fontSize: 14 },
  selectText: {
    flex: 1,
    color: colors.white,
    fontFamily: font.medium,
    fontSize: 15,
  },
  error: {
    color: colors.danger,
    fontFamily: font.medium,
    fontSize: 12,
    marginLeft: 4,
  },
});
