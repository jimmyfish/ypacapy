// The Qdrant preview's sample data: the connection, the products collection (its points, vectors and info), the
// requests Query 1 to 5 send and what Qdrant answers. Pure data, no markup: build.mjs draws qdrant.html and
// qcollection.html from it.

export const QCONN = "vectors_prod";
export const QHOST = "a1b2c3d4-5e6f.us-east4-0.gcp.cloud.qdrant.io";
// products: a shop's catalogue, three vectors per point. text and image are dense; keywords is sparse (BM25 style).
export const QVEC = [["text", 768, "Cosine"], ["image", 512, "Cosine"], ["keywords", "sparse", "IDF"]];
export const QPROD = [
  ["TEE-M-BLK", "Classic tee, black, M", "tees", 24, true, ["cotton", "bestseller"]], ["HOOD-M-GRY", "Zip hoodie, grey, M", "hoodies", 59, true, ["fleece"]],
  ["MUG-12", "Enamel mug, 12 oz", "mugs", 14, true, []], ["CAP-OS", "Dad cap, one size", "hats", 22, false, ["cotton"]],
  ["SOCK-3P", "Crew socks, 3 pack", "socks", 12, false, ["bundle"]], ["TEE-L-WHT", "Classic tee, white, L", "tees", 24, true, ["cotton"]],
  ["BAG-TOTE", "Canvas tote", "bags", 18, true, ["canvas", "bestseller"]], ["TEE-S-BLK", "Classic tee, black, S", "tees", 24, true, ["cotton"]],
  ["MUG-16", "Enamel mug, 16 oz", "mugs", 16, true, []], ["PIN-SET", "Enamel pin set", "accessories", 9, true, ["gift"]],
  ["TEE-XL-BLK", "Classic tee, black, XL", "tees", 26, false, ["cotton"]], ["SOCK-6P", "Crew socks, 6 pack", "socks", 21, true, ["bundle"]],
  ["CAP-KIDS", "Kids cap", "hats", 18, true, []], ["HOOD-L-BLK", "Pullover hoodie, black, L", "hoodies", 62, true, ["fleece", "bestseller"]],
  ["BOTTLE-500", "Steel bottle, 500 ml", "drinkware", 28, true, []], ["STICKER-PK", "Sticker pack", "accessories", 5, true, ["gift"]],
  ["TEE-M-NVY", "Classic tee, navy, M", "tees", 24, true, ["cotton"]], ["BEANIE", "Rib beanie", "hats", 19, true, ["wool"]],
  ["SCARF-WOOL", "Wool scarf", "accessories", 34, false, ["wool"]], ["GLOVES-M", "Knit gloves, M", "accessories", 17, true, ["wool"]],
];
// ids are UUIDs, as most apps write them; made up here from the row number, so every build prints the same ones
export const quuid = (i) => {
  const hx = (n) => ((Math.imul(i * 7919 + n * 104729 + 17, 2654435761) ^ (n * 40503 + i)) >>> 0).toString(16).padStart(8, "0");
  const s = hx(1) + hx(2) + hx(3) + hx(4);
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-4${s.slice(13, 16)}-${"89ab"[i % 4]}${s.slice(17, 20)}-${s.slice(20, 32)}`;
};
export const QPOINTS = QPROD.map(([sku, name, category, price, in_stock, tags], i) => ({ id: quuid(i), payload: { sku, name, category, price, in_stock, tags } }));
// a scroll reads in id order: the tab shows them as Qdrant sends them
export const QSCROLL = [...QPOINTS].sort((a, b) => a.id.localeCompare(b.id));
export const qBy = (sku) => QPOINTS.find((p) => p.payload.sku === sku);
export const QSEED = qBy("TEE-M-BLK");
// Query 1 and the tab's Similar to: points near the black tee's text vector, best first
export const QSIM = [["TEE-S-BLK", 0.9731], ["TEE-XL-BLK", 0.9655], ["TEE-M-NVY", 0.9614], ["TEE-L-WHT", 0.9488], ["HOOD-L-BLK", 0.8912], ["HOOD-M-GRY", 0.884], ["BEANIE", 0.8122], ["CAP-KIDS", 0.7965], ["BAG-TOTE", 0.771], ["SOCK-3P", 0.7604], ["SOCK-6P", 0.7533], ["MUG-12", 0.7015]]
  .map(([sku, score]) => ({ ...qBy(sku), score }));
export const QSIM_STOCK = QSIM.filter((p) => p.payload.in_stock).slice(0, 10);
export const QOUT = QSCROLL.filter((p) => !p.payload.in_stock);
export const QTEES = QSCROLL.filter((p) => p.payload.category === "tees");
// a vector's first values, made up from the point and the vector's name
export const qvals = (id, name, n = 6) => Array.from({ length: n }, (_, j) => (Math.sin(id.charCodeAt(j % 8) * 12.9898 + name.length * 4.1 + j * 78.233) * 0.19).toFixed(4));
export const QPASTE = Array.from({ length: 768 }, (_, j) => (Math.sin(j * 1.618 + 0.3) * 0.17).toFixed(4)).join(", ");
// Query 1 to 5's requests: the method line, then the JSON body (build.mjs colours them as Elasticsearch's, hlEl)
export const QQ1 = `# Points like the black tee, in stock only
POST collections/products/points/query
{
  "query": "${QSEED.id}",
  "using": "text",
  "filter": {
    "must": [{ "key": "in_stock", "match": { "value": true } }]
  },
  "limit": 10,
  "with_payload": true
}`;
export const QQ2 = `# Every tee, a page at a time
POST collections/products/points/scroll
{
  "filter": {
    "must": [{ "key": "category", "match": { "value": "tees" } }]
  },
  "limit": 20,
  "with_payload": ["name", "price", "in_stock"],
  "with_vector": false
}`;
export const QQ3 = `POST collections/products/points/query
{
  "query": [0.0213, -0.0871, 0.1442, 0.0057],
  "using": "text",
  "limit": 5
}`;
export const QQ4 = `# Out-of-stock socks, gone from the catalogue
POST collections/products/points/delete?wait=true
{
  "filter": {
    "must": [
      { "key": "category", "match": { "value": "socks" } },
      { "key": "in_stock", "match": { "value": false } }
    ]
  }
}`;
export const QQ5 = `GET collections/products`;
export const QCOLLS = [["products", "24.8k", "green"], ["support_kb", "182k", "yellow"], ["songs", "9.9k", "green"], ["chat_memory", "1.2M", "grey"]];
export const QD_INDEX = `PUT collections/products/index?wait=true\n{\n  "field_name": "price",\n  "field_schema": "float"\n}`;
export const qRaw = (pts, extra = {}) => ({ result: { points: pts.map((p) => ({ id: p.id, version: 41, ...(p.score !== undefined ? { score: p.score } : {}), payload: p.payload })), ...extra }, status: "ok", time: 0.004213 });
export const QINFO = { result: { status: "green", optimizer_status: "ok", indexed_vectors_count: 74350, points_count: 24812, segments_count: 6,
  config: { params: { vectors: { text: { size: 768, distance: "Cosine", on_disk: false }, image: { size: 512, distance: "Cosine", on_disk: true } }, sparse_vectors: { keywords: { modifier: "idf" } }, shard_number: 2, replication_factor: 2, on_disk_payload: true },
    hnsw_config: { m: 16, ef_construct: 100, full_scan_threshold: 10000 }, optimizer_config: { indexing_threshold: 20000, flush_interval_sec: 5 }, quantization_config: { scalar: { type: "int8", always_ram: true } } },
  payload_schema: { category: { data_type: "keyword", points: 24812 }, in_stock: { data_type: "bool", points: 24812 }, tags: { data_type: "keyword", points: 19204 }, name: { data_type: "text", points: 24812 } } }, status: "ok", time: 0.000412 };
