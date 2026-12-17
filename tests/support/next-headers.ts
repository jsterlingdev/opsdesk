/** Test double for next/headers: one in-memory cookie jar shared by the "browser" of the current test. */
const jar = new Map<string, string>();

export const cookieJar = {
  clear: () => jar.clear(),
  get: (name: string) => jar.get(name),
};

export async function cookies() {
  return {
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  };
}

export async function headers() {
  return new Headers();
}
