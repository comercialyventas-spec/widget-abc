import csv, gzip, io, os, re, sys, time, urllib.request
from collections import Counter
csv.field_size_limit(10**8)
K = os.environ["AWIN_API_KEY"].strip()
MID = os.environ["MID"].strip()
print("::add-mask::" + K)
COL = "aw_product_id,product_name,in_stock,merchant_category,brand_name,ean"
def get(u):
    for i in range(3):
        try:
            d = urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"}), timeout=900).read()
            if d[:2] == bytes([31, 139]):
                d = gzip.decompress(d)
            return d.decode("utf-8-sig", "replace")
        except Exception as e:
            err = type(e).__name__
            time.sleep(10)
    raise SystemExit("descarga fallida " + err)
L = get("https://ui.awin.com/productdata-darwin-download/publisher/347757/%s/1/feedList" % K)
for f in csv.DictReader(io.StringIO(L)):
    if f["Advertiser ID"].strip() != MID:
        continue
    u = re.sub("/columns/[^/]*/", "/columns/" + COL.replace(",", "%2C") + "/", f["URL"])
    rows = list(csv.DictReader(io.StringIO(get(u))))
    print("== feed %s %s: %d filas" % (f["Feed ID"], f["Feed Name"], len(rows)))
    for nivel in (1, 2, 3):
        cnt = Counter(">".join((r.get("merchant_category") or "").split(">")[:nivel]) for r in rows)
        print("-- nivel %d: %d distintos" % (nivel, len(cnt)))
        for n, v in cnt.most_common(70 if nivel < 3 else 40):
            print("   %7d  %s" % (v, n[:80]))
    print("-- productos con 2 o mas categorias: no aplica (una por fila)")
    print("-- ean repetidos: %d" % (len(rows) - len(set(r.get("ean") for r in rows))))
