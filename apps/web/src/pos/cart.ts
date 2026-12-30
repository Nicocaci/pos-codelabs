import { useEffect, useState } from 'react';
import {
  formatQuantity,
  milliToQuantity,
  quantityToMilli,
  SaleQuantitySchema,
  type CreateVentaInput,
  type Discount,
  type PosProducto,
} from '@codelabs-pos/shared';
import { plural } from '../lib/forms';

export interface CartItem {
  productoId: string;
  name: string;
  unitPriceCents: number;
  quantity: string;
  discount: Discount | null;
}

export interface Cart {
  items: CartItem[];
  discount: Discount | null;
  /** Línea sobre la que actúan los atajos: la última que se tocó. */
  selectedId: string | null;
  /** Cobro enviado del que no se sabe si se guardó: se reintenta tal cual, con su requestId. */
  pending: CreateVentaInput | null;
  /** El cobro pendiente es con QR automático. `id` es null hasta que la api lo confirma. */
  qr?: { id: string | null } | null;
}

export const EMPTY_CART: Cart = {
  items: [],
  discount: null,
  selectedId: null,
  pending: null,
  qr: null,
};

export function addProducto(cart: Cart, producto: PosProducto): Cart {
  const current = cart.items.find((item) => item.productoId === producto.id);
  const items = current
    ? cart.items.map((item) =>
        item === current
          ? { ...item, quantity: milliToQuantity(quantityToMilli(item.quantity) + 1000n) }
          : item,
      )
    : [
        ...cart.items,
        {
          productoId: producto.id,
          name: producto.name,
          unitPriceCents: producto.priceCents,
          quantity: '1',
          discount: null,
        },
      ];
  return { ...cart, items, selectedId: producto.id };
}

export function updateItem(cart: Cart, id: string, change: Partial<CartItem>): Cart {
  const items = cart.items.map((item) => (item.productoId === id ? { ...item, ...change } : item));
  return { ...cart, items, selectedId: id };
}

export function removeItem(cart: Cart, id: string): Cart {
  const items = cart.items.filter((item) => item.productoId !== id);
  // Sin productos no queda nada que descontar.
  if (items.length === 0) return { ...EMPTY_CART, pending: cart.pending, qr: cart.qr ?? null };
  const selectedId = cart.selectedId === id ? (items.at(-1)?.productoId ?? null) : cart.selectedId;
  return { ...cart, items, selectedId };
}

/** Pone los precios vigentes y saca lo que ya no se vende. Devuelve qué cambió, para avisar. */
export function refreshCart(
  cart: Cart,
  productos: PosProducto[],
): { cart: Cart; changes: string[] } {
  const current = new Map(productos.map((producto) => [producto.id, producto]));
  const changes: string[] = [];
  let next = cart;
  for (const item of cart.items) {
    const producto = current.get(item.productoId);
    if (!producto) {
      changes.push(`"${item.name}" ya no está a la venta y se quitó.`);
      next = removeItem(next, item.productoId);
    } else if (producto.priceCents !== item.unitPriceCents) {
      changes.push(`Cambió el precio de "${producto.name}".`);
      next = {
        ...next,
        items: next.items.map((other) =>
          other.productoId === item.productoId
            ? { ...other, name: producto.name, unitPriceCents: producto.priceCents }
            : other,
        ),
      };
    }
  }
  return { cart: next, changes };
}

/** Suma o resta uno. null si la cantidad que queda no se puede vender. */
export function stepQuantity(item: CartItem, step: 1 | -1): string | null {
  const milli = quantityToMilli(item.quantity) + BigInt(step) * 1000n;
  if (milli <= 0n) return null;
  const result = SaleQuantitySchema.safeParse(milliToQuantity(milli));
  return result.success ? result.data : null;
}

/** "5 unidades"; con cantidades por peso, cuántos productos distintos hay. */
export function unitsText(items: CartItem[]): string {
  if (items.length === 0) return '';
  const milli = items.reduce((sum, item) => sum + quantityToMilli(item.quantity), 0n);
  return items.some((item) => quantityToMilli(item.quantity) % 1000n !== 0n)
    ? plural(items.length, 'producto', 'productos')
    : plural(Number(milli / 1000n), 'unidad', 'unidades');
}

export const quantityLabel = (item: CartItem) => formatQuantity(item.quantity);

/** Carrito que sobrevive a recargar la página, separado por comercio. */
export function useCart(comercioId: string) {
  const key = `pos-cart-v1/${comercioId}`;
  const [cart, setCart] = useState<Cart>(() => {
    try {
      const saved = sessionStorage.getItem(key);
      return saved ? (JSON.parse(saved) as Cart) : EMPTY_CART;
    } catch {
      return EMPTY_CART;
    }
  });
  useEffect(() => sessionStorage.setItem(key, JSON.stringify(cart)), [key, cart]);
  return [cart, setCart] as const;
}
