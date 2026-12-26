import { useContext, useState } from "react";

import { hasRole, useApi, type GroupInfo, type Summary } from "../api.ts";
import type { User } from "../auth/session.ts";
import { FollowButton } from "../desk/FollowButton.tsx";
import { crimeName, formatCount, plural } from "../format.ts";
import { Link } from "../Link.tsx";
import { Heading, Method } from "../parts/Heading.tsx";
import { GoContext } from "../router.ts";
import { Failed } from "./Failed.tsx";
import { GroupAccusation } from "./GroupAccusation.tsx";
import { GroupCases } from "./GroupCases.tsx";
import { GroupCrimes } from "./GroupCrimes.tsx";
import { GroupEdit } from "./GroupEdit.tsx";
import { GroupMonths } from "./GroupMonths.tsx";
import css from "./GroupPage.module.css";
import { GroupPlaces } from "./GroupPlaces.tsx";
import { GroupRelations } from "./GroupRelations.tsx";

/** The days that tell whether a group is more in the news. */
const RECENT = 90;

/** One group at its own address: what the press says it does, where and with whom. */
export function GroupPage({ id, me }: { id: number; me: User }) {
  const info = useApi<GroupInfo>(`/groups/${id}`);
  const all = useApi<Summary>(`/acts/summary?group=${id}`);
  const accused = useApi<Summary>(`/acts/summary?group=${id}&accused=1`);
  const recent = useApi<Summary>(
    `/acts/summary?group=${id}&accused=1&days=${RECENT}`,
  );
  const loads = [info, all, accused, recent];
  const reload = () => loads.forEach((load) => load.reload());

  const error = loads.find((load) => load.error)?.error;
  if (error)
    return (
      <div className={css.page}>
        <Heading title="Grupo" />
        <Failed error={error} retry={reload} />
        <p>
          <Link to={{ page: "grupos" }}>Ver los grupos en las noticias</Link>
        </p>
      </div>
    );
  if (!info.data || !all.data || !accused.data || !recent.data)
    return <p className="empty">Cargando…</p>;

  // The address may hold a spelling that an analyst joined to another group.
  const { group } = info.data;
  const total = accused.data.total;
  return (
    <div className={css.page}>
      <GroupHead
        info={info.data}
        all={all.data}
        accused={accused.data}
        me={me}
        onEdit={reload}
      />
      {total > 0 && (
        <>
          <div className={css.pair}>
            <GroupAccusation group={group.id} summary={accused.data} />
            <GroupMonths
              summary={accused.data}
              recent={recent.data}
              days={RECENT}
            />
          </div>
          <GroupPlaces
            group={group.id}
            summary={accused.data}
            recent={recent.data}
            days={RECENT}
          />
          <GroupCrimes group={group.id} summary={accused.data} />
        </>
      )}
      <GroupRelations info={info.data} relations={all.data.relations} />
      <GroupCases
        group={group.id}
        accused={total > 0}
        total={all.data.total}
        hasMembers={info.data.members.length > 0}
      />
    </div>
  );
}

function GroupHead({
  info,
  all,
  accused,
  me,
  onEdit,
}: {
  info: GroupInfo;
  all: Summary;
  accused: Summary;
  me: User;
  onEdit: () => void;
}) {
  const go = useContext(GoContext);
  const [editing, setEditing] = useState(false);
  const { group, spellings } = info;
  const others = all.total - accused.total;
  return (
    <div className={css.head}>
      <Heading title={group.name}>
        <p className={css.lead}>{accusationText(accused)}</p>
        <p>
          {others > 0 &&
            `${accused.total ? "También aparece" : "Aparece"} en ${plural(others, "caso", "casos")} sin que lo acusen: como víctima, como rival o solo nombrado. `}
          Que una noticia acuse a un grupo no prueba que sea responsable.
        </p>
        {spellings.length > 0 && (
          <p>También escrito: {spellings.map((s) => s.name).join(", ")}.</p>
        )}
        {group.hidden > 0 && (
          <p>
            No sale en las listas: un analista indicó que este nombre no es un
            grupo.
          </p>
        )}
        <Method>
          <p>
            Contamos los casos en que alguna noticia dice que el grupo es autor
            o presunto autor. Tenemos las noticias desde enero de 2025; los
            casos de antes son los que esas noticias recuerdan. No son todos los
            delitos.
          </p>
        </Method>
      </Heading>
      <div className={css.actions}>
        <FollowButton query={{ group: String(group.id) }} />
        {hasRole(me, "analyst") && (
          <button
            type="button"
            aria-expanded={editing}
            onClick={() => setEditing(!editing)}
          >
            Corregir este grupo
          </button>
        )}
      </div>
      {editing && (
        <GroupEdit
          info={info}
          onDone={(to) =>
            to === group.id ? onEdit() : go({ page: "grupos", id: to })
          }
        />
      )}
    </div>
  );
}

function accusationText({ total, crimes }: Summary): string {
  if (!total) return "Ninguna noticia lo acusa de un caso.";
  const main = crimes
    .slice(0, 2)
    .map(
      ([crime, n]) => `${crimeName(crime).toLowerCase()} (${formatCount(n)})`,
    )
    .join(" y ");
  const what = crimes.length > 2 ? `sobre todo ${main}` : main;
  return `La prensa lo acusa en ${plural(total, "caso", "casos")}: ${what}.`;
}
