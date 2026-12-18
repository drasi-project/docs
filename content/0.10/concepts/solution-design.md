---
title: Change-driven solutions
description: Patterns for observing changes, conditions, collections, and the absence of change.
section: explanation
weight: 60
related:
  - label: Curbside pickup tutorial
    href: /0.10/drasi-server/tutorials/curbside-pickup/
  - label: Continuous Queries
    href: /0.10/concepts/continuous-queries/
  - label: Continuous Models
    href: /0.10/concepts/continuous-models/
---

Drasi simplifies building change-driven solutions by letting you focus on
*which* changes matter rather than *how* to detect and process them. This page
describes four ways to use Drasi, from observing simple changes to maintaining
live collections and responding to time. Each builds on the one before it, so
you can adopt Drasi gradually:

1. [Observing changes](#observing-changes): detect the creation, modification,
   and deletion of data in one or more systems, and act on them.
2. [Observing conditions](#observing-conditions): detect when changes cause a
   condition to become true, including conditions that span several entities and
   the relationships between them.
3. [Observing collections](#observing-collections): maintain a live collection
   of everything that meets your criteria, and act as items join or leave it.
4. [Observing the absence of change](#observing-the-absence-of-change): detect
   when something expected does *not* happen in time.

The only difference between these approaches is how much of Drasi you use. The
richer approaches use more Sources, more expressive Continuous Queries, and more
of Drasi's Reactions. In return, they push more responsibility onto Drasi, so
you write and maintain less code.

## Observing changes

Most systems that offer change notifications report every creation, update, or
deletion of an entity as a discrete event. A retail system might report changes
to orders, products, and customers. Database change logs are the most common
example: they record every row that is created, updated, or deleted.

These notifications have a fixed shape, decided when the source system was
designed. Consumers must filter large volumes of changes to find the ones they
care about, keep state to understand what actually changed, and call back to
the source system for related data. The logic is the consumer's to write and
maintain, and requirement changes often mean code changes.

With Drasi, observing these changes takes one query and no code. This query
reports when an incident is created or deleted, and the new values when one of
the returned properties changes, with just the properties your solution needs:

```cypher
MATCH (i:Incident)
RETURN
  elementId(i) AS IncidentId,
  i.severity AS IncidentSeverity,
  i.description AS IncidentDescription
```

Any Reaction can then deliver the changes to a downstream system.

## Observing conditions

More flexible notification systems let consumers choose which events they
receive, using event types, property filters, or rules. This lets you think
less about low-level data changes and more about conditions becoming true. For
example, when:

- an incident becomes critical;
- an order becomes ready for pickup;
- a room's temperature exceeds 27 °C;
- a store's occupancy exceeds 100 people.

Cypher and GQL make conditions like these simple to express. This query
includes an incident when it is environmental and its severity is critical or
extreme:

```cypher
MATCH (i:Incident {type:'environmental'})
WHERE i.severity IN ['critical', 'extreme']
RETURN
  elementId(i) AS IncidentId,
  i.severity AS IncidentSeverity,
  i.description AS IncidentDescription
```

Conditions can span connected elements. This query also requires the incident
to occur in a region that is part of North America:

```cypher
MATCH
  (i:Incident {type:'environmental'})-[:OCCURS_IN]->(r:Region)-[:PART_OF]->(:Continent {id:'NA'})
WHERE
  i.severity IN ['critical', 'extreme']
RETURN
  elementId(i) AS IncidentId,
  i.severity AS IncidentSeverity,
  i.description AS IncidentDescription,
  r.name AS RegionName
```

With one query and no code, you detect complex conditions in a system that has
no rule-based notifications of its own.

## Observing collections

Observing conditions tells you when something becomes true. **Observing
collections** maintains a live set of everything that matches your criteria,
and tells you when items **join** or **leave** that set. Instead of reacting to
individual events, you stay aware of a whole category of things and respond to
changes in its membership. For example:

- **Curbside pickup:** every ready order whose customer's vehicle is at the
  curb.
- **At-risk shipments:** every temperature-sensitive shipment in transit through
  a region with weather delays.
- **Service-level breaches:** every support ticket past its response deadline
  with no agent assigned.
- **Delivery opportunities:** every driver within ten minutes of a customer whose
  order is ready but not dispatched.

Collections like these span several systems and change constantly. Without
Drasi, each needs custom code to poll several databases, keep state about what
is in the collection, detect when items enter or leave, and join data across
systems. With Drasi, a Continuous Query defines the collection and Drasi does
the rest.

The [Curbside pickup tutorial](/0.10/drasi-server/tutorials/curbside-pickup/)
builds the first example. Orders are in PostgreSQL and vehicles are in MySQL.
One query joins them into `Pickup` rows, and another maintains the ready orders
whose drivers have arrived:

```cypher
MATCH (p:Pickup)
WHERE p.orderStatus = 'ready' AND p.vehicleLocation = 'Curbside'
RETURN
  p.orderId AS orderId,
  p.driverName AS driverName,
  p.vehicleId AS vehicleId
```

The collection changes as orders become ready, vehicles arrive or leave, and
orders are handed over. A dashboard served by the SSE Reaction shows exactly
who needs attention, without polling and without stale data.

Collections offer:

- **Membership changes.** You learn that an item joined or left, without
  tracking state yourself. When a vehicle leaves, you know that customer is no
  longer waiting.
- **Visibility across systems.** One collection can combine data that lives in
  separate systems.
- **Live aggregates.** Because Drasi maintains the collection, a count such as
  "four customers waiting" stays current.
- **Live user interfaces.** An application can show the current collection and
  receive each change as it happens.

## Observing the absence of change

Some of the most important conditions involve something that *doesn't* happen:
an order that isn't picked up, a shipment that isn't scanned, a sensor that
stops reporting. Nothing changes at the moment these conditions become true, so
a solution that only reacts to changes never notices them.

Drasi's time functions make these conditions part of the query. The curbside
tutorial flags a driver who has waited at the curb for more than ten seconds
while the order is still not ready:

```cypher
MATCH (p:Pickup)
WHERE drasi.trueFor(
  p.orderStatus <> 'ready' AND p.vehicleLocation = 'Curbside',
  duration({ seconds: 10 }))
RETURN p.orderId AS orderId, p.customerName AS customerName
```

Drasi schedules the check itself. If the order becomes ready or the driver
leaves first, the check is canceled, and nothing is reported. See
[Drasi functions](/0.10/reference/query-language/drasi-custom-functions/).

## Beyond queries: compose decisions

A Continuous Query describes *what is true*. Many solutions also need to decide
*what to do*. Because a query is one kind of
[Continuous Model](/0.10/concepts/continuous-models/), its results can feed
other models that keep decisions current: a policy that applies rules, or an
optimizer that keeps a plan up to date as conditions change. A Reaction then
carries out the decision.

## Change-enabled systems

The approaches above detect change in existing systems. Consider Drasi too when
you build a system that others should be able to observe. Instead of designing
and building your own change notification service, you can give downstream
teams Drasi, and let them describe the changes they care about. You avoid a
great deal of design and development, and they get a richer, more flexible way
to detect and react to change in your system.
