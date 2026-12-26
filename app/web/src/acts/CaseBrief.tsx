import { useApi, type Act, type ActSources } from "../api.ts";
import { Link } from "../Link.tsx";
import { Accused } from "./Accused.tsx";
import css from "./CaseBrief.module.css";
import { attackFacts } from "./facts.ts";
import { Facts } from "./Facts.tsx";
import { History } from "./History.tsx";

/** An open row: enough of a case to check it without leaving the list. */
export function CaseBrief({ act }: { act: Act }) {
  const { data, error } = useApi<ActSources>(`/acts/${act.id}`);
  return (
    <div className={css.brief}>
      <p>
        <Link to={{ page: "hechos", id: act.id }} className={css.whole}>
          Ver el caso completo
        </Link>
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <p className="muted">Cargando noticias…</p>}
      {data && (
        <>
          <div className={css.facts}>
            <Facts facts={attackFacts(data.act, data.detail)} />
            <Accused groups={data.act.groups} sources={data.sources} />
          </div>
          <History steps={data.steps} sources={data.sources} />
        </>
      )}
    </div>
  );
}
