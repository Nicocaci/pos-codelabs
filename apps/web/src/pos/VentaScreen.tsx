import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  calculateSale,
  CobroEnCursoSchema,
  CobroQrSchema,
  CodeSchema,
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
import { Button, ErrorText, Kbd, Warning } from '../components/ui';
import { ApiError, getJson, sendJson } from '../lib/api';
import { formatPesos } from '../lib/forms';
import { NO_CUSTOMER, readCustomer } from '../lib/customer';
import {
  addProducto,
  EMPTY_CART,
  quantityLabel,
  refreshCart,
  removeItem,
  stepQuantity,
  unitsText,
  updateItem,
  useCart,
  type CartItem,
} from './cart';
import { Cobro, Vuelto } from './Cobro';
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
      className="min-h-12 w-14 rounded-control border-2 border-transparent bg-transparent text-center font-mono text-lg font-bold outline-none focus:border-reactivo"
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

function StepButton({
  item,
  step,
  onStep,
}: {
  item: CartItem;
  step: 1 | -1;
  onStep: (item: CartItem, quantity: string) => void;
}) {
  const quantity = stepQuantity(item, step);
  return (
    <button
      type="button"
      aria-label={`${step === 1 ? 'Sumar' : 'Restar'} uno a ${item.name}`}
      disabled={quantity === null}
      className="size-12 rounded-control text-2xl enabled:hover:bg-probeta disabled:opacity-40"
      onClick={() => quantity !== null && onStep(item, quantity)}
    >
      {step === 1 ? '+' : '−'}
    </button>
  );
}

