// The ClickHouse preview's sample data: the connection, the events table's rows and the top pages query's answer.
// Pure data, no markup: build.mjs draws clickhouse.html from it.

export const CHCONN = "clicks_prod";
export const CHPATHS = ["/", "/search", "/p/capy-plush-l", "/cart", "/p/capy-mug", "/checkout", "/account", "/p/capy-hoodie", "/c/plushies", "/login", "/p/capy-socks", "/c/home", "/orders", "/p/capy-tote", "/help/shipping", "/c/apparel", "/p/capy-keychain", "/wishlist", "/p/capy-poster", "/help/returns"];
export const CHTOP = CHPATHS.map((p, i) => [p, Math.round(4812331 / (1 + i * 0.62)), Math.round(1203998 / (1 + i * 0.55)), [612, 884, 1043, 731, 998, 1390, 655, 1012, 947, 402][i % 10] + i * 3.5]);
export const CHTOP_COLS = [["path", "String"], ["views", "UInt64"], ["visitors", "UInt64"], ["p95_ms", "Float64"]];
export const CHEV = ["page_view", "page_view", "add_to_cart", "page_view", "search", "page_view", "checkout", "page_view"];
export const CHTAGS = [["mobile", "id"], ["desktop", "id"], ["mobile", "sg"], ["mobile", "id", "returning"], ["desktop", "my"], ["tablet", "id"], ["mobile", "id"], ["desktop", "id", "returning"]];
export const CHPROPS = [{ utm_source: "ig" }, {}, { sku: "CAPY-PLUSH-L", qty: "1" }, { utm_source: "google", utm_campaign: "dec-sale" }, { q: "capy hoodie" }, {}, { cart_id: "c-77120" }, { ref: "newsletter" }];
// UInt64 user ids pass 2^53: ClickHouse sends them as text, so the grid shows every digit
export const CHUID = (i) => (14613752098331207719n - BigInt((i * 7919) % 23) * 1000000000037n).toString();
export const chTs = (i) => `2026-12-05 ${String(14 - Math.floor(i / 4)).padStart(2, "0")}:${String((52 - i * 3 + 600) % 60).padStart(2, "0")}:${String((i * 17) % 60).padStart(2, "0")}.${String(100 + i * 37).slice(-3)}+07`;
export const CHEV_COLS = [["event_time", "DateTime64(3, 'Asia/Jakarta')"], ["user_id", "UInt64"], ["session_id", "UUID"], ["event", "LowCardinality(String)"], ["path", "String"], ["tags", "Array(LowCardinality(String))"], ["props", "Map(String, String)"]];
