const m = new Map();
export const get = async (k) => m.get(k); export const set = async (k, v) => { m.set(k, v); }; export const del = async (k) => { m.delete(k); };
export const keys = async () => [...m.keys()]; export const values = async () => [...m.values()]; export const entries = async () => [...m.entries()]; export const clear = async () => m.clear();
export const createStore = () => ({}); export const update = async (k, f) => m.set(k, f(m.get(k))); export const getMany = async (ks) => ks.map((k) => m.get(k)); export const setMany = async (es) => es.forEach(([k, v]) => m.set(k, v)); export const delMany = async (ks) => ks.forEach((k) => m.delete(k));
