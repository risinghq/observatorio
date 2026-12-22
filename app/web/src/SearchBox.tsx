import { useState } from "react";

import { Field } from "./Field.tsx";

/** A search that runs on Enter or its button, not on every letter. */
export function SearchBox({
  initial,
  label,
  onSearch,
}: {
  initial: string;
  label: string;
  onSearch: (q: string) => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <form
      className="search-box"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(text.trim());
      }}
    >
      <Field label={label}>
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      <button type="submit">Buscar</button>
    </form>
  );
}
