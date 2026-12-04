import Svg, { Circle, Path, Rect } from 'react-native-svg';
import type { TabIconName } from '../tabs';

// Ported from the project's original frontend/ts/core/util.ts icons.
export function TabIcon({ name, color }: { name: TabIconName; color: string }) {
  const stroke = { stroke: color, strokeWidth: 1.8, fill: 'none' as const, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return <Svg width={20} height={20} viewBox="0 0 24 24" accessible={false}>
    {name === 'pin' && <><Path {...stroke} d="M12 21s-6.5-5.4-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.6 12 21 12 21z" /><Circle {...stroke} cx={12} cy={10.5} r={2.3} /></>}
    {name === 'cal' && <><Rect {...stroke} x={4} y={5} width={16} height={14} rx={3} /><Path {...stroke} d="M8 3v4M16 3v4M4 10h16" /></>}
    {name === 'plus' && <><Circle {...stroke} cx={12} cy={12} r={8} /><Path {...stroke} d="M12 8v8M8 12h8" /></>}
    {name === 'user' && <><Circle {...stroke} cx={12} cy={8} r={3.5} /><Path {...stroke} d="M5 20c1-4 4-5.5 7-5.5s6 1.5 7 5.5" /></>}
  </Svg>;
}
