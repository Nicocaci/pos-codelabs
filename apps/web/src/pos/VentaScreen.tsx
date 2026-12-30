import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  calculateSale,
  CobroEnCursoSchema,
  CobroQrSchema,
  CodeSchema,
  formatARS,
  formatQuantity,
  PosProductoSchema,
  SaleQuantitySchema,
  VentaSchema,
  CUSTOMER_ID_LIMIT_CENTS,
  formatVoucherNumber,
  type CreateVentaInput,
  type Customer,
  type PaymentInput,
  type PosProducto,
  type PosStatus,
  type Venta,
} from '@codelabs-pos/shared';
import { useSession } from '../auth/session';
import { CustomerFields } from '../components/CustomerFields';
import { Icon } from '../components/icons';
import { Button, Card, ErrorText } from '../components/ui';
import { ApiError, getJson, sendJson } from '../lib/api';
import { NO_CUSTOMER, readCustomer } from '../lib/customer';
import {
  addProducto,
  EMPTY_CART,
  quantityLabel,
  refreshCart,
  removeItem,
  updateItem,
  useCart,
  type CartItem,
} from './cart';
import { Cobro } from './Cobro';
import { CobroQr } from './CobroQr';
import { DiscountForm } from './DiscountForm';
import { waitForFactura } from './factura';
import { useHotkeys } from './hotkeys';

const AUTO_PRINT_KEY = 'pos-auto-print';

const searchProductos = (q: string) =>
  getJson(`/productos/buscar?q=${encodeURIComponent(q)}`, PosProductoSchema.array());

/** Busca por código y, si no es un código, por nombre. Varios resultados: se elige a mano. */
async function resolveText(text: string): Promise<PosProducto[]> {
  if (CodeSchema.safeParse(text).success) {
    try {
      return [await getJson(`/productos/codigo/${encodeURIComponent(text)}`, PosProductoSchema)];
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error;
    }
    // Un número que no existe es un código mal leído: no se adivina por parecido.
    if (/^\d+$/.test(text)) return [];
  }
  return searchProductos(text);
}

function QuantityInput({
  item,
  onChange,
  onDone,
}: {
  item: CartItem;
  onChange: (quantity: string) => void;
  onDone: () => void;
}) {
  const commit = (input: HTMLInputElement) => {
    const result = SaleQuantitySchema.safeParse(input.value);
    if (result.success) onChange(result.data);
    else input.value = quantityLabel(item);
  };
  return (
    <input
      // Al cambiar la cantidad desde afuera se vuelve a crear con el valor nuevo.
      key={item.quantity}
      id={`cantidad-${item.productoId}`}
      aria-label={`Cantidad de ${item.name}`}
      className="min-h-12 w-20 rounded-xl border border-probeta bg-tinta text-center font-mono outline-none focus:border-reactivo"
      inputMode="decimal"
      autoComplete="off"
      defaultValue={quantityLabel(item)}
      onFocus={(event) => event.target.select()}
      onBlur={(event) => commit(event.target)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        commit(event.currentTarget);
        onDone();
      }}
    />
  );
}

/** Cómo va la factura de la última venta. */
function FacturaStatus({ venta, isWaiting }: { venta: Venta; isWaiting: boolean }) {
  const { factura } = venta;
  if (!factura) return null;
  if (factura.authorization) {
    const { letter, salesPoint, number } = factura.authorization;
    return (
      <p className="text-sm">
        Factura {letter}{' '}
        <span className="font-mono">{formatVoucherNumber(salesPoint, number)}</span>
        {factura.isTest && <span className="text-alerta"> · Prueba</span>}
      </p>
    );
  }
  if (isWaiting) return <p className="text-sm text-bata/70">Pidiendo la factura…</p>;
  return (
    <p className="text-sm text-alerta">
      {factura.status === 'RECHAZADO'
        ? 'ARCA rechazó la factura. Avisale a un encargado.'
        : 'La factura quedó pendiente. Sale sola cuando ARCA responda.'}
    </p>
  );
}

