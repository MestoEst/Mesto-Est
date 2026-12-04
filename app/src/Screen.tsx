import { type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { theme } from './theme';

export function Screen({ title, children }: { title: string; children: ReactNode }) {
  return <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <Text accessibilityRole="header" style={styles.title}>{title}</Text>{children}
  </ScrollView>;
}
export function Pending({ title, description }: { title: string; description: string }) {
  return <Screen title={title}>
    <View style={styles.card}>
      <Text style={styles.tag}>В разработке</Text>
      <Text style={styles.body}>{description}</Text>
      <Text style={styles.muted}>Этот экран пока не выполняет реальные операции.</Text>
    </View>
  </Screen>;
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.background },
  content: { padding: 16, paddingBottom: 24, gap: 14 },
  title: { fontSize: 26, fontWeight: '600', letterSpacing: -0.9, color: theme.ink },
  card: { backgroundColor: theme.surface, borderRadius: theme.radius, borderWidth: 1, borderColor: theme.line, padding: 16, gap: 12 },
  tag: { color: theme.ink, backgroundColor: theme.accentTint, alignSelf: 'flex-start', borderRadius: theme.pill, paddingVertical: 4, paddingHorizontal: 11, fontSize: 12, fontWeight: '500' },
  body: { fontSize: 16, color: theme.ink, lineHeight: 24 },
  muted: { color: theme.muted, fontSize: 13, lineHeight: 19 },
});
