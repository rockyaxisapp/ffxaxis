import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, font, radius, spacing } from '../theme/tokens';

export interface AppDialogButton {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
}

type DialogContextValue = {
  showDialog: (title: string, message?: string, buttons?: AppDialogButton[]) => void;
};

interface DialogState {
  title: string;
  message?: string;
  buttons: AppDialogButton[];
}

const DialogContext = createContext<DialogContextValue | null>(null);

export function useAppDialog(): DialogContextValue {
  const context = useContext(DialogContext);
  if (!context) throw new Error('useAppDialog must be used within AppDialogProvider');
  return context;
}

export function AppDialogProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<DialogState | null>(null);

  const showDialog = useCallback((title: string, message?: string, buttons?: AppDialogButton[]) => {
    setDialog({
      title,
      message,
      buttons: buttons?.length ? buttons : [{ text: 'OK' }],
    });
  }, []);
  const contextValue = useMemo(() => ({ showDialog }), [showDialog]);

  const closeDialog = useCallback(() => setDialog(null), []);
  const destructive = dialog?.buttons.some((button) => button.style === 'destructive') ?? false;
  const verticalActions = (dialog?.buttons.length ?? 0) > 2;

  const handleAction = (button: AppDialogButton) => {
    closeDialog();
    button.onPress?.();
  };

  return (
    <DialogContext.Provider value={contextValue}>
      {children}
      <Modal
        visible={dialog !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {
          const cancel = dialog?.buttons.find((button) => button.style === 'cancel');
          if (cancel) handleAction(cancel);
          else closeDialog();
        }}
      >
        <View style={styles.overlay}>
          <View
            style={styles.card}
            accessibilityViewIsModal
            accessibilityLabel={dialog?.title}
          >
            <View style={[styles.iconWrap, destructive && styles.destructiveIconWrap]}>
              <Ionicons
                name={destructive ? 'alert-circle-outline' : 'information-circle-outline'}
                size={27}
                color={destructive ? colors.danger : colors.primaryBright}
              />
            </View>
            <Text style={styles.title} accessibilityRole="header">
              {dialog?.title}
            </Text>
            {dialog?.message ? (
              <ScrollView style={styles.messageScroll} showsVerticalScrollIndicator={false}>
                <Text style={styles.message}>{dialog.message}</Text>
              </ScrollView>
            ) : null}
            <View style={[styles.actions, verticalActions && styles.actionsVertical]}>
              {dialog?.buttons.map((button, index) => {
                const subtle = verticalActions || button.style === 'cancel';
                return (
                  <Pressable
                    key={`${button.text}-${index}`}
                    onPress={() => handleAction(button)}
                    style={({ pressed }) => [
                      styles.actionButton,
                      verticalActions && styles.actionButtonVertical,
                      button.style === 'destructive'
                        ? styles.destructiveButton
                        : subtle
                          ? styles.subtleButton
                          : styles.primaryButton,
                      pressed && styles.actionPressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={button.text}
                  >
                    <Text
                      style={[
                        styles.actionText,
                        button.style === 'destructive'
                          ? styles.destructiveText
                          : subtle
                            ? styles.subtleText
                            : styles.primaryText,
                      ]}
                    >
                      {button.text}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      </Modal>
    </DialogContext.Provider>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  card: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '85%',
    alignItems: 'center',
    padding: spacing.xl,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: 'rgba(56, 182, 255, 0.24)',
    backgroundColor: colors.surfaceRaised,
    shadowColor: colors.black,
    shadowOpacity: 0.38,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 14 },
    elevation: 18,
  },
  iconWrap: {
    width: 54,
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
  },
  destructiveIconWrap: { backgroundColor: colors.dangerSoft },
  title: {
    color: colors.text,
    fontFamily: font.bold,
    fontSize: 18,
    textAlign: 'center',
  },
  messageScroll: {
    width: '100%',
    flexGrow: 0,
    maxHeight: 180,
    marginTop: spacing.sm,
  },
  message: {
    color: colors.textMuted,
    fontFamily: font.regular,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
  },
  actions: {
    width: '100%',
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  actionsVertical: { flexDirection: 'column' },
  actionButton: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  actionButtonVertical: { width: '100%', flex: 0 },
  primaryButton: { backgroundColor: colors.primary, borderColor: colors.primary },
  subtleButton: { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
  destructiveButton: { backgroundColor: colors.dangerSoft, borderColor: 'rgba(255, 77, 106, 0.3)' },
  actionPressed: { opacity: 0.78 },
  actionText: { fontFamily: font.semibold, fontSize: 13, textAlign: 'center' },
  primaryText: { color: colors.white },
  subtleText: { color: colors.text },
  destructiveText: { color: colors.danger },
});
