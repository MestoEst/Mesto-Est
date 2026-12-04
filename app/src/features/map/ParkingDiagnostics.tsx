import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Screen } from '../../Screen';
import { fetchParkingSummary, type ParkingSummary } from '../../api/spots';
import { theme } from '../../theme';
import { ActionButton } from '../../ui/ActionButton';

export default function ParkingDiagnostics() {
  const [attempt, setAttempt] = useState(0);
  const [summary, setSummary] = useState<ParkingSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setSummary(null); setError(null);
    const timeout = setTimeout(() => { controller.abort(); if (active) setError('Сервер не ответил вовремя'); }, 10000);
    fetchParkingSummary(process.env.EXPO_PUBLIC_API_URL, controller.signal)
      .then(data => { if (active && !controller.signal.aborted) setSummary(data); })
      .catch((e: unknown) => { if (active && !controller.signal.aborted) setError(e instanceof Error ? e.message : 'Нет связи с сервером'); })
      .finally(() => clearTimeout(timeout));
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [attempt]);
  return <Screen title="Карта Новой Боровой">
    <Text style={styles.text}>Проверка подключения к Django.</Text>
    {!summary && !error && <ActivityIndicator accessibilityLabel="Загрузка парковочных данных" />}
    {error && <Text accessibilityRole="alert" style={styles.text}>{error}</Text>}
    {summary && <View style={styles.panel}>
      <Text style={styles.text}>Мест: {summary.places} · Зон: {summary.zones}</Text>
      <Text style={styles.text}>Последняя отметка свободно: {summary.observedFree}</Text>
      <Text style={styles.text}>Последняя отметка занято: {summary.observedOccupied}</Text>
      <Text style={styles.text}>Нет наблюдений: {summary.unknown}</Text>
      <Text style={styles.text}>Отметки могут устареть и не гарантируют доступность.</Text>
    </View>}
    <ActionButton label="Обновить" onPress={() => setAttempt(n => n + 1)} />
  </Screen>;
}
const styles = StyleSheet.create({text:{fontSize:16,color:theme.ink,lineHeight:24},panel:{padding:16,gap:8,backgroundColor:theme.surface,borderRadius:theme.radius,borderWidth:1,borderColor:theme.line}});
