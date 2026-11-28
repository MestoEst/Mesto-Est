interface MestoBonusCoupon { id: string; partner: string; offer: string; code: string; at: string; }
interface MestoBonusData { pts: number; coupons: MestoBonusCoupon[]; seen: Record<string, number>; day: {date: string; n: number}; last: number; }
interface MestoBonusAward { pts: number; why?: 'cool' | 'fast' | 'cap' | 'far'; cool?: boolean; }
