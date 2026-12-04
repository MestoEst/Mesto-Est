import { StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';

export function Brand() {
  return <View style={styles.row} accessible accessibilityLabel="Место есть">
    <View style={styles.dot} />
    <Text style={styles.wordmark}>место есть</Text>
  </View>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { width: 11, height: 11, borderRadius: 6, backgroundColor: theme.accent, borderWidth: 2, borderColor: theme.ink },
  wordmark: { color: theme.ink, fontSize: 21, fontWeight: '700', letterSpacing: -0.8 },
});
