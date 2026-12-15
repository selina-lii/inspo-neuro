// Requests by key: one in flight per key however many ask, and a failed (or cancelled) one is forgotten so the next ask
// tries again. *keep*: an answer stays for later asks; without it only the request in flight is shared.
export type Requests<T> = {
  get(key: string, load: () => Promise<T>): Promise<T>;
  has(key: string): boolean;
  put(key: string, value: T): void;
  forget(drop: (key: string) => boolean): void;
};

export function requests<T>(keep: boolean): Requests<T> {
  const held = new Map<string, Promise<T>>();
  return {
    get(key, load) {
      let p = held.get(key);
      if (!p) {
        p = load();
        held.set(key, p);
        const drop = () => void (held.get(key) === p && held.delete(key));
        p.then(keep ? undefined : drop, drop);
      }
      return p;
    },
    has: (key) => held.has(key),
    put: (key, value) => void held.set(key, Promise.resolve(value)),
    forget(drop) {
      for (const k of [...held.keys()]) if (drop(k)) held.delete(k);
    },
  };
}
