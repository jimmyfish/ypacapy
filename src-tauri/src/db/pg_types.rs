//! PostgreSQL types that raw SQL leaves unnamed

use std::collections::HashMap;

use super::{catalog, col, Pool, ResultSet};

/// Names the result columns raw SQL left as "?" (types sqlx does not know: enums, domains, extension types)
/// with one pg_type lookup by OID, and gives enum columns their labels. Runs only when such a column came back.
/// A failed lookup leaves the columns as they were.
pub async fn name(pool: &Pool, sets: &mut [ResultSet]) {
    let mut oids: Vec<u32> = sets.iter().flat_map(|s| s.columns.iter().filter_map(|c| c.oid)).collect();
    oids.sort_unstable();
    oids.dedup();
    if oids.is_empty() {
        return;
    }
    let list = format!("{{{}}}", oids.iter().map(u32::to_string).collect::<Vec<_>>().join(","));
    let Ok(rows) = catalog(
        pool,
        "select t.oid::text, format_type(t.oid, null), \
         (select json_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid)::text \
         from pg_type t where t.oid = any($1::oid[])",
        &[&list],
    )
    .await
    else {
        return;
    };
    let named: HashMap<u32, (String, Option<Vec<String>>)> = rows
        .iter()
        .filter_map(|r| {
            let oid = col(r, 0).parse().ok()?;
            let labels = r.get(2).cloned().flatten().and_then(|j| serde_json::from_str(&j).ok());
            Some((oid, (col(r, 1), labels)))
        })
        .collect();
    for c in sets.iter_mut().flat_map(|s| s.columns.iter_mut()) {
        if let Some((ty, labels)) = c.oid.and_then(|o| named.get(&o)) {
            c.ty = ty.clone();
            c.enum_values = labels.clone();
        }
    }
}
