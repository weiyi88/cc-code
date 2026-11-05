import sys, json, importlib, re, warnings
warnings.filterwarnings("ignore")
sys.path.insert(0, ".")
mods = json.loads(sys.argv[1])
apps = []
for m in mods:
    try:
        mod = importlib.import_module(m)
    except BaseException as e:
        print("LOADERR", m, type(e).__name__, str(e)[:200], file=sys.stderr)
        continue
    for name, obj in vars(mod).items():
        t = type(obj)
        if t.__name__ in ("FastAPI", "Flask") and (t.__module__.startswith("fastapi") or t.__module__.startswith("flask")):
            if all(obj is not a[1] for a in apps):
                apps.append((m + ":" + name, obj))
rows = []
openapi = None
for ident, app in apps:
    if type(app).__name__ == "Flask":
        for r in app.url_map.iter_rules():
            for meth in sorted(x for x in r.methods if x not in ("HEAD", "OPTIONS")):
                rows.append({"method": meth, "path": re.sub(r"<(?:\w+:)?(\w+)>", r"{\1}", r.rule), "handler": r.endpoint, "app": ident, "framework": "flask"})
    else:
        try:
            openapi = app.openapi()
        except BaseException as e:
            print("OPENAPIERR", type(e).__name__, str(e)[:160], file=sys.stderr)
        for r in app.routes:
            ms = sorted(getattr(r, "methods", None) or [])
            if not ms:
                ms = ["WS" if type(r).__name__ == "APIWebSocketRoute" else "MOUNT"]
            for meth in ms:
                if meth in ("HEAD", "OPTIONS"):
                    continue
                rows.append({"method": meth, "path": r.path, "handler": getattr(getattr(r, "endpoint", None), "__name__", ""), "app": ident, "framework": "fastapi"})
print("@@RESULT@@" + json.dumps({"apps": [a[0] for a in apps], "rows": rows, "openapi": openapi}, default=str))
