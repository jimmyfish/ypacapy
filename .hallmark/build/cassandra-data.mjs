// The Cassandra preview's sample data: the connection, one customer's orders partition and the answers the queries get.
// Pure data, no markup: build.mjs draws cassandra.html from it.

export const CACONN = "shop_cass";
export const CAVER = "Cassandra 5.0.6";
// one partition: every order of one customer, newest first (order_id is a timeuuid clustering column, desc)
export const CACUST = "5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21";
// a version 1 uuid: the first group is the low bits of the time, so the ids sort by when they were made
export const caTimeuuid = (i) => `${(0xe41c0000 - i * 0x1d3a7c).toString(16).padStart(8, "0")}-b2c1-11f1-${["8f3a", "9b02", "a6d7", "b411"][i % 4]}-0242ac1200${String(10 + (i % 4)).padStart(2, "0")}`;
export const caTs = (i) => { const d = new Date(Date.UTC(2026, 11, 5, 7, 8, 31) - i * 26.5 * 3600e3); return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 19)}.${String(204 - i * 7).padStart(3, "0").slice(-3)}Z`; };
const STATUS = ["unpaid", "paid", "shipped", "shipped", "delivered", "delivered", "delivered", "cancelled", "delivered", "delivered"];
const SKUS = [{ "CAPY-PLUSH-L": 1 }, { "CAPY-MUG": 2, "CAPY-SOCKS": 1 }, { "CAPY-HOODIE": 1 }, { "CAPY-TOTE": 1, "CAPY-KEYCHAIN": 3 }, { "CAPY-POSTER": 1 }, { "CAPY-PLUSH-L": 2 }, { "CAPY-SOCKS": 4 }, { "CAPY-MUG": 1 }];
const TAGS = [["gift"], [], ["first-order"], ["gift", "express"], [], ["express"], [], ["promo:dec-sale"]];
const TOTALS = ["24.90", "31.50", "58.00", "41.20", "12.00", "49.80", "19.60", "12.40", "24.90", "38.75"];
export const CAADDR = [{ street: "12 Jalan Kemang Raya", city: "Jakarta Selatan", postcode: "12730", country: "ID" }, { street: "3 Jalan Braga", city: "Bandung", postcode: "40111", country: "ID" }];
export const CAROWS = Array.from({ length: 29 }, (_, i) => [CACUST, caTimeuuid(i), caTs(i), i < 1 ? "unpaid" : STATUS[i % 10], TOTALS[i % 10], "USD",SKUS[i % 8], TAGS[i % 8], CAADDR[i % 5 === 3 ? 1 : 0]]);
// [name, type, key]: the key comes from system_schema.columns, read with the keyspace's tree
export const CACOLS = [["customer_id", "uuid", "Partition key"], ["order_id", "timeuuid", "Clustering key, newest first"], ["placed_at", "timestamp"], ["status", "text"], ["total", "decimal"], ["currency", "text"], ["items", "map<text, int>"], ["tags", "set<text>"], ["ship_to", "frozen<address>"]];
