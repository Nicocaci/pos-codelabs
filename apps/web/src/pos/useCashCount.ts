import { useState } from 'react';
import { addCents, BILLS, billsTotal, type BillCount } from '@codelabs-pos/shared';
import { parseMoney } from '../lib/forms';

export interface CashCountValue {
  countedCashCents: number;
  /** null si se escribió el total sin contar los billetes. */
  bills: BillCount[] | null;
}

/** Conteo del efectivo, por billete o escribiendo el total. */
export function useCashCount() {
  const [isByBill, setIsByBill] = useState(true);
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [coins, setCoins] = useState('');
  const [total, setTotal] = useState('');

  const bills = BILLS.flatMap((value) => {
    const count = Number(counts[value] ?? 0);
    return count > 0 ? [{ value, count }] : [];
  });
  const read = (): CashCountValue => {
    if (!isByBill) {
      return { countedCashCents: parseMoney(total, 'Efectivo contado'), bills: null };
    }
    // Sin nada cargado no se asume una caja en cero: hay que escribirlo.
    if (!coins && !Object.values(counts).some(Boolean)) {
      throw new Error('Cargá lo que contaste. Si no hay nada, poné 0 en las monedas.');
    }
    const coinsCents = coins ? parseMoney(coins, 'Monedas y billetes chicos') : 0;
    return { countedCashCents: addCents(billsTotal(bills), coinsCents), bills };
  };
  const clear = () => {
    setCounts({});
    setCoins('');
    setTotal('');
  };
  return {
    isByBill,
    setIsByBill,
    counts,
    setCounts,
    coins,
    setCoins,
    total,
    setTotal,
    bills,
    read,
    clear,
  };
}
