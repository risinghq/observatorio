import { useEffect, useState } from "react";

import { apiGet, confidenceName, domainName } from "../api.ts";
import "./manual.css";

type Level = {
  domain: string;
  code: string;
  rank: number;
  criterion: string;
};

// Which crime categories count an authority action (a capture, a seizure, a
// sentence) as a signal of activity. In the other categories only a concrete
// crime counts. Decided by the project lead on 2026-10-20 (codebook D1).
const EVENT_RULES: { category: string; signal: boolean }[] = [
  { category: "Extorsión", signal: false },
  { category: "Homicidio y sicariato", signal: false },
  { category: "Robo agravado", signal: false },
  { category: "Secuestro", signal: false },
  { category: "Minería ilegal", signal: true },
  { category: "Tráfico de drogas", signal: true },
  { category: "Tala ilegal", signal: true },
  { category: "Lavado de activos", signal: true },
  { category: "Trata, delitos informáticos y otros", signal: false },
];

export function ManualPage() {
  return (
    <div className="page manual">
      <h1>Manual de revisión</h1>
      <p>
        Este manual fija las reglas para revisar lo que propone el modelo. Si
        dos personas aplican reglas distintas, la red no significa nada. Con
        estas reglas, la misma noticia recibe siempre la misma respuesta. La
        página Revisión explica los botones; este manual explica qué decidir.
      </p>

      <nav className="manual-index" aria-label="Contenido del manual">
        <a href="#ideas">Tres ideas</a>
        <a href="#hecho">Hecho o señal</a>
        <a href="#tipo">Qué tipo de hecho</a>
        <a href="#lugar">Lugar</a>
        <a href="#actores">Organizaciones</a>
        <a href="#confianza">Niveles de confianza</a>
        <a href="#privacidad">Privacidad</a>
        <a href="#no">Qué no hacer</a>
      </nav>

      <section id="ideas">
        <h2>Tres ideas</h2>
        <ol>
          <li>
            <strong>Vale lo que dice el texto, no lo que tú sabes.</strong> Si
            la nota no dice el distrito, no hay distrito.
          </li>
          <li>
            <strong>Una nota es la afirmación de una fuente.</strong> Al
            confirmar una relación registras que la fuente la afirma, no que sea
            cierta. Por eso cada relación lleva su nivel de confianza y su
            evidencia.
          </li>
          <li>
            <strong>Ante la duda, no confirmes.</strong> Deja la propuesta
            pendiente o usa el nivel Hipótesis. Una duda marcada vale más que
            una respuesta inventada.
          </li>
        </ol>
      </section>

      <section id="hecho">
        <h2>Hecho o señal</h2>
        <p>
          Haz esta prueba con cada nota: quita mentalmente lo que hizo la
          autoridad. ¿Queda un delito concreto, con víctima o daño, en un lugar
          y un momento determinados?
        </p>
        <ul>
          <li>
            <strong>Sí:</strong> es un <em>hecho</em>. Un rescate de víctimas es
            un hecho, porque al quitar a la Policía queda el secuestro o la
            trata.
          </li>
          <li>
            <strong>No</strong>, y lo central es lo que hizo la autoridad
            (captura, operativo, incautación, decomiso, prisión preventiva,
            sentencia): es una <em>acción de la autoridad</em>. Una incautación
            o un decomiso se registra con el tipo Incautación. Una captura sola
            no crea un hecho, pero puede sostener que una organización opera en
            un lugar.
          </li>
          <li>
            Si la nota cuenta un crimen y una captura, manda el titular. Si el
            titular cuenta el crimen, es un hecho; si cuenta la captura, es una
            acción de la autoridad.
          </li>
          <li>
            Una cifra, un informe, una opinión, una ley o una alerta sin un caso
            concreto no crean un hecho. Si la nota solo trae eso, descarta sus
            menciones de hechos.
          </li>
          <li>
            Si la propia nota dice que es un rumor, que no está confirmado o que
            lo desmienten, no confirmes el hecho.
          </li>
        </ul>
        <p>
          En algunos delitos casi todo lo que sale en prensa es una acción de la
          autoridad. Ahí la acción cuenta como <em>señal</em> de actividad,
          aparte de los hechos:
        </p>
        <table>
          <thead>
            <tr>
              <th>Categoría</th>
              <th>Cuenta como hecho</th>
              <th>Cuenta como señal</th>
            </tr>
          </thead>
          <tbody>
            {EVENT_RULES.map((r) => (
              <tr key={r.category}>
                <td>{r.category}</td>
                <td>El delito concreto</td>
                <td>{r.signal ? "La acción de la autoridad" : "Nada"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section id="tipo">
        <h2>Qué tipo de hecho</h2>
        <p>
          El tipo es el tema delictivo de la nota. Cuando dos tipos compiten,
          estas reglas deciden. Valen para Crimen organizado y llevan número
          para poder citarlas al discutir un caso.
        </p>
        <dl className="rules">
          <dt>F1. El móvil investigado no cambia el delito.</dt>
          <dd>
            «Asesinan a conductor; investigan si no pagó cupos» es un homicidio.
            Es extorsión solo si la nota afirma que el cobro o la amenaza fueron
            el delito.
          </dd>
          <dt>F2. Atentado para presionar un pago.</dt>
          <dd>
            Explosivo o balazos contra un local, con mención de cupos, cartas o
            amenazas: extorsión. Sin esa mención y sin muerte, no hay tipo
            claro; no lo fuerces.
          </dd>
          <dt>F3. Muerte durante otro delito.</dt>
          <dd>
            Si la nota no dice que la muerte fue intencional, manda el delito
            principal: una muerte en un asalto es un robo. Si dice «lo mataron»,
            «sicarios» o «a propósito», es un homicidio. Un feminicidio también
            es un homicidio.
          </dd>
          <dt>F4. Extorsión digital.</dt>
          <dd>
            Exigen cupos periódicos a negocios o transportistas: extorsión,
            aunque el mensaje llegue por WhatsApp. Amenazan con difundir
            imágenes o datos, o es un fraude: delito informático.
          </dd>
          <dt>F5. Droga, dinero, mineral.</dt>
          <dd>
            Lo que se incauta define el tema: droga es tráfico de drogas, dinero
            blanqueado es lavado, oro o mineral es minería ilegal.
          </dd>
          <dt>F6. Violencia dentro de la minería o la tala.</dt>
          <dd>
            Gana lo que nombra el titular. «Asesinan a mineros en Pataz» es un
            homicidio. «Operativo contra minería ilegal tras violencia» es
            minería ilegal.
          </dd>
          <dt>F7. Organización sin delito concreto.</dt>
          <dd>
            «Banda criminal intervenida», sin decir qué hacía, no crea un hecho.
            «Organización dedicada al sicariato» se vincula a homicidios.
          </dd>
          <dt>F8. Dos delitos en el titular.</dt>
          <dd>
            Gana el que el titular nombra primero. Si aun así no se decide, deja
            la propuesta pendiente.
          </dd>
          <dt>F9. Préstamo «gota a gota».</dt>
          <dd>
            Con amenazas o violencia para cobrar: extorsión. Intereses abusivos
            sin amenaza: no es extorsión.
          </dd>
          <dt>F10. Trata frente a tráfico de migrantes.</dt>
          <dd>
            Captación, engaño o traslado para explotar: trata. Solo cobrar por
            cruzar una frontera, sin explotación: no es trata. Si la nota dice
            «trata», manda.
          </dd>
          <dt>F11. Lavado frente a corrupción.</dt>
          <dd>
            Esconder el origen del dinero (testaferros, empresas de fachada):
            lavado. Sobornos o colusión sin blanqueo: corrupción.
          </dd>
          <dt>F12. Notas de la Policía, el Mininter o la Fiscalía.</dt>
          <dd>
            Se revisan igual que las de un medio. Lo que la institución dice que
            hizo es una acción de la autoridad; sus estadísticas no crean
            hechos.
          </dd>
        </dl>
      </section>

      <section id="lugar">
        <h2>Lugar</h2>
        <ul>
          <li>
            Vincula un lugar solo si la nota lo nombra como el sitio del hecho o
            donde opera la organización. El destino o el origen de algo («con
            destino a Lima») no es el lugar del hecho.
          </li>
          <li>
            Muchas ciudades son también distrito (Trujillo, Piura, Ica, Callao,
            Chimbote). Si la nota no dice «distrito de», el lugar es la ciudad o
            provincia. No adivines con tu conocimiento de geografía.
          </li>
          <li>
            Un barrio, un mercado, una calle o un río no son un distrito. Usa el
            nivel administrativo más preciso que la nota nombra.
          </li>
          <li>
            Un lugar probable que la nota no dice (la Panamericana Norte sugiere
            Lima) solo entra con el nivel Hipótesis y con la pista en la
            evidencia. Nunca reemplaza al lugar que la nota nombra. Si dudas
            entre dos lugares, no lo registres.
          </li>
          <li>
            Los lugares son del Perú. Un hecho en otro país no lleva lugar,
            aunque intervengan peruanos. Manda dónde ocurrió, no la nacionalidad
            de las personas ni el país del medio.
          </li>
        </ul>
      </section>

      <section id="actores">
        <h2>Organizaciones</h2>
        <ul>
          <li>
            Una organización se nombra como la llama la nota («Los Pulpos»,
            «Tren de Aragua»). Si ya existe con otro nombre, vincula la mención
            y el nombre queda como alias.
          </li>
          <li>
            La Policía, la Fiscalía, el Poder Judicial y las demás instituciones
            del Estado no son organizaciones criminales. Descarta esas
            menciones.
          </li>
          <li>
            Que una nota atribuya un hecho a una banda es una afirmación de la
            fuente. Confírmala con el nivel que esa fuente sostiene, no con tu
            opinión.
          </li>
        </ul>
      </section>

      <section id="confianza">
        <h2>Niveles de confianza</h2>
        <p>
          Elige el nivel que la fuente sostiene, no el que tú crees. Si una nota
          de prensa cita una sentencia, el nivel es el de la nota, salvo que
          tengas la sentencia como evidencia. La red dibuja cada nivel con su
          línea, y la hoja de Excel guarda el nivel más fuerte de cada relación.
        </p>
        <ConfidenceLevels />
      </section>

      <section id="privacidad">
        <h2>Privacidad</h2>
        <ul>
          <li>
            <strong>No se guardan personas.</strong> Mientras el equipo no
            decida lo contrario, la aplicación no crea nodos de persona y la
            cosecha descarta sus menciones. Descarta cualquier mención que sea
            el nombre de una víctima, un sospechoso, un testigo o un policía.
          </li>
          <li>
            <strong>Ningún nombre en otro campo.</strong> No escribas nombres,
            iniciales, documentos, teléfonos, placas ni direcciones en el nombre
            de un nodo, en un alias ni en ningún texto. Un hecho se nombra con
            su tipo, lugar y fecha: «Extorsión a transportistas en Trujillo,
            2026-11-20». «J. P.» en un distrito sigue señalando a alguien.
          </li>
          <li>
            <strong>Documentos cerrados.</strong> Un CSV subido como cerrado
            queda restringido: ningún modelo externo lo lee, y su texto solo se
            muestra a quien revisa en esta aplicación. No lo copies fuera de
            ella.
          </li>
          <li>
            <strong>Conteos pequeños.</strong> Un conteo de uno o dos casos
            puede señalar a una persona. En un informe, una tabla con datos de
            personas (sexo, edad, ocupación) no se muestra por distrito con
            menos de 5 casos.
          </li>
          <li>
            Si ves un dato personal donde no debería estar, no lo copies: avisa
            al equipo para que corrijan el filtro.
          </li>
        </ul>
      </section>

      <section id="no">
        <h2>Qué no hacer</h2>
        <ul>
          <li>No uses lo que sabes del caso real; vale solo la nota.</li>
          <li>
            No trates a nadie como culpable. Las relaciones son afirmaciones de
            una fuente.
          </li>
          <li>
            No confirmes algo porque el modelo lo propuso. El modelo se
            equivoca, y tu revisión es la que cuenta.
          </li>
          <li>
            No fusiones dos nodos si dudas: una fusión no se puede deshacer.
          </li>
          <li>
            No cambies una regla en medio de una sesión. Deja el caso pendiente
            y propón el cambio al equipo.
          </li>
        </ul>
      </section>
    </div>
  );
}

function ConfidenceLevels() {
  const [levels, setLevels] = useState<Level[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    apiGet<{ confidence_levels: Level[] }>("/api/v1/catalogs")
      .then((c) => setLevels(c.confidence_levels))
      .catch(() => setError(true));
  }, []);

  if (error) {
    return <p className="error">No se pudieron leer los niveles.</p>;
  }
  if (!levels) return <p className="empty">Cargando niveles…</p>;
  if (levels.length === 0) {
    return <p className="empty">No hay catálogos cargados todavía.</p>;
  }

  const domains = [...new Set(levels.map((l) => l.domain))];
  return (
    <>
      {domains.map((d) => (
        <table key={d}>
          <caption>{domainName(d)}</caption>
          <thead>
            <tr>
              <th>Nivel</th>
              <th>Se usa cuando hay</th>
            </tr>
          </thead>
          <tbody>
            {levels
              .filter((l) => l.domain === d)
              .sort((a, b) => a.rank - b.rank)
              .map((l) => (
                <tr key={l.code}>
                  <td>{confidenceName(l.code)}</td>
                  <td>{l.criterion}</td>
                </tr>
              ))}
          </tbody>
        </table>
      ))}
    </>
  );
}
