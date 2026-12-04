import { Pressable, StyleSheet, Text } from 'react-native';
import { theme } from '../theme';

export function ActionButton({ label, onPress, compact = false }: { label: string; onPress: () => void; compact?: boolean }) {
  return <Pressable accessibilityRole="button" onPress={onPress}
    style={({ pressed }) => [styles.base, compact && styles.compact, pressed && styles.pressed]}>
    <Text style={styles.label}>{label}</Text>
  </Pressable>;
}
const styles = StyleSheet.create({
  base: { minHeight: 54, borderRadius: theme.pill, backgroundColor: theme.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  compact: { minHeight: 44, alignSelf: 'flex-start' },
  label: { color: theme.ink, fontSize: 15, fontWeight: '600', textAlign: 'center' },
  pressed: { opacity: 0.8 },
});
