import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

export interface StoragePort { getItem(key: string): string | null; setItem(key: string, value: string): void }
export function readState<T>(storage: StoragePort | null, key: string, initial: () => T, valid: (value: unknown) => value is T): { value: T; notice: string } {
  try {
    if (!storage) throw new Error('Storage unavailable');
    const text = storage.getItem(key);
    if (text === null) return { value: initial(), notice: '' };
    const value: unknown = JSON.parse(text);
    if (!valid(value)) throw new Error('Incompatible data');
    return { value, notice: '' };
  } catch { return { value: initial(), notice: 'No fue posible recuperar los datos guardados. Se cargó el estado inicial.' }; }
}
function storage(): StoragePort | null { try { return window.localStorage; } catch { return null; } }
export function usePersistentState<T>(key: string, initial: () => T, valid: (value: unknown) => value is T): [T, Dispatch<SetStateAction<T>>, string] {
  const [restored] = useState(() => readState(storage(), key, initial, valid));
  const [value, setValue] = useState(restored.value);
  const [notice, setNotice] = useState(restored.notice);
  useEffect(() => {
    try { const target = storage(); if (!target) throw new Error('Storage unavailable'); target.setItem(key, JSON.stringify(value)); }
    catch { setNotice('El navegador no permite guardar cambios. Los datos permanecerán durante esta sesión.'); }
  }, [key, value]);
  return [value, setValue, notice];
}