/** El importe más grande de la pantalla. Se achica para que entre siempre en una línea. */
function BigTotal({ cents }: { cents: number }) {
  const text = formatPesos(cents);
  const size =
    text.length <= 10 ? 'text-[3.25rem]' : text.length <= 13 ? 'text-[2.5rem]' : 'text-3xl';
  return (
    <p className={`font-mono leading-tight font-bold tracking-[-0.04em] whitespace-nowrap ${size}`}>
      {text}
    </p>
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
  if (isWaiting) return <p className="text-sm text-bata-suave">Pidiendo la factura…</p>;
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

  const step = (item: CartItem, quantity: string) => {
    setCart((current) => updateItem(current, item.productoId, { quantity }));
    focusSearch();
  };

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

  // La lista se desplaza sola: lo último que se tocó tiene que quedar a la vista.
  const selectedRef = useRef<HTMLLIElement>(null);
  const cobroRef = useRef<HTMLElement>(null);
  useEffect(() => {
    selectedRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [cart.items, cart.selectedId]);

  const printOption = (
    <label className="flex min-h-12 items-center gap-3 text-bata-menu">
      <input
        type="checkbox"
        className="size-5.5 shrink-0 accent-reactivo scheme-dark"
        checked={autoPrint}
        onChange={(event) => {
          setAutoPrint(event.target.checked);
          localStorage.setItem(AUTO_PRINT_KEY, event.target.checked ? '1' : '0');
        }}
      />
      Imprimir siempre el ticket
    </label>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[minmax(0,1fr)_22rem] lg:grid-cols-[minmax(0,1fr)_24rem] md:grid-rows-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_27rem]">
      <section
        aria-label="Productos de la venta"
        className="flex min-w-0 flex-col gap-4 p-4 md:overflow-y-auto lg:p-6"
      >
        <label className="flex min-h-16 shrink-0 items-center gap-3.5 rounded-2xl border-2 border-probeta bg-menu px-4 focus-within:border-reactivo lg:px-5">
          <Icon name="codigo" className="size-6.5 text-reactivo" />
          <input
            ref={searchRef}
            aria-label="Buscar producto o escanear código"
            aria-keyshortcuts="F2"
            placeholder="Escaneá o buscá un producto"
            className="h-15 min-w-0 flex-1 bg-transparent text-lg outline-none md:text-xl placeholder:text-bata-suave"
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
          <Kbd>F2</Kbd>
        </label>
        {notice && (
          <Warning isAlert>
            <p className="font-semibold">{notice}</p>
          </Warning>
        )}
        {isSearching && (
          <div className="max-h-72 shrink-0 overflow-auto rounded-2xl border border-probeta bg-panel">
            <ErrorText error={results.error} />
            {results.data?.length === 0 && <p className="p-4 text-bata-suave">Sin resultados.</p>}
            {results.isPending && <p className="p-4 text-bata-suave">Buscando…</p>}
            {results.data?.map((producto, index) => (
              <button
                key={producto.id}
                type="button"
                ref={(element) => {
                  if (index === activeIndex) element?.scrollIntoView?.({ block: 'nearest' });
                }}
                className={`flex min-h-12 w-full items-center justify-between gap-4 border-b border-linea px-4 py-2 text-left last:border-b-0 hover:bg-panel-alto focus:bg-panel-alto ${index === activeIndex ? 'bg-probeta' : ''}`}
                onClick={() => pick(producto)}
              >
                <span>
                  {producto.name}
                  <span className="block text-xs text-bata-suave">
                    Stock {formatQuantity(producto.stock)}
                  </span>
                </span>
                <span className="font-mono whitespace-nowrap">
                  {formatPesos(producto.priceCents)}
                </span>
              </button>
            ))}
            {!query && (results.data?.length ?? 0) > 0 && (
              <p className="p-4 text-sm text-bata-suave">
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
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-panel-alto p-4">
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
              variant="secondary"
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
          <p className="rounded-2xl bg-panel px-6 py-16 text-center text-lg text-bata-suave">
            Escaneá el primer producto.
          </p>
        ) : (
          <ul
            aria-label="Carrito"
            className="divide-y divide-linea rounded-2xl bg-panel md:min-h-38 md:overflow-y-auto"
          >
            {cart.items.map((item, index) => (
              <li
                key={item.productoId}
                ref={item === selected ? selectedRef : undefined}
                className={`flex flex-wrap items-center gap-x-4 gap-y-2 py-3 pr-3 pl-4 max-md:scroll-mb-20 lg:pl-5 ${item === selected ? 'bg-panel-alto' : ''}`}
                onClick={() => setCart((current) => ({ ...current, selectedId: item.productoId }))}
              >
                <div className="min-w-40 flex-1">
                  <p className="text-lg leading-tight font-semibold">{item.name}</p>
                  <p className="font-mono text-sm text-bata-suave">
                    {formatPesos(item.unitPriceCents)} c/u
                    {(sale.lines[index]?.discountCents ?? 0) > 0 && (
                      <span className="text-alerta">
                        {' '}
                        − {formatPesos(sale.lines[index]?.discountCents ?? 0)}
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex flex-1 items-center justify-between gap-2 sm:flex-none sm:gap-4">
                  <fieldset
                    disabled={isLocked}
                    className="flex items-center rounded-control bg-tinta"
                  >
                    <StepButton item={item} step={-1} onStep={step} />
                    <QuantityInput
                      item={item}
                      onChange={(quantity) =>
                        setCart((current) => updateItem(current, item.productoId, { quantity }))
                      }
                      onDone={focusSearch}
                    />
                    <StepButton item={item} step={1} onStep={step} />
                  </fieldset>
                  <p className="min-w-24 text-right font-mono text-lg font-medium whitespace-nowrap lg:min-w-29">
                    {formatPesos(sale.lines[index]?.totalCents ?? 0)}
                  </p>
                  <button
                    type="button"
                    disabled={isLocked}
                    aria-label={`Quitar ${item.name}`}
                    className="flex size-12 shrink-0 items-center justify-center rounded-control text-bata-suave enabled:hover:bg-probeta enabled:hover:text-bata disabled:opacity-60"
                    onClick={() => {
                      setCart((current) => removeItem(current, item.productoId));
                      focusSearch();
                    }}
                  >
                    <Icon name="quitar" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="flex shrink-0 flex-wrap gap-2.5">
          <Button
            variant="secondary"
            className="flex items-center gap-2.5"
            aria-keyshortcuts="F8"
            disabled={cart.items.length === 0 || isLocked}
            onClick={() => setMode('discount')}
          >
            Hacer un descuento <Kbd>F8</Kbd>
          </Button>
          <Button
            variant="secondary"
            className="flex items-center gap-2.5"
            aria-keyshortcuts="Escape"
            disabled={cart.items.length === 0 || isLocked}
            onClick={() => setMode('cancel')}
          >
            Cancelar la venta <Kbd>Esc</Kbd>
          </Button>
        </div>
        {/* En el celular el cobro queda debajo de la lista: esto lo deja siempre a un toque. */}
        {cart.items.length > 0 && (
          <div className="sticky bottom-0 z-10 -mx-4 mt-auto -mb-4 flex items-center justify-between gap-3 border-t border-linea bg-menu px-4 py-2.5 md:hidden">
            <span className="font-mono text-xl font-bold">{formatPesos(sale.totalCents)}</span>
            <Button
              variant="secondary"
              onClick={() => cobroRef.current?.scrollIntoView({ block: 'start' })}
            >
              Ir al cobro
            </Button>
          </div>
        )}
      </section>

      <section
        ref={cobroRef}
        aria-label="Cobro"
        className="flex min-w-0 flex-1 flex-col gap-3 bg-panel p-4 xl:gap-4 md:overflow-y-auto lg:p-5"
      >
        {recoveredId && recoveredId !== qrId && (
          <div className="rounded-2xl bg-panel-alto p-4">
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
          </div>
        )}
        {lastSale && cart.items.length === 0 ? (
          <>
            <div role="status" className="space-y-4">
              <p className="text-lg font-bold text-reactivo">Venta N.º {lastSale.number} cobrada</p>
              <BigTotal cents={lastSale.totalCents} />
              {lastSale.changeCents > 0 && <Vuelto cents={lastSale.changeCents} />}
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
            <div className="mt-auto">{printOption}</div>
          </>
        ) : (
          <>
            <div>
              <p className="flex justify-between text-bata-media">
                <span>Total</span>
                <span>{unitsText(cart.items)}</span>
              </p>
              <BigTotal cents={sale.totalCents} />
              {sale.discountCents > 0 && (
                <p className="flex justify-between text-sm text-bata-media">
                  <span>Descuento</span>
                  <span className="font-mono text-alerta">− {formatPesos(sale.discountCents)}</span>
                </p>
              )}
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
                    unlock('Revisá en "Ventas del turno" que no haya quedado guardada.');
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
              >
                {!isUnconfirmed && <ErrorText error={charge.error} />}
                {printOption}
              </Cobro>
            )}
            {(isUnconfirmed || qrId) && <div className="mt-auto">{printOption}</div>}
          </>
        )}
      </section>
    </div>
  );
}
