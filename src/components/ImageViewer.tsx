import { useState } from 'react';
import { Dimensions, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, radius, spacing } from '../theme/tokens';

/**
 * Full-screen in-app image viewer (zoom-friendly via the system image viewer for
 * pinch, plus a close button). Used for chat image attachments, post images and
 * any image URL — so tapping an image shows the picture instead of opening the
 * raw URL in the browser.
 */
export function ImageViewer({
  uri,
  visible,
  onClose,
  title,
}: {
  uri: string | null;
  visible: boolean;
  onClose: () => void;
  title?: string;
}) {
  const { width, height } = Dimensions.get('window');
  return (
    <Modal visible={visible && !!uri} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.topBar} pointerEvents="box-none">
          <Text style={styles.title} numberOfLines={1}>{title ?? 'Image'}</Text>
          <Pressable onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close image viewer">
            <Ionicons name="close" size={24} color={colors.white} />
          </Pressable>
        </View>
        {uri ? (
          <Image
            source={{ uri }}
            style={{ width: width - spacing.md * 2, height: height * 0.78, borderRadius: radius.lg }}
            resizeMode="contain"
          />
        ) : null}
      </View>
    </Modal>
  );
}

/** Hook helper: `const viewer = useImageViewer(); viewer.open(uri)` + `viewer.modal`. */
export function useImageViewer() {
  const [state, setState] = useState<{ uri: string; title?: string } | null>(null);
  const modal = (
    <ImageViewer uri={state?.uri ?? null} visible={!!state} title={state?.title} onClose={() => setState(null)} />
  );
  return {
    open: (uri: string, title?: string) => setState({ uri, title }),
    close: () => setState(null),
    modal,
  };
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'rgba(0,0,0,0.94)', alignItems: 'center', justifyContent: 'center' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingTop: 48,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: { color: colors.white, fontWeight: '700', fontSize: 15, flex: 1, marginRight: spacing.md },
  closeBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
});