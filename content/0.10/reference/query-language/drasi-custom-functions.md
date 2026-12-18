---
title: Drasi Custom Functions
description: Extended functions for continuous query processing
section: reference
related:
  - label: Write Continuous Queries
    href: /0.10/drasi-lib/tutorials/developer-guide/03-write-continuous-queries/
  - label: Query model configuration
    href: /0.10/reference/components/continuous-models/query/configuration/
  - label: Query-language essentials
    href: /0.10/drasi-lib/tutorials/developer-guide/appendix-c-query-language-essentials/
---

The Continuous Query model extends Cypher and GQL with functions for change
metadata, previous values, history, time-based evaluation, and aggregation.
These functions belong to the query model; other Continuous Model kinds
implement their own processing logic.

| Function                | Description                           |
|-------------------------|---------------------------------------|
| **[METADATA FUNCTIONS](#drasi-metadata-functions)** ||
| [drasi.changeDateTime](#drasichangedatetime) | Gets a ZONED DATETIME of when a specified element was changed |
| **[DELTA FUNCTIONS](#drasi-delta-functions)** ||
| [drasi.previousValue](#drasipreviousvalue) | Gets the value of an expression within a query as it was before the current change |
| [drasi.previousDistinctValue](#drasipreviousdistinctvalue) | Gets the previous value of an expression within a query that was different from the current value  |
| **[LIST FUNCTIONS](#drasi-list-functions)** ||
| [drasi.listMin](#drasilistmin)  | Returns the minimum value contained in a LIST |
| [drasi.listMax](#drasilistmax)  | Returns the maximum value contained in a LIST |
| **[TEMPORAL FUNCTIONS](#drasi-temporal-functions)** ||
| [drasi.getVersionByTimestamp](#drasigetversionbytimestamp) | Retrieves the version of a specified Element as it was at a specified point in time |
| [drasi.getVersionsByTimeRange](#drasigetversionsbytimerange) | Retrieves a LIST of all versions of a specified Element that existed within a specified time range |
| **[FUTURE FUNCTIONS](#drasi-future-functions)** ||
| [drasi.trueLater](#drasitruelater) | Evaluates a BOOLEAN expression at a specified later time |
| [drasi.trueUntil](#drasitrueuntil) | Evaluates if a BOOLEAN expression remains TRUE until a specified later time |
| [drasi.trueFor](#drasitruefor) | Evaluates if a BOOLEAN expression remains TRUE for a specified duration |
| **[WINDOWING FUNCTIONS](#drasi-windowing-functions)** ||
| [drasi.slidingWindow](#drasislidingwindow) | Applies an aggregation function over a sliding time window |
| **[STATISTICAL FUNCTIONS](#drasi-statistical-functions)** ||
| [drasi.linearGradient](#drasilineargradient) | Fits a straight line to a set of X and Y coordinates and returns the slope of that line |


## Drasi metadata functions

### drasi.changeDateTime()
The `drasi.changeDateTime` function returns the ZONED DATETIME of when the provided element was last changed.

#### Syntax
```cypher
drasi.changeDateTime(element)
```

#### Arguments
The `drasi.changeDateTime` function accepts one argument:

| Name | Type | Description |
|-------------------------|-----------------------|----------------|
| element | ELEMENT | A Node or Relation.|

#### Returns

The `drasi.changeDateTime` function returns a ZONED DATETIME. 


## Drasi delta functions

### drasi.previousValue()
The `drasi.previousValue` function returns the value of an expression within a query as it was before the current change.

#### Syntax
```cypher
drasi.previousValue(expression, default)
```

#### Arguments

| Name | Type | Description |
|-------------------------|-----------------------|----------------|
| expression | EXPRESSION | An expression that resolves to a scalar value.|
| default (optional) | EXPRESSION | The default value, if there has not yet been a value for this expression before the current change.|

#### Returns

The `drasi.previousValue` function returns the value of the given expression as it was before the current change.

#### Example

For example, if we wanted to know when any `Task` changes from the `pending` state to the `active` state. This could be achieved with the following clause:

```sql
WHERE t.state = 'active' AND drasi.previousValue(t.state) = 'pending'
```

In this case:
 - When the `Task` transitions from `pending` to `active`, this clause will evaluate to `true`
 - When the `Task` transitions from `cancelled` to `active`, this clause will evaluate to `false`
 - When the `Task` had already transitioned from `pending` to `active` but subsequently the `tag` field was changed but the `state` field remained as `active`, this clause will evaluate to `false` because the value of `t.state` was also `active` prior to the final change


### drasi.previousDistinctValue()
The `drasi.previousDistinctValue` function returns the previous value of an expression within a query that was different from the current value of that expression. 

#### Syntax
```cypher
drasi.previousDistinctValue(expression, default)
```

#### Arguments

| Name | Type | Description |
|-------------------------|-----------------------|----------------|
| expression | EXPRESSION | An expression that resolves to a scalar value.|
| default (optional) | EXPRESSION | The default value, if there has not yet been a value for this expression before the current change.|

#### Returns

The `drasi.previousDistinctValue` function returns the previous value of an expression within a query that was different from the current value of that expression.


#### Example

For example, if we wanted to keep a result set of all the `Tasks` that are currently in the `active` state but which the immediately previous state was `pending`. This could be achieved with the following clause:

```sql
WHERE t.state = 'active' AND drasi.previousDistinctValue(t.state) = 'pending'
```

In this case:
 - When the `Task` transitions from `pending` to `active`, this clause will evaluate to `true`
 - When the `Task` transitions from `cancelled` to `active`, this clause will evaluate to `false`
 - When the `Task` had already transitioned from `pending` to `active` but subsequently the `tag` field was changed but the `state` field remained as `active`, this clause will evaluate to `true` because the previously distinct value of `t.state` was `pending` even though it was not altered by the final change


## Drasi list functions
Drasi LIST functions simplify some LIST handling operations that are common in Drasi Continuous Queries.

### drasi.listMin()
The `drasi.listMin` function returns the minimum value contained in a LIST. Null values are ignored.

#### Syntax
```cypher
drasi.listMin(list)
```

#### Arguments
The `drasi.listMin` function accepts one argument:

| Name | Type | Description |
|-------------------------|-----------------------|----------------|
| list | LIST | The list of values from which to return the minimum value.|

#### Returns

The `drasi.listMin` function returns a single value, which is the minimum value from the provided list. Determination of which value is minimum depends on the types of values in the list. For example:

- drasi.listMin([45, 33, 66]) returns 33
- drasi.listMin(["banana", "apple", "peach"]) returns "apple"
- drasi.listMin(null) returns null

### drasi.listMax()
The `drasi.listMax` function returns the maximum value contained in a LIST. Null values are ignored.

#### Syntax
```cypher
drasi.listMax(list)
```

#### Arguments
The `drasi.listMax` function accepts one argument:

| Name | Type | Description |
|-------------------------|-----------------------|----------------|
| list | LIST | The list of values from which to return the maximum value.|

#### Returns

The `drasi.listMax` function returns a single value, which is the maximum value from the provided list. Determination of which value is maximum depends on the types of values in the list. For example:

- drasi.listMax([45, 33, 66]) returns 66
- drasi.listMax(["banana", "apple", "peach"]) returns "peach"
- drasi.listMax(null) returns null

## Drasi temporal functions
Drasi TEMPORAL functions make it possible to write Continuous Queries that use previous values of Nodes and Relations in the logic of the query.

A query using these history functions needs an archive index containing the
requested element versions. See the [runtime requirements](#runtime-requirements).

### drasi.getVersionByTimestamp()
The `drasi.getVersionByTimestamp` function returns the version of a specified Element as it was at the specified time.

The query requires an archive index containing the requested version.

#### Syntax
```cypher
drasi.getVersionByTimestamp(element, timestamp)
```

#### Arguments
The `drasi.getVersionByTimestamp` function accepts two arguments:

| Name | Type | Description |
|-------------------------|-----------------------|----------------|
| element | ELEMENT | A Node or Relation.|
| timestamp | DATE, DATETIME, or INTEGER | The timestamp used to lookup the value of the specified Element. |

#### Returns

The `drasi.getVersionByTimestamp` function returns an Element (Node or Relation). 

### drasi.getVersionsByTimeRange()
The `drasi.getVersionsByTimeRange` function returns a LIST containing all the versions of a specified Element that exist between two points in time.

The query requires an archive index containing the requested versions.

#### Syntax
```cypher
drasi.getVersionsByTimeRange(element, from_timestamp, to_timestamp, include_initial_version)
```

#### Arguments
The `drasi.getVersionsByTimeRange` function accepts four arguments:

| Name | Type | Description |
|-------------------------|-----------------------|----------------|
| element | ELEMENT | A Node or Relation.|
| from_timestamp | DATE, DATETIME, or INTEGER | The start of the time range. |
| to_timestamp | DATE, DATETIME, or INTEGER | The end of the time range. |
| include_initial_version | BOOLEAN | If TRUE, tells Drasi to also include the Element version prior to *from_timestamp* if *from_timestamp* is less than the timestamp of the first version that would normally be included in the range. This enables you to ensure you have the value of the Element as it was the start of the specified range. |

#### Returns

The `drasi.getVersionsByTimeRange` function returns a LIST of Elements (Node or Relation). 

## Drasi future functions
Drasi FUTURE functions makes it possible to use Continuous Queries in situations where it is important to react to the  **absence** of change. For example, if it is important to know when Invoices become 10 days overdue, or which customers haven't logged in to their account for over 2 weeks. Both of these situations (depending on the database schema) might only occur as a result of no change being made to the Invoice or Customer record.

### drasi.trueLater()
The `drasi.trueLater` function makes it possible to write Continuous Queries that evaluate a BOOLEAN expression at a specific point in time, instead of at the point in time when the change being processed occurred.  

#### Syntax
```cypher
drasi.trueLater(expression, timestamp)
```

#### Arguments
The `drasi.trueLater` function accepts two arguments:

| Name | Type | Description |
|-------------------------|-----------------------|----------------|
| expression | BOOLEAN expression | The BOOLEAN expression to evaluate.|
| timestamp | DATE, DATETIME, or INTEGER | The time at which the *expression* should be evaluated. |

#### Returns
If *timestamp* is **less than or equal to** the query clock's current time,
`drasi.trueLater` returns the value of *expression*. Otherwise it returns the
special value `drasi.awaiting` and schedules the current solution for
re-evaluation at *timestamp*. Integer timestamps are milliseconds since the
Unix epoch.

More formally:

| Conditions | Schedule | Return |
|--|--|--|
| timestamp <= query_time AND expression == TRUE | n/a | TRUE |
| timestamp <= query_time AND expression == FALSE | n/a | FALSE |
| timestamp > query_time | queue re-evaluation | drasi.awaiting |

### drasi.trueUntil()
The `drasi.trueUntil` function makes it possible to write Continuous Queries that evaluate whether a BOOLEAN expression remains TRUE at least until a specific point in time.  

#### Syntax
```cypher
drasi.trueUntil(expression, timestamp)
```

#### Arguments
The `drasi.trueUntil` function accepts two arguments:

| Name | Type | Description |
|-------------------------|-----------------------|----------------|
| expression | BOOLEAN expression | The BOOLEAN expression to evaluate.|
| timestamp | DATE, DATETIME, or INTEGER | The time until which the expression should remain TRUE. |

#### Returns
- If *timestamp* is **less than or equal to** the query clock's current time, `drasi.trueUntil` returns the value of *expression*.
- Otherwise, if *expression* evaluates to TRUE, `drasi.trueUntil` will return the special value `drasi.awaiting` indicating that Drasi has scheduled the solution currently being evaluated to be re-evaluated (for remaining TRUE) at the time specified by *timestamp*.
- If, at any time before *timestamp*, expression is found to be FALSE, `drasi.trueUntil` returns FALSE and cancels any currently scheduled reprocessing for the current solution.

More formally:

| Conditions | Schedule | Return |
|--|--|--|
| timestamp <= query_time AND expression == TRUE | n/a | TRUE |
| timestamp <= query_time AND expression == FALSE | remove queued re-evaluation (if any) | FALSE |
| timestamp > query_time AND expression == TRUE | queue re-evaluation at timestamp | drasi.awaiting |
| timestamp > query_time AND expression == FALSE | remove queued re-evaluation (if any) | FALSE |

### drasi.trueFor()
The `drasi.trueFor` function makes it possible to write Continuous Queries that evaluate whether a BOOLEAN expression remains TRUE for at least a period of time from the time at which the change being evaluated occurred.  

#### Syntax
```cypher
drasi.trueFor(expression, duration)
```

#### Arguments
The `drasi.trueFor` function accepts two arguments:

| Name | Type | Description |
|-------------------------|-----------------------|----------------|
| expression | BOOLEAN expression | The BOOLEAN expression to evaluate.|
| duration | DURATION or INTEGER | The duration for which *expression* should remain TRUE. Integers are milliseconds. |

#### Returns
- If the time when *expression* became TRUE plus *duration* is **less than or equal to** the query clock's current time, `drasi.trueFor` returns the value of *expression*.
- Otherwise, if *expression* evaluates to TRUE, `drasi.trueFor` returns `drasi.awaiting` and schedules re-evaluation for the time the expression first became TRUE plus *duration*.
- If *expression* becomes FALSE before *duration* passes, `drasi.trueFor` returns FALSE and cancels any scheduled re-evaluation for the current solution.

More formally:

| Conditions | Schedule | Return |
|--|--|--|
| expression_true_time == NULL AND expression == TRUE | queue re-evaluation at the change's transaction time + duration | drasi.awaiting |
| expression_true_time == NULL AND expression == FALSE | n/a | FALSE |
| expression_true_time + duration <= query_time AND expression == TRUE | n/a | TRUE |
| expression_true_time + duration <= query_time AND expression == FALSE | remove queued re-evaluation (if any) | FALSE |
| expression_true_time + duration > query_time AND expression == TRUE | n/a | drasi.awaiting |
| expression_true_time + duration > query_time AND expression == FALSE | remove queued re-evaluation (if any) | FALSE |

## Drasi windowing functions
Drasi WINDOWING functions enable time-based windowing operations over data streams, allowing you to perform calculations over sliding time windows.

### drasi.slidingWindow()
The `drasi.slidingWindow` function makes it possible to write Continuous Queries that apply aggregation functions over a sliding time window. This enables calculations like moving averages, rolling maximums, or other time-based aggregations that update as data changes over time.

#### Syntax
```cypher
drasi.slidingWindow(duration, aggregation_expression)
```

#### Arguments
The `drasi.slidingWindow` function accepts two arguments:

| Name | Type | Description |
|-------------------------|-----------------------|----------------|
| duration | DURATION or INTEGER | The window size. Integers are milliseconds.|
| aggregation_expression | AGGREGATION expression | An aggregation expression (such as `max()`, `avg()`, `min()`, `sum()`, etc.) to apply over the time window. |

#### Returns
The `drasi.slidingWindow` function returns the result of the aggregation expression computed over all values within the specified time window from the current time.

#### Example

The following example calculates a 10-second sliding maximum, a 20-second sliding maximum, and a 10-second sliding average of price values:

```cypher
MATCH 
  (p:Price)
RETURN
  p.Group AS group,
  drasi.slidingWindow(duration({ seconds: 10 }), max(p.Value)) AS slidingMax10,
  drasi.slidingWindow(duration({ seconds: 20 }), max(p.Value)) AS slidingMax20,
  drasi.slidingWindow(duration({ seconds: 10 }), avg(p.Value)) AS slidingAvg10
```

In this example:
- `slidingMax10` returns the maximum price value within the last 10 seconds
- `slidingMax20` returns the maximum price value within the last 20 seconds  
- `slidingAvg10` returns the average price value within the last 10 seconds

As new price values arrive or old values age out of the time window, the sliding window calculations automatically update to reflect the current window of data.

#### Behavior with Insert, Update, and Delete Operations

Unlike traditional event streams, Drasi's sliding window function operates on uniquely identified graph elements, which means it handles insert, update, and delete operations in a specific way. The window tracks the **identity** of anchor graph elements rather than treating each change as an independent event.

**Key Behavior**: When an element in the window is updated, its value is modified in place rather than creating a duplicate entry. This means the element moves to the front of the window with its new value, maintaining a count of 1 for that element.

**Example**

Consider the following query that projects four different windows over the same data:

```cypher
MATCH  
  (p:Price) 
RETURN 
  drasi.slidingWindow(duration({ seconds: 10 }), avg(p.Value)) AS avg10, 
  drasi.slidingWindow(duration({ seconds: 10 }), count(p)) AS count10, 
  drasi.slidingWindow(duration({ seconds: 10 }), max(p.Value)) AS max10, 
  drasi.slidingWindow(duration({ seconds: 20 }), max(p.Value)) AS max20
```

The following table illustrates the results of inserting elements A, B, C, and D, followed by updating D:

| Op (ID, Value) | Time (sec) | avg10 | count10 | max10 | max20 |
|----------------|------------|-------|---------|-------|-------|
| INSERT (A, 100) | 0 | 100 | 1 | 100 | 100 |
| INSERT (B, 120) | 1 | 110 | 2 | 120 | 120 |
| INSERT (C, 80) | 2 | 100 | 3 | 120 | 120 |
| INSERT (D, 100) | 25 | 100 | 1 | 100 | 100 |
| UPDATE (D, 80) | 30 | 80 | 1 | 80 | 80 |

By t=25, A, B, and C have aged out of both windows. The table shows results
after data changes; the scheduler also re-evaluates results when window entries
expire.

**Important Note**: When element D is updated at t=30 from value 100 to 80, the average and max values drop to 80 even though the previous value of 100 is still within the time window. This occurs because Drasi tracks the identity of the anchor graph element tied to the original change. When the element's value is updated, it is not duplicated in the window but rather moved to the front with the new value.

This behavior is particularly intuitive for `sum()` and `count()` aggregations, where you would expect the count to remain at 1 through an update rather than becoming 2. It ensures that each unique graph element contributes only once to the window calculation, regardless of how many times it has been updated.

## Drasi statistical functions

### drasi.linearGradient()
The `drasi.linearGradient` function fits a straight line to a set of X and Y
coordinates and returns its slope. As values are added, removed, or updated,
the slope changes to reflect the current data. The function does not return
the line's intercept.

#### Syntax
```cypher
drasi.linearGradient(x, y)
```

#### Arguments
The `drasi.linearGradient` function accepts two arguments:

| Name | Type | Description |
|-------------------------|-----------------------|----------------|
| x | expression | An expression that returns the X value (independent variable) |
| y | expression | An expression that returns the Y value (dependent variable) |

#### Returns
The slope of the line that best fits the current data set. A slope alone is not
a predicted Y value: a prediction also requires the line's intercept.

#### Example

The following example will return the gradient of each line, given the known points associated with that line.

```cypher
MATCH
  (l:Line)-[:HAS]->(p:Point)
RETURN
  l.id as LineId,
  drasi.linearGradient(p.x, p.y) as Gradient
```

## Runtime requirements

History functions require an archive index containing the requested versions. Time-dependent functions use the query scheduler. Their availability does not imply that an arbitrary Source retains history or that a volatile graph will recover after a restart. Check the [query model configuration](/0.10/reference/components/continuous-models/query/configuration/), [capabilities](/0.10/reference/capabilities/), and the [query-language essentials](/0.10/drasi-lib/tutorials/developer-guide/appendix-c-query-language-essentials/) when choosing the required resources.
