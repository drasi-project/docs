---
title: Cypher Query Language
description: openCypher subset supported by Drasi
section: reference
related:
  - label: Write Continuous Queries
    href: /0.10/drasi-lib/tutorials/developer-guide/03-write-continuous-queries/
  - label: Query model configuration
    href: /0.10/reference/components/continuous-models/query/configuration/
  - label: Query-language essentials
    href: /0.10/drasi-lib/tutorials/developer-guide/appendix-c-query-language-essentials/
---

Continuous Queries are written using a subset of the Cypher Query Language. Neo4j, the original creators of Cypher, provide resources for learning the language:
  - [Getting Started](https://neo4j.com/docs/getting-started/cypher-intro/)
  - [Cheat Sheet](https://neo4j.com/docs/cypher-cheat-sheet/current/)

## Cypher Support
Drasi currently supports the following subset of the Cypher Query Language:
- MATCH clause:
  - Path patterns containing:
    - nodes and relations
    - variable binding
    - label expressions
    - property key-value expressions
    - WHERE clauses
    - Fixed-length paths
- OPTIONAL MATCH clause
- WITH clause
- WHERE clause
- RETURN clause
  - Aliases on RETURN values
  - Non-aggregated RETURN values are automatically used as aggregation groups
- Query Parameters
- Data Types:
  - Basic: BOOLEAN, FLOAT, INTEGER, STRING, NULL
  - Temporal: DATE, DURATION, LOCAL DATETIME, LOCAL TIME, ZONED DATETIME, ZONED TIME
  - Structured: LIST, MAP
- Operators:
  - Property: . 
  - Boolean: AND, OR, NOT
  - Mathematical: +, -, *, /, %, ^
  - Comparison: =, !=, >, >=, <, <=, IS NULL, IS NOT NULL
  - String: + (concatenation), STARTS WITH, ENDS WITH, CONTAINS
  - Temporal: +, -
  - Map: ., []
  - List: +, IN, []
- Functions:
  - Scalar: 
    - elementId, head, last, timestamp
    - char_length, character_length, size
    - toInteger, toIntegerOrNull, toFloat, toFloatOrNull, toBoolean, toBooleanOrNull
  - Aggregating: count, sum, avg, min, max, collect in both WITH and RETURN clauses
  - List: reduce, tail, range 
  - Numeric: abs, ceil, floor, rand, round, sign
  - String: left, ltrim, replace, reverse, right, rtrim, split, substring, toLower, toString, toStringOrNull, toUpper, trim
  - Temporal: 
    - Instant: date, datetime, localdatetime, localtime, time
    - Duration: duration, duration.between, duration.inMonths, duration.inDays, duration.inSeconds
  - CASE expressions:
    - simple and generic forms

*Functions that are not documented in the openCypher [Cypher Query Language Reference](https://s3.amazonaws.com/artifacts.opencypher.org/openCypher9.pdf), are based on [Neo4js Cypher version 4.4 documentation](https://neo4j.com/docs/cypher-manual/4.4/functions/temporal/)*

## Identifier Escaping

Labels, property names, and variable names can be escaped by enclosing them in backticks. Use this form for identifiers containing spaces or dashes, or when an identifier conflicts with a reserved word.

This is particularly common when working with data sources that have labels or property names containing dashes, or when your data contains identifiers that match Cypher reserved words like `MATCH`, `WHERE`, `RETURN`, etc. For example, if you have a label called `Customer-Account`, a property named `first-name`, or a label that conflicts with a reserved word like `Match`, you would need to escape them using backticks.

### Examples

```cypher
// Escaping a label with dashes
MATCH (c:`Customer-Account`)
RETURN c

// Escaping property names with special characters
MATCH (p:Person)
RETURN p.`first-name`, p.`last-name`

// Escaping identifiers that conflict with reserved words
MATCH (m:`Match`)  // 'Match' conflicts with the MATCH keyword
RETURN m.`return`  // 'return' conflicts with the RETURN keyword

// Escaping variable names (though this is less common)
MATCH (`customer-node`:Customer)
RETURN `customer-node`.name
```

Without backticks, these identifiers would cause syntax errors as Cypher would interpret the dashes as subtraction operators or mistake the identifiers for reserved keywords.
