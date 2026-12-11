import { api, expect, run } from '../check-lib.mjs';
run(async () => { const r = await api("POST", "/api/items", { title: "字".repeat(101) }); expect(r.status === 201, "返回 201", r.status); });
