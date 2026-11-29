import csv, gzip, io, os, re, sys, time, urllib.request
from collections import Counter
csv.field_size_limit(10**8)
K = os.environ["AWIN_API_KEY"].strip()
MID = os.environ["MID"].strip()
print("::add-mask::" + K)
COL = "aw_product_id,product_name,in_stock,merchant_category,category_name,merchant_product_category_path,merchant_product_second_category,product_type,brand_name,isbn,ean,language"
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
    print("== feed %s %s: %d filas, agotados %d, con isbn/ean %d" % (f["Feed ID"], f["Feed Name"], len(rows), sum(1 for r in rows if r.get("in_stock") == "0"), sum(1 for r in rows if r.get("isbn") or r.get("ean"))))
    if rows:
        print("columnas: " + ",".join(rows[0].keys()))
        print("muestra: " + str({k: v[:60] for k, v in rows[0].items()}))
    for c in COL.split(",")[3:9]:
        cnt = Counter((r.get(c) or "").strip() for r in rows)
        print("-- %s: %d distintos" % (c, len(cnt)))
        for n, v in cnt.most_common(45):
            print("   %7d  %s" % (v, n[:90]))
