import { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, radius, spacing, typography } from '../theme/tokens';

type IoniconName = keyof typeof Ionicons.glyphMap;

interface TextFieldProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  error?: string;
  hint?: string;
  icon?: IoniconName;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  autoComplete?: 'email' | 'password' | 'username' | 'name' | 'off';
  textContentType?: 'emailAddress' | 'password' | 'username' | 'name' | 'none';
  secureTextEntry?: boolean;
  maxLength?: number;
  editable?: boolean;
  multiline?: boolean;
  delay?: boolean;
  style?: StyleProp<ViewStyle>;
  rightElement?: React.ReactNode;
}

/** Labeled text input with inline validation error and optional leading icon. */
export function TextField({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  hint,
  icon,
  keyboardType = 'default',
  autoCapitalize = 'none',
  autoComplete = 'off',
  textContentType,
  secureTextEntry = false,
  maxLength,
  editable = true,
  multiline = false,
  style,
  rightElement,
}: TextFieldProps) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={[styles.fieldWrapper, style]}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={[
          styles.inputRow,
          focused && styles.inputFocused,
          error ? styles.inputErrored : null,
          !editable ? { opacity: 0.55 } : null,
          multiline ? { minHeight: 96, alignItems: 'flex-start', paddingTop: spacing.md } : null,
        ]}
      >
        {icon ? <Ionicons name={icon} size={18} color={colors.textMuted} /> : null}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          placeholderTextColor={colors.textFaint}
          style={[styles.input, multiline ? { minHeight: 76, textAlignVertical: 'top' } : null]}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          autoComplete={autoComplete}
          textContentType={textContentType}
          secureTextEntry={secureTextEntry}
          maxLength={maxLength}
          editable={editable}
          multiline={multiline}
        />
        {rightElement}
      </View>
      {error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : hint ? (
        <Text style={styles.hintText}>{hint}</Text>
      ) : null}
    </View>
  );
}

interface PasswordFieldProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  error?: string;
  hint?: string;
  placeholder?: string;
  autoComplete?: 'password' | 'off';
  textContentType?: 'password';
  maxLength?: number;
}

/** Password input with a show/hide eye toggle. */
export function PasswordField({
  label,
  value,
  onChangeText,
  error,
  hint,
  placeholder = '••••••••',
  autoComplete = 'password',
  textContentType = 'password',
  maxLength,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);

  return (
    <TextField
      label={label}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      error={error}
      hint={hint}
      icon="lock-closed-outline"
      secureTextEntry={!visible}
      autoComplete={autoComplete}
      textContentType={textContentType}
      maxLength={maxLength}
      rightElement={
        <Pressable
          onPress={() => setVisible((v) => !v)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={visible ? 'Hide password' : 'Show password'}
        >
          <Ionicons
            name={visible ? 'eye-off-outline' : 'eye-outline'}
            size={20}
            color={colors.textMuted}
          />
        </Pressable>
      }
    />
  );
}

interface SelectFieldProps {
  label: string;
  value: string;
  options: readonly string[];
  onSelect: (value: string) => void;
  placeholder?: string;
  error?: string;
  icon?: IoniconName;
}

/** Dropdown-style selector implemented as a modal list (reliable on Android). */
export function SelectField({
  label,
  value,
  options,
  onSelect,
  placeholder = 'Select an option',
  error,
  icon,
}: SelectFieldProps) {
  const [open, setOpen] = useState(false);

  return (
    <View style={styles.fieldWrapper}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        style={[styles.inputRow, error ? styles.inputErrored : null]}
      >
        {icon ? <Ionicons name={icon} size={18} color={colors.textMuted} /> : null}
        <Text style={[styles.selectText, !value && { color: colors.textFaint }]} numberOfLines={1}>
          {value || placeholder}
        </Text>
        <Ionicons name="chevron-down" size={18} color={colors.textMuted} />
      </Pressable>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setOpen(false)}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>{label}</Text>
            <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={false}>
              {options.map((option) => {
                const selected = option === value;
                return (
                  <Pressable
                    key={option}
                    style={[styles.optionRow, selected && styles.optionRowSelected]}
                    onPress={() => {
                      onSelect(option);
                      setOpen(false);
                    }}
                  >
                    <Text style={[styles.optionText, selected && { color: colors.primaryBright }]}>
                      {option}
                    </Text>
                    {selected ? (
                      <Ionicons name="checkmark" size={18} color={colors.primaryBright} />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

/** Terms acceptance checkbox with an error slot. */
export function CheckboxField({
  checked,
  onToggle,
  label,
  error,
}: {
  checked: boolean;
  onToggle: () => void;
  label: string;
  error?: string;
}) {
  return (
    <View>
      <Pressable
        onPress={onToggle}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        style={styles.checkboxRow}
      >
        <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
          {checked ? <Ionicons name="checkmark" size={16} color={colors.white} /> : null}
        </View>
        <Text style={styles.checkboxLabel}>{label}</Text>
      </Pressable>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fieldWrapper: { gap: 6 },
  label: {
    color: colors.textMuted,
    fontSize: typography.small.fontSize,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
  },
  inputFocused: { borderColor: colors.primary },
  inputErrored: { borderColor: colors.danger },
  input: {
    flex: 1,
    color: colors.text,
    fontSize: typography.body.fontSize,
    paddingVertical: 0,
  },
  selectText: {
    flex: 1,
    color: colors.text,
    fontSize: typography.body.fontSize,
  },
  errorText: {
    color: colors.danger,
    fontSize: typography.small.fontSize,
    fontWeight: '500',
  },
  hintText: {
    color: colors.textFaint,
    fontSize: typography.small.fontSize,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  modalSheet: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.lg,
  },
  modalTitle: {
    color: colors.text,
    fontSize: typography.heading.fontSize,
    fontWeight: '700',
    marginBottom: spacing.md,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
  },
  optionRowSelected: { backgroundColor: colors.primarySoft },
  optionText: {
    color: colors.text,
    fontSize: typography.body.fontSize,
    fontWeight: '500',
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  checkboxLabel: {
    flex: 1,
    color: colors.text,
    fontSize: typography.small.fontSize,
    lineHeight: typography.small.lineHeight,
  },
});