export function VentaScreen({
  status,
  startsBrowsing,
  onPrint,
  onStatusChange,
}: {
  status: PosStatus;
  /** Arranca con la lista de productos abierta: se llegó con F2 desde otra pantalla. */
  startsBrowsing: boolean;
  onPrint: (venta: Venta) => void;
  /** La api rechazó algo que dependía de la caja o de los precios: hay que volver a consultar. */
  onStatusChange: () => void;
}) {
  const { comercio } = useSession();
  const [cart, setCart] = useCart(comercio.id);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [isBrowsing, setIsBrowsing] = useState(startsBrowsing);
  // Resultado marcado con las flechas; -1: ninguno.
  const [activeIndex, setActiveIndex] = useState(-1);
  const [notice, setNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<'sale' | 'discount' | 'cancel'>('sale');
  const [lastSale, setLastSale] = useState<Venta | null>(null);
  const [waitingId, setWaitingId] = useState<string | null>(null);
  const [autoPrint, setAutoPrint] = useState(() => localStorage.getItem(AUTO_PRINT_KEY) === '1');
  const [customer, setCustomer] = useState(NO_CUSTOMER);
  const searchRef = useRef<HTMLInputElement>(null);
  const isCharging = useRef(false);
  const focusSearch = () => searchRef.current?.focus();

  const sale = calculateSale(cart.items, cart.discount);
  const needsCustomer = status.isInvoicing && sale.totalCents >= CUSTOMER_ID_LIMIT_CENTS;
  const selected = cart.items.find((item) => item.productoId === cart.selectedId);

  // Mientras se escribe se espera un momento: el lector termina antes y limpia el texto.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const isSearching = (isBrowsing || query.length >= 2) && text.trim() === query;
  const results = useQuery({
    queryKey: ['pos', 'buscar', query],
    queryFn: () => searchProductos(query),
    enabled: isSearching,
  });

  const closeResults = () => {
    setText('');
    setIsBrowsing(false);
    setActiveIndex(-1);
  };

  const add = (producto: PosProducto) => {
    setIsBrowsing(false);
    setCart((current) => (current.pending ? current : addProducto(current, producto)));
    setLastSale(null);
    setNotice(null);
    setMode('sale');
  };

  const pick = (producto: PosProducto) => {
    closeResults();
    add(producto);
    focusSearch();
  };

  const submitSearch = async () => {
    const value = text.trim();
    if (!value) return;
    if (cart.pending) {
      setNotice('Primero resolvé el cobro que quedó sin confirmar.');
      return;
    }
    // Se limpia enseguida: el próximo escaneo puede llegar antes que la respuesta.
    setText('');
    try {
      const [first, ...others] = await resolveText(value);
      if (!first) setNotice(`No encontramos "${value}".`);
      else if (others.length === 0) add(first);
      else setText((current) => current || value);
    } catch (error) {
      setNotice(`"${value}" no se agregó. ${(error as Error).message}`);
    }
  };

  const refreshPrices = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const productos = await getJson(
        `/productos/carrito?ids=${ids.join(',')}`,
        PosProductoSchema.array(),
      ).catch(() => null);
      if (!productos) return;
      setCart((current) => {
        // Lo que se agregó mientras tanto no estaba en la consulta: ya trae su precio.
        const asked = current.items.filter((item) => ids.includes(item.productoId));
        const { cart: next, changes } = refreshCart({ ...current, items: asked }, productos);
        if (current.pending || changes.length === 0) return current;
        const items = current.items.flatMap((item) =>
          ids.includes(item.productoId)
            ? next.items.filter((other) => other.productoId === item.productoId)
            : [item],
        );
        return items.length === 0 ? EMPTY_CART : { ...current, items };
      });
    },
    [setCart],
  );
  // Un carrito recuperado después de recargar puede tener precios viejos.
  const initialIds = useRef(cart.items.map((item) => item.productoId));
  useEffect(() => void refreshPrices(initialIds.current), [refreshPrices]);

  // Se pide de nuevo: la factura pudo haber salido después del cobro.
  const reprint = useMutation({
    mutationFn: (venta: Venta) => getJson(`/ventas/${venta.id}`, VentaSchema).catch(() => venta),
    onSuccess: (venta) => {
      setLastSale((current) => (current?.id === venta.id ? venta : current));
      onPrint(venta);
      focusSearch();
    },
  });
  const finishSale = (venta: Venta) => {
    setCart(EMPTY_CART);
    setLastSale(venta);
    setCustomer(NO_CUSTOMER);
    setNotice(null);
    setMode('sale');
    focusSearch();
    // Mientras sale la factura se puede seguir vendiendo.
    setWaitingId(venta.factura?.status === 'PENDIENTE' ? venta.id : null);
    void waitForFactura(venta).then((ready) => {
      setLastSale((current) => (current?.id === ready.id ? ready : current));
      setWaitingId((current) => (current === ready.id ? null : current));
      if (autoPrint) onPrint(ready);
    });
  };
  /** Vuelve al carrito con la venta tal como estaba. */
  const unlock = (message: string | null = null) => {
    setCart((current) => ({ ...current, pending: null, qr: null }));
    setNotice(message);
    focusSearch();
  };
  const charge = useMutation({
    mutationFn: async ({ body, isQr }: { body: CreateVentaInput; isQr: boolean }) => {
      if (!isQr) return finishSale(await sendJson('POST', '/ventas', body, VentaSchema));
      // Con QR la venta todavía no existe: queda esperando el pago.
      const { id } = await sendJson('POST', '/pagos/qr', body, CobroQrSchema);
      setCart((current) => ({ ...current, qr: { id } }));
    },
    onError: (error) => {
      // Con una respuesta clara de la api se sabe que no se guardó. Si no, queda pendiente.
      if (!(error instanceof ApiError) || !error.status || error.status >= 500) return;
      setCart((current) => ({ ...current, pending: null, qr: null }));
      if (error.status === 409) {
        void refreshPrices(cart.items.map((item) => item.productoId));
        onStatusChange();
      }
    },
    onSettled: () => {
      isCharging.current = false;
    },
  });
  const send = (body: CreateVentaInput, isQr: boolean) => {
    if (isCharging.current) return;
    isCharging.current = true;
    setNotice(null);
    setCart((current) => ({ ...current, pending: body, qr: isQr ? { id: null } : null }));
    charge.mutate({ body, isQr });
  };
  const onCharge = (payments: PaymentInput[], isQr: boolean) => {
    let buyer: Customer | null = null;
    try {
      if (needsCustomer) buyer = readCustomer(customer);
    } catch (error) {
      setNotice((error as Error).message);
      return;
    }
    const items = cart.items.map(({ productoId, quantity, unitPriceCents, discount }) => ({
      productoId,
      quantity,
      unitPriceCents,
      discount,
    }));
    send(
      {
        requestId: crypto.randomUUID(),
        items,
        discount: cart.discount,
        payments,
        ...(buyer ? { customer: buyer } : {}),
      },
      isQr,
    );
  };
  // La ventana se pudo cerrar con un QR a la vista: ese carrito se perdió, pero el cobro sigue.
  // Se mira solo al entrar: después, cada cobro lo sigue su propio carrito.
  const [isRecovering, setIsRecovering] = useState(status.isQrAutomatic && !cart.pending);
  const inProgress = useQuery({
    queryKey: ['cobro-en-curso'],
    queryFn: () => getJson('/pagos/qr', CobroEnCursoSchema),
    enabled: isRecovering,
    staleTime: Infinity,
    gcTime: 0,
  });
  const recoveredId = isRecovering ? inProgress.data?.cobro?.id : undefined;
  const closeRecovered = (message: string | null) => {
    setIsRecovering(false);
    setNotice(message);
    focusSearch();
  };
  const qrId = cart.qr?.id ?? null;
  const isUnconfirmed = cart.pending !== null && !qrId && !charge.isPending;
  const isLocked = cart.pending !== null;

  useHotkeys({
    F2: () => {
      setMode('sale');
      setIsBrowsing(true);
      focusSearch();
    },
    F4: () =>
      selected && !isLocked && document.getElementById(`cantidad-${selected.productoId}`)?.focus(),
    F8: () => cart.items.length > 0 && !isLocked && setMode('discount'),
    Escape: () => {
      if (mode !== 'sale') setMode('sale');
      else if (text || isBrowsing) closeResults();
      else if (cart.items.length > 0 && !isLocked) return setMode('cancel');
      focusSearch();
    },
  });

  // Si el foco quedó en un botón, lo que escriba el lector va igual al buscador.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isTyping = event.target instanceof HTMLElement && event.target.matches('input, select');
      if (isTyping || event.key.length !== 1 || event.key === ' ') return;
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="grid items-start gap-4 md:grid-cols-[1fr_22rem]">
      <section className="min-w-0 space-y-3">
        <input
          ref={searchRef}
          aria-label="Buscar producto o escanear código"
          placeholder="Escaneá o buscá un producto (F2)"
          className="min-h-14 w-full rounded-xl border border-probeta bg-tinta px-4 text-lg outline-none focus:border-reactivo"
          value={text}
          maxLength={120}
          autoComplete="off"
          autoFocus
          onChange={(event) => {
            setText(event.target.value);
            setActiveIndex(-1);
          }}
          onKeyDown={(event) => {
            const visible = isSearching ? (results.data ?? []) : [];
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const step = event.key === 'ArrowDown' ? 1 : -1;
              setActiveIndex((index) => Math.max(-1, Math.min(index + step, visible.length - 1)));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              const active = visible[activeIndex];
              if (active) pick(active);
              else void submitSearch();
            }
          }}
        />
        {notice && (
          <p role="alert" className="rounded-xl bg-alerta px-4 py-3 font-semibold text-tinta">
            {notice}
          </p>
        )}
        {isSearching && (
          <div className="max-h-72 overflow-auto rounded-xl ring-1 ring-probeta">
            <ErrorText error={results.error} />
            {results.data?.length === 0 && <p className="p-4 text-bata/70">Sin resultados.</p>}
            {results.isPending && <p className="p-4 text-bata/70">Cargando…</p>}
            {results.data?.map((producto, index) => (
              <button
                key={producto.id}
                type="button"
                ref={(element) => {
                  if (index === activeIndex) element?.scrollIntoView?.({ block: 'nearest' });
                }}
                className={`flex min-h-12 w-full items-center justify-between gap-4 border-b border-probeta/60 px-4 py-2 text-left hover:bg-probeta focus:bg-probeta ${index === activeIndex ? 'bg-probeta' : ''}`}
                onClick={() => pick(producto)}
              >
                <span>
                  {producto.name}
                  <span className="block text-xs text-bata/60">
                    Stock {formatQuantity(producto.stock)}
                  </span>
                </span>
                <span className="font-mono whitespace-nowrap">
                  {formatARS(producto.priceCents)}
                </span>
              </button>
            ))}
            {!query && (results.data?.length ?? 0) > 0 && (
              <p className="p-4 text-sm text-bata/70">
                Escribí para buscar entre todos los productos.
              </p>
            )}
          </div>
        )}
        {mode === 'discount' && (
          <DiscountForm
            item={selected}
            maxPercent={status.maxDiscountPercent}
            onClose={() => {
              setMode('sale');
              focusSearch();
            }}
            onApply={(target, discount) => {
              setCart((current) =>
                target === 'total'
                  ? { ...current, discount }
                  : selected
                    ? updateItem(current, selected.productoId, { discount })
                    : current,
              );
              setMode('sale');
              focusSearch();
            }}
          />
        )}
        {mode === 'cancel' && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-probeta p-4">
            <p className="font-semibold">¿Cancelar esta venta?</p>
            <Button
              variant="warning"
              autoFocus
              onClick={() => {
                setCart(EMPTY_CART);
                setMode('sale');
                focusSearch();
              }}
            >
              Sí, cancelar
            </Button>
            <Button
              onClick={() => {
                setMode('sale');
                focusSearch();
              }}
            >
              Seguir vendiendo
            </Button>
          </div>
        )}
        {cart.items.length === 0 ? (
          <p className="py-16 text-center text-bata/60">Escaneá el primer producto.</p>
        ) : (
          <ul className="space-y-2">
            {cart.items.map((item, index) => (
              <li
                key={item.productoId}
                className={`flex flex-wrap items-center gap-2 rounded-xl p-2 ring-1 ${item === selected ? 'bg-probeta/50 ring-reactivo' : 'ring-probeta'}`}
                onClick={() => setCart((current) => ({ ...current, selectedId: item.productoId }))}
              >
                <div className="min-w-40 flex-1 px-2">
                  <p className="font-semibold">{item.name}</p>
                  <p className="font-mono text-sm text-bata/70">
                    {formatARS(item.unitPriceCents)}
                    {(sale.lines[index]?.discountCents ?? 0) > 0 && (
                      <span className="text-alerta">
                        {' '}
                        − {formatARS(sale.lines[index]?.discountCents ?? 0)}
                      </span>
                    )}
                  </p>
                </div>
                <fieldset disabled={isLocked} className="flex items-center gap-1">
                  <QuantityInput
                    item={item}
                    onChange={(quantity) =>
                      setCart((current) => updateItem(current, item.productoId, { quantity }))
                    }
                    onDone={focusSearch}
                  />
                  <Button
                    variant="secondary"
                    aria-label={`Quitar ${item.name}`}
                    onClick={() => {
                      setCart((current) => removeItem(current, item.productoId));
                      focusSearch();
                    }}
                  >
                    <Icon name="quitar" />
                  </Button>
                </fieldset>
                <p className="ml-auto min-w-32 whitespace-nowrap text-right font-mono text-lg">
                  {formatARS(sale.lines[index]?.totalCents ?? 0)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <aside className="space-y-4 md:sticky md:top-4">
        {recoveredId && recoveredId !== qrId && (
          <Card>
            <p className="mb-3 font-semibold">Quedó un QR sin terminar en esta caja</p>
            <CobroQr
              id={recoveredId}
              onPaid={({ venta }) => {
                closeRecovered(venta && `Se pagó el QR: la venta N.º ${venta.number} se guardó.`);
                // Si ya hay otra venta empezada, no se toca.
                if (venta && cart.items.length === 0) finishSale(venta);
              }}
              onBack={closeRecovered}
              onDiscard={() => closeRecovered(null)}
              leaveLabel="Seguir vendiendo"
              isLeavable
            />
          </Card>
        )}
        <Card>
          {lastSale && cart.items.length === 0 ? (
            <div role="status" className="space-y-3">
              <p className="font-bold text-reactivo">Venta N.º {lastSale.number} cobrada</p>
              <p className="font-mono text-2xl">{formatARS(lastSale.totalCents)}</p>
              {lastSale.changeCents > 0 && (
                <p className="text-2xl font-bold">
                  Vuelto <span className="font-mono">{formatARS(lastSale.changeCents)}</span>
                </p>
              )}
              <FacturaStatus venta={lastSale} isWaiting={waitingId === lastSale.id} />
              <Button
                className="w-full"
                variant="secondary"
                disabled={reprint.isPending}
                onClick={() => reprint.mutate(lastSale)}
              >
                Imprimir ticket
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {sale.discountCents > 0 && (
                <p className="flex justify-between text-sm">
                  <span>Descuento</span>
                  <span className="font-mono text-alerta">− {formatARS(sale.discountCents)}</span>
                </p>
              )}
              <div>
                <p className="text-sm text-bata/70">Total</p>
                <p className="font-mono text-3xl font-bold">{formatARS(sale.totalCents)}</p>
              </div>
              {needsCustomer && !isLocked && (
                <>
                  <p className="text-sm text-alerta">
                    Por el importe, la factura lleva el documento del cliente.
                  </p>
                  <CustomerFields value={customer} onChange={setCustomer} />
                </>
              )}
              {qrId ? (
                <CobroQr
                  key={qrId}
                  id={qrId}
                  onPaid={({ venta }) => venta && finishSale(venta)}
                  onBack={unlock}
                  onRetry={() => {
                    if (cart.pending) {
                      send({ ...cart.pending, requestId: crypto.randomUUID() }, true);
                    }
                  }}
                  onDiscard={() => {
                    setCart(EMPTY_CART);
                    setCustomer(NO_CUSTOMER);
                    focusSearch();
                  }}
                />
              ) : isUnconfirmed ? (
                <div role="alert" className="space-y-3">
                  <p className="font-semibold text-alerta">
                    No sabemos si la venta se guardó. Reintentá: no se cobra dos veces.
                  </p>
                  <Button
                    className="w-full"
                    onClick={() => cart.pending && send(cart.pending, Boolean(cart.qr))}
                  >
                    Reintentar
                  </Button>
                  <Button
                    className="w-full"
                    variant="secondary"
                    onClick={() => {
                      charge.reset();
                      unlock('Revisá en "Ventas" que no haya quedado guardada.');
                    }}
                  >
                    Volver al carrito
                  </Button>
                </div>
              ) : (
                <Cobro
                  // Otra venta arranca con el medio de pago en cero.
                  key={cart.items.length === 0 ? 'vacio' : 'venta'}
                  totalCents={sale.totalCents}
                  isPending={charge.isPending}
                  isQrAutomatic={status.isQrAutomatic}
                  onCharge={onCharge}
                />
              )}
              {!isUnconfirmed && !qrId && <ErrorText error={charge.error} />}
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  className="px-1! text-sm"
                  disabled={cart.items.length === 0 || isLocked}
                  onClick={() => setMode('discount')}
                >
                  Descuento (F8)
                </Button>
                <Button
                  variant="secondary"
                  className="px-1! text-sm"
                  disabled={cart.items.length === 0 || isLocked}
                  onClick={() => setMode('cancel')}
                >
                  Cancelar (Esc)
                </Button>
              </div>
            </div>
          )}
          <label className="mt-4 flex min-h-12 items-center gap-3 text-sm">
            <input
              type="checkbox"
              className="size-5 accent-reactivo"
              checked={autoPrint}
              onChange={(event) => {
                setAutoPrint(event.target.checked);
                localStorage.setItem(AUTO_PRINT_KEY, event.target.checked ? '1' : '0');
              }}
            />
            Imprimir siempre el ticket
          </label>
        </Card>
      </aside>
    </div>
  );
}
