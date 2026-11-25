\set QUIET on
\pset format unaligned
\pset tuples_only on
SET search_path TO pg_catalog;

-- Include the Prisma ledger so its additions are visible in the diff.
WITH public_relations AS (
    SELECT c.*
    FROM pg_class AS c
    JOIN pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
),
tables AS (
    SELECT * FROM public_relations WHERE relkind IN ('r', 'p')
),
inventory AS (
    SELECT jsonb_build_array('schema', nspname) AS item
    FROM pg_namespace WHERE nspname = 'public'

    UNION ALL
    SELECT jsonb_build_array('database_collation', datcollate, datctype)
    FROM pg_database WHERE datname = current_database()

    UNION ALL
    SELECT jsonb_build_array('table', relname, relkind, relpersistence, amname)
    FROM tables LEFT JOIN pg_am ON pg_am.oid = relam

    UNION ALL
    SELECT jsonb_build_array(
        'column', t.relname, a.attnum, a.attname, format_type(a.atttypid, a.atttypmod),
        a.atttypmod, a.attnotnull, a.attidentity, a.attgenerated, d.datetime_precision,
        n.nspname, c.collname, c.collisdeterministic, pg_get_expr(ad.adbin, ad.adrelid)
    )
    FROM tables AS t
    JOIN pg_attribute AS a ON a.attrelid = t.oid
    LEFT JOIN pg_collation AS c ON c.oid = a.attcollation
    LEFT JOIN pg_namespace AS n ON n.oid = c.collnamespace
    LEFT JOIN pg_attrdef AS ad ON ad.adrelid = t.oid AND ad.adnum = a.attnum
    LEFT JOIN information_schema.columns AS d
        ON d.table_schema = 'public' AND d.table_name = t.relname AND d.column_name = a.attname
    WHERE a.attnum > 0 AND NOT a.attisdropped

    UNION ALL
    SELECT jsonb_build_array(
        'constraint', t.relname, c.conname, c.contype, pg_get_constraintdef(c.oid),
        c.conkey, c.confkey, c.confmatchtype, c.confupdtype, c.confdeltype,
        c.condeferrable, c.condeferred, c.convalidated
    )
    FROM tables AS t JOIN pg_constraint AS c ON c.conrelid = t.oid

    UNION ALL
    SELECT jsonb_build_array(
        'index', t.relname, i.relname, pg_get_indexdef(x.indexrelid), x.indkey::text,
        x.indnkeyatts, x.indisunique, x.indisprimary, x.indisvalid, x.indisready
    )
    FROM tables AS t
    JOIN pg_index AS x ON x.indrelid = t.oid
    JOIN public_relations AS i ON i.oid = x.indexrelid

    UNION ALL
    SELECT jsonb_build_array(
        'sequence', s.relname, format_type(q.seqtypid, NULL),
        q.seqstart, q.seqincrement, q.seqmin, q.seqmax, q.seqcache, q.seqcycle,
        n.nspname, t.relname, a.attname, d.deptype
    )
    FROM public_relations AS s
    JOIN pg_sequence AS q ON q.seqrelid = s.oid
    LEFT JOIN pg_depend AS d ON d.classid = 'pg_class'::regclass AND d.objid = s.oid
        AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')
    LEFT JOIN pg_class AS t ON t.oid = d.refobjid
    LEFT JOIN pg_namespace AS n ON n.oid = t.relnamespace
    LEFT JOIN pg_attribute AS a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
)
SELECT item FROM inventory ORDER BY item::text COLLATE "C";
