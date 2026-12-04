import { type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { theme } from './theme';

export function Screen({ title, children }: { title: string; children: ReactNode }) {
  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <Text style={styles.brand}>МЕСТО ЕСТЬ</Text><Text style={styles.title}>{title}</Text>{children}
  </ScrollView>;
}
export function Pending({ title, description }: { title: string; description: string }) {
  return <Screen title={title}><Text style={styles.body}>{description}</Text><Text style={styles.body}>Этот экран пока не выполняет реальные операции.</Text></Screen>;
}
const styles = StyleSheet.create({page:{flex:1,backgroundColor:theme.background}, content:{padding:24,gap:16},brand:{fontSize:14,fontWeight:'700',color:theme.muted},title:{fontSize:30,fontWeight:'700',color:theme.ink},body:{fontSize:16,color:theme.ink,lineHeight:24}});
