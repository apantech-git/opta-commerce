'use client';

import { useSyncExternalStore } from 'react';

/**
 * Sacola do cliente, guardada no navegador (uma por loja). Só variação e
 * quantidade: preço, nome e estoque vêm sempre da API quando a sacola abre.
 */
export type CartItem = { variantId: string; quantity: number };

const EVENT = 'opta:sacola';
const MAX_ITEMS = 50;
const key = (slug: string) => `opta-sacola:${slug}`;
const EMPTY: CartItem[] = [];

// O snapshot precisa ser o mesmo objeto enquanto o conteúdo não muda.
const cache = new Map<string, { raw: string | null; items: CartItem[] }>();

function read(slug: string): CartItem[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key(slug));
  } catch {
    return EMPTY;
  }
  const hit = cache.get(slug);
  if (hit && hit.raw === raw) return hit.items;
  let items: CartItem[] = EMPTY;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      items = parsed
        .filter((i): i is CartItem => !!i && typeof i.variantId === 'string' && /^[a-f0-9]{24}$/.test(i.variantId) && Number.isInteger(i.quantity) && i.quantity > 0)
        .slice(0, MAX_ITEMS);
    }
  } catch {
    items = EMPTY;
  }
  cache.set(slug, { raw, items });
  return items;
}

function write(slug: string, items: CartItem[]) {
  try {
    localStorage.setItem(key(slug), JSON.stringify(items.slice(0, MAX_ITEMS)));
  } catch {
    // Navegação privada sem armazenamento: a sacola vale só enquanto a página está aberta.
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function useCart(slug: string): CartItem[] {
  return useSyncExternalStore(
    subscribe,
    () => read(slug),
    () => EMPTY,
  );
}

export const cartCount = (items: CartItem[]) => items.reduce((n, i) => n + i.quantity, 0);

/** Soma à quantidade que já está na sacola, sem passar do estoque informado. */
export function addToCart(slug: string, variantId: string, quantity: number, max = 999) {
  const items = read(slug);
  const current = items.find((i) => i.variantId === variantId);
  const next = Math.min(max, (current?.quantity ?? 0) + quantity);
  write(slug, current ? items.map((i) => (i.variantId === variantId ? { ...i, quantity: next } : i)) : [...items, { variantId, quantity: next }]);
  return next;
}

export function setCartQuantity(slug: string, variantId: string, quantity: number) {
  const items = read(slug);
  write(slug, quantity > 0 ? items.map((i) => (i.variantId === variantId ? { ...i, quantity } : i)) : items.filter((i) => i.variantId !== variantId));
}

export const removeFromCart = (slug: string, variantId: string) => setCartQuantity(slug, variantId, 0);

/** Troca a sacola inteira (ao acertar quantidades com o estoque da loja). */
export const replaceCart = (slug: string, items: CartItem[]) => write(slug, items);
