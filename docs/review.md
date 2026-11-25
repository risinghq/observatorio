# Review

This is the analyst guide. The **Revisión** page turns the model's proposals and
the harvest's unreviewed facts into a confirmed graph. Writes need the analyst
role, and merges need the supervisor role. The review log records every action
with the acting user's email.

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

## Hechos sin revisar

The harvest runs a machine pass on each story it stores:

- A mention whose name, or one of whose aliases, matches a node is linked to it,
  ignoring case. Nodes from every domain are candidates, since a node belongs to
  no single domain. A node of the proposed type wins a tie. Two equally good
  nodes leave the mention in review.
- A mention that a claim needs and that matches no node becomes a node of its
  proposed type, with its text as an alias. A mention that no claim uses stays
  in review.
- A claim with both mentions linked becomes evidence on its edge, at the
  domain's weakest confidence (hipótesis) and marked unreviewed. The claim keeps
  the tagger's confidence as the suggestion. A claim the rules refuse stays in
  review.

This queue lists that evidence with the suggestion. **Validar** marks it
reviewed at the suggested confidence, or at the one picked in the batch bar.
**Descartar** deletes it and rejects its claim, and an edge with no evidence
left goes with it.

A node's profile on the Red page marks a relation «Sin revisar» while all its
evidence is unreviewed, and draws it as an amber dashed line in the ego graph;
its evidence list marks each unreviewed document. The Excel export carries a
«Revisado» column. Deleting a document drops its unreviewed evidence and any
edge left without evidence. A merge keeps the reviewed side when both nodes cite
the same document.

## Merges

This queue lists pairs of nodes that share a name or an alias, which may be
duplicates. Types are not compared, because a node filed under the wrong type is
the usual duplicate; the queue shows each node's type. A merge keeps the node
you choose and moves the other node's edges, aliases and attributes to it. A
merge cannot be undone, and only a supervisor runs it.

## Documents

This queue lists documents with their counts of mentions and claims. Filter it
by title or by «con propuestas pendientes».

- **Borrar** deletes the document with its mentions and claims. Confirmed edges
  stay. A supervisor deletes a document that backs confirmed evidence. The
  deleted ref is recorded, and the harvest does not add it again.
- **Subir CSV cerrado** loads a CSV with `titulo` and `texto` (required),
  `fecha` and `fuente`. Each document is restricted, so no hosted model reads
  it. Uploading the same text twice duplicates nothing.
