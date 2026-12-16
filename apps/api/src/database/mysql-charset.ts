// The collation of every MySQL connection. The tables use MySQL 8's default,
// utf8mb4_0900_ai_ci, but mysql2 connects with utf8mb4_unicode_ci unless told
// otherwise. A value the query itself produces, such as CAST(? AS CHAR(36)) in
// a derived table, takes the connection's collation, and comparing it with a
// column then fails with ER_CANT_AGGREGATE_2COLLATIONS (1267).
export const MYSQL_CHARSET = 'UTF8MB4_0900_AI_CI';
