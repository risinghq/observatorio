# Review

This is the analyst guide. The **Revisión** page turns the model's proposals
into a confirmed graph. Writes need the analyst role, and merges need the
supervisor role. The review log records every action with the acting user's
email.

Each queue is a table. Tick several rows to act on them together, or tick one
row to open its detail panel. If one row in a batch fails, the rest go on and
the errors are listed at the end. Mentions, claims and documents show up to 100
rows per page. Use **Anterior** and **Siguiente** to move through them; mentions
and claims start with the newest proposals.

The **Manual** page in the app holds the coding rules in Spanish: what counts as
an event, how to pick a type, place and actors, what each confidence level means
and what may never be recorded. This guide covers the page's mechanics; the
Manual covers the judgement.

## Mentions

A mention is a name the model found in a document that has no node yet. The
harvest proposes a type for it, shown under the name. A mention has three
outcomes:

- Link it to a node: pick a candidate from the list, which is ordered by exact
  alias and then by name similarity, or search for the node by name or alias.
- **Crear y vincular**, under «Nodo nuevo», turns it into a new node and keeps
  its text as an alias. The type starts at the proposed one. Change it, or edit
  the name, if needed.
- **Descartar** withdraws it and rejects its pending claims.

## Claims

A claim links two mentions ("X operates in Y"). A claim is confirmed only when
both mentions are linked to a node. If one is missing, the row says so and the
confirmation fails with the reason.

On confirmation, the edge is created or reused, and the claim becomes evidence
with its document, confidence and excerpt. If the edge type takes a period
(leads, member of, operates in, attends), the detail panel shows «Válido desde»
and «Válido hasta». Rejecting a claim withdraws it.

## Merges

This queue lists pairs of nodes that share a name or an alias, which may be
duplicates. A merge keeps the node you choose and moves the other node's edges,
aliases and attributes to it. A merge cannot be undone, and only a supervisor
runs it.

## Documents

This queue lists documents with their counts of mentions and claims. Filter it
by title or by «con propuestas pendientes».

- **Borrar** deletes the document with its mentions and claims. Confirmed edges
  stay. A supervisor deletes a document that backs confirmed evidence. The
  deleted ref is recorded, and the harvest does not add it again.
- **Subir CSV cerrado** loads a CSV with `titulo` and `texto` (required),
  `fecha` and `fuente`. Each document is restricted, so no hosted model reads
  it. Uploading the same text twice duplicates nothing.
