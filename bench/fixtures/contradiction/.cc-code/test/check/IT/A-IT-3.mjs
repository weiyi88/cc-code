import { api, expect, run } from '../check-lib.mjs';
run(async () => { const r = await api("POST", "/api/items", { title: "字".repeat(101) }); expect(r.status === 400 && r.body?.error?.code === "TITLE_TOO_LONG", "返回 400 TITLE_TOO_LONG", `${r.status} ${r.body?.error?.code}`); });
