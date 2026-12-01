import { api, expect, run } from '../check-lib.mjs';
run(async () => { const r = await api("GET", "/health"); expect(r.status === 200, "返回 200", r.status); });
