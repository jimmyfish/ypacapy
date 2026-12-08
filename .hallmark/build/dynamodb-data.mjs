// The DynamoDB preview's sample data: the connection, one customer's orders (a Query on the partition key), a filtered
// Scan's page, and the orders table as its tab reads it. Pure data, no markup: build.mjs draws dynamodb.html and
// dyntable.html from it.

export const DYCONN = "shop_dynamo";
export const DYREGION = "ap-southeast-1";
export const DYPROFILE = "shop-prod";
// orders: customer_id is the partition key, order_id the sort key (the date first, so a Query reads newest last)
export const DYCUST = "CUST#3107";
// an attribute a given item doesn't have is undefined here, and the grid draws it as absent, not as NULL
const STATUS = ["unpaid", "paid", "shipped", "shipped", "delivered", "delivered", "delivered", "cancelled", "delivered", "delivered", "refunded", "delivered"];
const TOTALS = ["24.9", "31.5", "58", "41.2", "12", "49.8", "19.6", "12.4", "24.9", "38.75", "64", "17.5"];
const ITEMS = [[{ sku: "CAPY-PLUSH-L", qty: 1 }], [{ sku: "CAPY-MUG", qty: 2 }, { sku: "CAPY-SOCKS", qty: 1 }], [{ sku: "CAPY-HOODIE", qty: 1 }], [{ sku: "CAPY-TOTE", qty: 1 }, { sku: "CAPY-KEYCHAIN", qty: 3 }], [{ sku: "CAPY-POSTER", qty: 1 }], [{ sku: "CAPY-PLUSH-L", qty: 2 }]];
const TAGS = [["gift"], undefined, ["first-order"], ["express", "gift"], undefined, ["express"]];
const ADDR = [{ street: "12 Jalan Kemang Raya", city: "Jakarta Selatan", postcode: "12730", country: "ID" }, { street: "3 Jalan Braga", city: "Bandung", postcode: "40111", country: "ID" }];
const day = (i) => { const d = new Date(Date.UTC(2026, 11, 6) - i * 9 * 86400e3); return d.toISOString().slice(0, 10); };
export const dyOrderId = (i) => `${day(i)}#${10482 - i * 7}`;
// [customer_id, order_id, status, total, currency, items, ship_to, tags, gift, coupon]
export const DYROWS = Array.from({ length: 12 }, (_, i) => [DYCUST, dyOrderId(11 - i), STATUS[11 - i], TOTALS[11 - i], "USD", ITEMS[i % 6], ADDR[i % 5 === 3 ? 1 : 0], TAGS[i % 6],
  i === 3 ? true : i === 8 ? false : undefined, i === 2 ? "FALL10" : i === 9 ? null : undefined]);
// [name, DynamoDB type, key]: the keys come from DescribeTable; every other attribute is whatever the page's items carry
export const DYCOLS = [["customer_id", "S", "Partition key"], ["order_id", "S", "Sort key"], ["status", "S"], ["total", "N"], ["currency", "S"], ["items", "L"], ["ship_to", "M"], ["tags", "SS"], ["gift", "BOOL"], ["coupon", "S, NULL"]];

// a Scan filtered on status: DynamoDB reads a page of items (the row limit counts items read, not items found) and
// returns the ones that match. 100 read, 7 unpaid on page 1; Next page sends LastEvaluatedKey back.
export const DYUNPAID = [["CUST#2214", "2026-12-06#10489", "88.4"], ["CUST#0973", "2026-12-05#10487", "12"], ["CUST#3107", "2026-12-06#10482", "24.9"], ["CUST#4410", "2026-12-04#10471", "131.6"], ["CUST#1802", "2026-12-06#10486", "45"], ["CUST#0551", "2026-12-03#10466", "19.9"], ["CUST#2987", "2026-12-05#10480", "57.25"]];
export const DYUNPAID2 = [["CUST#3920", "2026-12-02#10461", "23.5"], ["CUST#0114", "2026-12-06#10490", "9.9"], ["CUST#4471", "2026-12-01#10455", "72"]];

// the table tab: a Scan's first page of orders, every customer
const CUSTS = ["CUST#0114", "CUST#0551", "CUST#0973", "CUST#1802", "CUST#2214", "CUST#2987", "CUST#3107", "CUST#3920", "CUST#4410", "CUST#4471"];
export const DYTABLE = Array.from({ length: 20 }, (_, i) => {
  const c = CUSTS[(i * 7) % 10], st = ["paid", "shipped", "delivered", "unpaid", "delivered", "shipped", "delivered", "cancelled", "paid", "delivered"][i % 10];
  return [c, `2026-12-${String(6 - (i % 6)).padStart(2, "0")}#${10490 - i}`, st, ["88.4", "12", "24.9", "131.6", "45", "19.9", "57.25", "23.5", "9.9", "72"][i % 10], "USD", ITEMS[(i + 2) % 6], ADDR[i % 7 === 4 ? 1 : 0], TAGS[(i + 1) % 6],
    i === 13 ? true : undefined, i === 11 ? "DEC-SALE" : undefined];
});
// the table's shape, from DescribeTable: keys, indexes, capacity, TTL, streams
export const DYKEYS = [["customer_id", "S", "Partition key (HASH)"], ["order_id", "S", "Sort key (RANGE)"]];
export const DYINDEXES = [
  ["by_status", "Global", "status (S)", "order_id (S)", "All attributes", "~48k", "Active"],
  ["by_total", "Local", "customer_id (S)", "total (N)", "Keys only", "~48k", "Active"],
];
